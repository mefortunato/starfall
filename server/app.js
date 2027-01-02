// The Starfall game server as a module (R0.7). createApp(config) returns { start, stop, server, stats, ... }; index.js is the
// thin command-line entry and tests/server-limits.test.js drives this module directly.
//  - Serves the client (Vite in dev, dist/ with prod) plus /healthz and POST /feedback.
//  - Runs the matches (server/lobby.js: a default public match plus player-created ones) at TICK_RATE and relays them over /ws.
//  - Protects itself: caps on connections and players, per-socket message rate and size limits, refusing politely.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TICK_RATE } from '../shared/constants.js';
import { REFUSED_TEXT } from './limits-data.js';
import { TokenBucket, RateTable } from './limiter.js';
import { createLogger } from './log.js';
import { createStore, createFeedbackHandler } from './feedback.js';
import { MODERATION } from '../shared/moderation-data.js';
import { describeDb } from './config.js';
import { openStorage } from './storage/index.js';
import { createAuth } from './auth.js';
import { createApi, baseHeaders, isHttps } from './api.js';
import { createLobby } from './lobby.js';
import { createOutcomes } from './outcome.js';
import { createReplays } from './replays.js';
import { createCareer } from './career.js';
import { createBans } from './bans.js';
import { createFriends } from './friends.js';
import { createParties } from './party.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = process.env.APP_VERSION || JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg', '.txt': 'text/plain; charset=utf-8',
};
function staticHandler(dir) {
  return (req, res, next) => {
    let urlPath;
    try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return next(); }
    let file = path.join(dir, urlPath === '/' ? 'index.html' : urlPath);
    if (path.relative(dir, file).startsWith('..') || urlPath.includes('\0')) return next();
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) file = path.join(dir, 'index.html');
      fs.readFile(file, (err2, data) => {
        if (err2) return next();
        res.setHeader('Content-Type', MIME[path.extname(file)] || 'application/octet-stream');
        res.end(data);
      });
    });
  };
}

/**
 * @param {object} cfg from config.js loadConfig()
 * @param {{ prod?: boolean, staticDir?: string, log?: object, quiet?: boolean }} [opts]
 */
