// The Starfall game server as a module (R0.7). createApp(config) returns { start, stop, server, stats, ... }; index.js is the
// thin command-line entry and tests/server-limits.test.js drives this module directly.
//  - Serves the client (Vite in dev, dist/ with prod) plus /healthz and POST /feedback.
//  - Runs the one shared match at TICK_RATE and relays it to players over /ws.
//  - Protects itself: caps on connections and players, per-socket message rate and size limits, refusing politely.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TICK_RATE } from '../shared/constants.js';
import { Match } from '../shared/game/match.js';
import { REFUSED_TEXT } from './limits-data.js';
import { TokenBucket, RateTable } from './limiter.js';
import { createLogger } from './log.js';
import { createStore, createFeedbackHandler } from './feedback.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8',
};
function staticHandler(dir) {
  return (req, res, next) => {
    let urlPath;
    try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { return next(); }
    let file = path.join(dir, urlPath === '/' ? 'index.html' : urlPath);
    if (!file.startsWith(dir)) return next();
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
  let peak = 0, closing = false, seed = cfg.seed, match = null, restartTimer = null;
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
  const feedback = createFeedbackHandler({
    store: createStore({ dir: path.resolve(cfg.feedbackDir) }), log, addressOf, enabled: cfg.feedbackEnabled,
  });

  server.on('request', (req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url === '/healthz') {
      const s = stats();
      res.statusCode = closing ? 503 : 200;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(JSON.stringify({
        ok: !closing, version: VERSION, online: online(), feedback: cfg.feedbackEnabled, uptime: Math.round(process.uptime()),
        connections: s.open, players: s.joined, maxPlayers: cfg.maxPlayers, full: s.joined >= cfg.maxPlayers || s.open >= cfg.maxConnections,
        matches: match ? 1 : 0, maxMatches: cfg.maxMatches,
      }));
      return;
    }
    if (url === '/feedback') { feedback(req, res).catch((e) => { log.error('feedback', e); if (!res.headersSent) { res.statusCode = 500; res.end('{"ok":false}'); } }); return; }
    staticFiles(req, res, () => { res.statusCode = 404; res.end('Not found'); });
  });

  // ------------------------------------------------------------ match
  function createMatch() {
    log.matchStart({ seed, soldiers: cfg.soldiers, skill: cfg.skill });
    // The match's own log lines carry player names, so they are not forwarded.
    const m = new Match({ seed, soldiers: cfg.soldiers, skill: cfg.skill, log: () => {}, settings: { economy: cfg.economy ?? 'gathered', construction: cfg.construction ?? 'sites' } });
    m.reported = false;
    return m;
  }
  function restart() {
    restartTimer = null;
    seed = (seed + 1) >>> 0;
    match = createMatch();
    for (const c of conns) {
      c.client = match.addClient(c.send);
      try { if (c.join) match.message(c.client, c.join); } catch (e) { log.error('rejoin', e); } // never let one bad join take the process down
    }
  }

  // ------------------------------------------------------------ sockets
  const wss = new WebSocketServer({ noServer: true, maxPayload: cfg.maxMessageBytes });
  server.on('upgrade', (req, socket, head) => {
    if ((req.url || '').split('?')[0] !== '/ws') return; // leave other upgrades (Vite HMR) alone
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  /** Tell the client why, then close. The client shows the text (message `refused`). */
  function refuse(ws, reason, code = 1013) {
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
    ws.on('pong', () => { ws.isAlive = true; });
    const send = (msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
    const conn = { ws, send, join: null, client: match.addClient(send), bucket: new TokenBucket(cfg.messageBurst, cfg.messagesPerSec), drops: 0 };
    conns.add(conn);
    peak = Math.max(peak, conns.size);

    ws.on('message', (raw, isBinary) => {
      if (isBinary) return;
      if (!conn.bucket.take()) {
        if (++conn.drops > cfg.dropsBeforeKick) refuse(ws, 'rate', 1008);
        return;
      }
      let msg;
      try { msg = JSON.parse(raw); } catch { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'join') {
        if (conn.join) return;
        if (joined() >= cfg.maxPlayers) return refuse(ws, 'full');
        conn.join = { t: 'join', name: msg.name, race: msg.race, team: msg.team, role: msg.role, loadout: msg.loadout };
      }
      try { match.message(conn.client, msg); } catch (e) { log.error('message', e); }
    });

    ws.on('close', () => {
      conns.delete(conn);
      const left = (perAddress.get(addr) || 1) - 1;
      if (left <= 0) perAddress.delete(addr); else perAddress.set(addr, left);
      match.removeClient(conn.client);
    });
  });

  // ------------------------------------------------------------ loops
  const tick = () => {
    if (!conns.size) return; // nobody watching: pause
    try {
      match.tick(1 / TICK_RATE);
      if (match.over && !match.reported) {
        match.reported = true;
        log.matchEnd({ seed, winner: match.over.winner, seconds: match.over.time, humans: joined() });
      }
      if (match.over && !restartTimer) restartTimer = setTimeout(restart, cfg.restartDelay * 1000);
    } catch (e) { log.error('tick', e); }
  };
  const heartbeat = () => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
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
    get match() { return match; },
    get closing() { return closing; },
    /** Starts listening (port 0 picks a free one). Resolves with the port. */
    start() {
      match = createMatch();
      timers.push(setInterval(tick, 1000 / TICK_RATE), setInterval(heartbeat, cfg.idleMs), setInterval(summary, cfg.logEveryMs));
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(cfg.port, () => {
          const port = server.address().port;
          log.start({ port, mode: prod ? 'production' : 'dev', version: VERSION, online: !cfg.disableOnline, maxPlayers: cfg.maxPlayers });
          if (!quiet && !prod) console.log(`Starfall (dev) on http://localhost:${port}`);
          resolve(port);
        });
      });
    },
    /** Clean shutdown: stop taking people, tell sockets, close them, stop the loops. */
    async stop() {
      if (closing) return;
      closing = true;
      for (const t of timers) { if (t.close) await t.close(); else clearInterval(t); }
      clearTimeout(restartTimer);
      for (const c of conns) { c.send({ t: 'refused', reason: 'closed', m: REFUSED_TEXT.closed }); c.ws.close(1001, 'closed'); }
      const forced = setTimeout(() => { for (const ws of wss.clients) ws.terminate(); }, cfg.shutdownMs);
      while (wss.clients.size) await new Promise((r) => setTimeout(r, 20));
      clearTimeout(forced);
      wss.close();
      server.closeIdleConnections?.();
      await new Promise((resolve) => server.close(() => resolve()));
      log.stop();
    },
  };
  return api;
}