export async function createApp(cfg, { prod = true, staticDir = path.join(ROOT, 'dist'), log = createLogger(), quiet = false } = {}) {
  const server = http.createServer();
  const conns = new Set();
  const connRate = new RateTable(cfg.connectBurst, cfg.connectPerMin / 60);
  const perAddress = new Map(); // address -> open sockets (memory only, never logged)
  let peak = 0, closing = false;
  const replays = createReplays({ dir: path.resolve(cfg.replaysDir), keep: cfg.replaysKeep, maxMb: cfg.replaysMaxMb, version: VERSION, log });
  const reports = createStore({ dir: path.resolve(cfg.feedbackDir), file: MODERATION.file });
  const lobby = createLobby({ cfg, log, replays, reports });
  const timers = [];

  const addressOf = (req) => {
    if (cfg.trustProxy) {
      const xf = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim(); // the hop our own proxy appended
      if (xf) return xf;
    }
    return req.socket.remoteAddress || '?';
  };
  const joined = () => { let n = 0; for (const c of conns) if (c.join) n++; return n; };
  const stats = () => ({ open: conns.size, joined: joined(), peak });
  const online = () => !cfg.disableOnline && !closing;

  // ------------------------------------------------------------ HTTP
  let staticFiles;
  if (prod) staticFiles = staticHandler(staticDir);
  else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      configFile: path.join(ROOT, 'vite.config.js'),
      server: { middlewareMode: true, ws: { server } },
      appType: 'spa',
    });
    staticFiles = vite.middlewares;
    timers.push({ close: () => vite.close() });
  }

  // Accounts and storage (P5.1). Optional: with no STARFALL_DB_URL the server is guest-only and never touches a database.
  // Solo play runs in the page and never reaches the server (DESIGN §10).
  let db = null, dbFailed = false;
  try {
    db = await openStorage(cfg.db);
  } catch (e) {
    dbFailed = Boolean(cfg.db?.url);
    log.error('storage', e); // message only; the URL and token are never logged
  }
  log.event('accounts', { enabled: Boolean(db), driver: db?.kind ?? 'none', db: describeDb(cfg.db) });
  const auth = db ? createAuth(db) : null;
  const outcomes = db ? createOutcomes({ db, log }) : null;
  if (outcomes) lobby.setOutcomes(outcomes); // P5.3: brought gear, the end-of-match draft and result persistence
  if (db) lobby.setCareer(createCareer({ db, log })); // match history and career stats
  const bans = db ? createBans({
    db, reports, isAdmin: (name) => cfg.admins.includes(name.toLowerCase()),
    onBan: (id) => { parties?.drop(id); for (const c of conns) if (c.account?.id === id) lobby.ban(c); },
  }) : null;
  const friends = db ? createFriends({ db, where: (ids) => lobby.whereabouts(ids) }) : null;
  if (friends) lobby.setFriends(friends);
  const parties = db ? createParties({ db, where: (ids) => lobby.whereabouts(ids) }) : null;
  if (parties) lobby.setParties(parties);
  const accountApi = createApi({ db, auth, bans, friends, parties, config: cfg, log, locked: outcomes ? outcomes.locked : undefined }); // the workshop refuses items brought to a running match
  if (auth) timers.push(setInterval(() => auth.sweep().catch(() => {}), 3600e3));
  const feedback = createFeedbackHandler({
    store: createStore({ dir: path.resolve(cfg.feedbackDir) }), log, addressOf, enabled: cfg.feedbackEnabled,
  });

  /** GET /api/matches (P5.2): the public listing, read-only, no addresses, accounts or player names. */
  function matchesApi(req, res) {
    if ((req.url || '').split('?')[0] !== '/api/matches') return false;
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin' };
    const origin = req.headers.origin;
    if (origin && cfg.corsOrigins.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...headers, Allow: 'GET, HEAD' });
      res.end(JSON.stringify({ error: 'Method not allowed', code: 'method' }));
      return true;
    }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ matches: lobby.list(), max: lobby.max, online: online() }));
    return true;
  }

  server.on('request', async (req, res) => {
    try {
      new URL(req.url || '/', 'http://x'); // a malformed target (e.g. "//") is a 400, never a crash
      baseHeaders(res, { https: isHttps(req, cfg.trustProxy) });
      if (matchesApi(req, res) || replays.http(req, res, addressOf(req))) return;
      if (await accountApi(req, res)) return;
    } catch (e) {
      log.error('request', e);
      if (!res.headersSent) { res.statusCode = 400; res.end('Bad request'); } else res.end();
      return;
    }
    const url = (req.url || '/').split('?')[0];
    if (url === '/healthz') {
      const s = stats();
      const healthy = !closing && !dbFailed;
      res.statusCode = healthy ? 200 : 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({
        ok: healthy, draining: lobby.draining, db: !dbFailed, version: VERSION, online: online(), feedback: cfg.feedbackEnabled, uptime: Math.round(process.uptime()),
        connections: s.open, players: s.joined, maxPlayers: cfg.maxPlayers, full: s.joined >= cfg.maxPlayers || s.open >= cfg.maxConnections,
        matches: lobby.size, maxMatches: cfg.maxMatches,
      }));
      return;
    }
    if (url === '/feedback') { feedback(req, res).catch((e) => { log.error('feedback', e); if (!res.headersSent) { res.statusCode = 500; res.end('{"ok":false}'); } }); return; }
    staticFiles(req, res, () => { res.statusCode = 404; res.end('Not found'); });
  });

  // ------------------------------------------------------------ sockets
  // maxPayload also caps a compressed message's inflated size, so compression adds no decompression-bomb risk.
  const wss = new WebSocketServer({ noServer: true, maxPayload: cfg.maxMessageBytes, perMessageDeflate: !!cfg.wsCompression });
  const wsOriginOk = (req) => {
    const origin = req.headers.origin;
    if (!origin) return true;
    const host = req.headers.host;
    if (host && (origin === `http://${host}` || origin === `https://${host}`)) return true;
    return cfg.corsOrigins.includes(origin);
  };
  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/ws') { if (prod) socket.destroy(); return; }
    if (!wsOriginOk(req)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  /** Tell the client why, then close. The client shows the text (message `refused`). */
  function refuse(ws, reason, code = 1013, conn = null) {
    if (conn) conn.refused = true;
    log.refused(reason);
    try { ws.send(JSON.stringify({ t: 'refused', reason, m: REFUSED_TEXT[reason] || 'The server cannot take you right now.' })); } catch { /* gone */ }
    ws.close(code, reason);
  }

  wss.on('connection', (ws, req) => {
    ws.on('error', () => {});
    const addr = addressOf(req);
    if (cfg.disableOnline) return refuse(ws, 'off');
    if (closing) return refuse(ws, 'closed');
    if (conns.size >= cfg.maxConnections) return refuse(ws, 'full');
    if ((perAddress.get(addr) || 0) >= cfg.perAddressConnections || !connRate.take(addr)) return refuse(ws, 'busy');
    perAddress.set(addr, (perAddress.get(addr) || 0) + 1);

    ws.isAlive = true;
    ws.pingPending = false;
    ws.on('pong', () => { if (ws.pingPending) { ws.pingPending = false; ws.isAlive = true; } });
    const send = (msg) => {
      if (ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > 1024 * 1024) { ws.terminate(); return; }
      ws.send(JSON.stringify(msg));
    };
    const sendRaw = (text) => { // the spectators' stream is one text for all of them (spectate.js)
      if (ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > 1024 * 1024) { ws.terminate(); return; }
      ws.send(text);
    };
    // account: { id, username } once a join carried a valid session token; null for guests. The Match never sees it.
    // entry/client: the match this connection is in (set by the lobby; null until it joins or names one).
    const conn = { ws, send, sendRaw, addr, join: null, account: null, entry: null, client: null, bucket: new TokenBucket(cfg.messageBurst, cfg.messagesPerSec), drops: 0, refused: false };
    conns.add(conn);
    peak = Math.max(peak, conns.size);

    // Messages are handled in order. Only a join that carries a token waits (for the database lookup); the messages
    // behind it wait with it.
    const queue = [];
    let busy = false;
    const handle = (msg, bring = null) => {
      try {
        const { token: _tok, ...clean } = msg;
        if (clean.t === 'lobby') { lobby.handle(conn, clean); return; }
        if (clean.t === 'join') {
          if (conn.join) return;
          if (joined() >= cfg.maxPlayers) { lobby.unbring(conn, bring); return refuse(ws, 'full', 1013, conn); }
        }
        lobby.route(conn, clean, bring); // a join names no match: it lands in the default public match; all else goes to the connection's own match
      } catch (e) { log.error('message', e); }
    };
    const drain = async () => {
      if (busy) return;
      busy = true;
      try {
        while (queue.length && !conn.refused) {
          const msg = queue.shift();
          if ((msg.t === 'join' || msg.t === 'lobby') && !conn.account && !conn.authTried && typeof msg.token === 'string') {
            conn.authTried = true;
            let acct = null;
            try { acct = auth ? await auth.verify(msg.token) : null; } catch { /* storage hiccup: join as a guest */ }
            if (ws.readyState !== ws.OPEN || conn.refused) break;
            conn.account = acct && { id: acct.id, username: acct.username };
            send({ t: 'acct', ok: Boolean(acct), name: acct?.username ?? null });
          }
          let bring = null;
          if (msg.t === 'join' && !conn.join && msg.bring !== undefined) { // P5.3: the stash is read before the seat is taken
            let r = { ok: false };
            try { r = await lobby.prepareBring(conn, msg); } catch (e) { log.error('bring', e); }
            if (!r.ok) continue;
            bring = r.items;
          }
          if (msg.t === 'join' && !conn.join) conn.cosmetics = conn.account && outcomes ? await outcomes.cosmetics(conn.account.id) : null; // what this account wears; a client's own claim is dropped by the lobby
          handle(msg, bring);
        }
      } finally {
        busy = false;
      }
    };

    ws.on('message', (raw, isBinary) => {
      if (!conn.bucket.take()) {
        if (++conn.drops > cfg.dropsBeforeKick) refuse(ws, 'rate', 1008, conn);
        return;
      }
      if (isBinary) return;
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      queue.push(msg);
      if (queue.length > 200) queue.length = 0; // a flood behind a slow lookup is dropped, not buffered
      drain();
    });

    ws.on('close', () => {
      conns.delete(conn);
      const left = (perAddress.get(addr) || 1) - 1;
      if (left <= 0) perAddress.delete(addr); else perAddress.set(addr, left);
      lobby.drop(conn);
    });
  });

  // ------------------------------------------------------------ loops
  const tick = () => {
    try { lobby.step(); } catch (e) { log.error('tick', e); }
  };
  const heartbeat = () => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.pingPending = true;
      ws.ping();
    }
  };
  let lastLogged = '';
  const summary = () => {
    const s = stats();
    const key = `${s.open}/${s.joined}/${s.peak}`;
    if (key !== lastLogged && (s.open || lastLogged)) { lastLogged = key; log.connections(s); }
  };

  const api = {
    server, log, stats, cfg,
    lobby,
    /** The open storage (null without a database); tests and tools read stashes through it. */
    get db() { return db; },
    /** The default public match (the one-click flow). */
    get match() { return lobby.main?.match ?? null; },
    get closing() { return closing; },
    /**
     * Waits, at most `ms`, for the matches being played to finish (lobby.js drain) while the server keeps running. Resolves
     * with the number of matches still going: 0 unless the time ran out or stop() was called.
     */
    async drain(ms) {
      const end = Date.now() + ms;
      lobby.drain();
      log.event('drain', { matches: lobby.busy(), minutes: Math.round(ms / 60000) });
      while (!closing && lobby.busy() && Date.now() < end) await new Promise((r) => setTimeout(r, cfg.drainPollMs));
      const left = lobby.busy();
      log.event('drained', { matches: left });
      return left;
    },
    /** Starts listening (port 0 picks a free one). Resolves with the port. */
    start() {
      lobby.ensureMain();
      timers.push(setInterval(tick, 1000 / TICK_RATE), setInterval(heartbeat, cfg.idleMs), setInterval(summary, cfg.logEveryMs));
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(cfg.port, () => {
          const port = server.address().port;
          log.start({ port, mode: prod ? 'production' : 'dev', version: VERSION, online: !cfg.disableOnline, maxPlayers: cfg.maxPlayers, compression: !!cfg.wsCompression });
          if (!quiet && !prod) console.log(`Starfall (dev) on http://localhost:${port}`);
          resolve(port);
        });
      });
    },
    /** Clean shutdown: stop taking people, tell sockets, close them, stop the loops. */
    async stop() {
      if (closing) return;
      closing = true;
      lobby.stopping(); // a restart is not a player leaving: no match history for matches cut off
      replays.close();
      for (const t of timers) { if (t.close) await t.close(); else clearInterval(t); }
      for (const c of conns) { c.send({ t: 'refused', reason: 'closed', m: REFUSED_TEXT.closed }); c.ws.close(1001, 'closed'); }
      const forced = setTimeout(() => { for (const ws of wss.clients) ws.terminate(); }, cfg.shutdownMs);
      while (wss.clients.size) await new Promise((r) => setTimeout(r, 20));
      clearTimeout(forced);
      wss.close();
      server.closeAllConnections?.();
      server.closeIdleConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
      await lobby.idle().catch(() => {}); // results being written finish before the database closes
      await db?.close().catch(() => {});
      log.stop();
    },
  };
  return api;
}
