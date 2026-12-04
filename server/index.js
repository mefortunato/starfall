// Starfall game server.
//  - Serves the client (through Vite in dev, from dist/ with --prod).
//  - Runs the match simulation (shared/game/match.js) at TICK_RATE and relays it to players.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { TICK_RATE } from '../shared/constants.js';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROD = process.argv.includes('--prod');
const PORT = Number(process.env.PORT) || 3000;
// A fixed default seed keeps the same world across restarts; set WORLD_SEED for a new one.
const SEED = (Number(process.env.WORLD_SEED) || 20261204) >>> 0;

const server = http.createServer();

// ---------------------------------------------------------------- HTTP / client files
let handler;
if (PROD) {
  handler = staticHandler(path.join(ROOT, 'dist'));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: path.join(ROOT, 'vite.config.js'),
    server: { middlewareMode: true, ws: { server } },
    appType: 'spa',
  });
  handler = vite.middlewares;
}
server.on('request', (req, res) => handler(req, res, () => {
  res.statusCode = 404;
  res.end('Not found');
}));

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon',
};
function staticHandler(dir) {
  return (req, res, next) => {
    const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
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

// ---------------------------------------------------------------- Match
// One match at a time. People join it; bots fill every empty slot. When a stronghold falls,
// the next match (on the next map seed) starts after a short break and everyone is moved
// into it with the same name, race and team choice.

const SOLDIERS = Math.max(1, Math.min(16, Number(process.env.TEAM_SIZE) || MATCH.soldiers));
const SKILL = Math.max(0, Math.min(1, Number(process.env.BOT_SKILL ?? 0.5)));
let seed = SEED;
let match = createMatch();
let restartTimer = null;
const conns = new Set();

function createMatch() {
  console.log(`New match on map seed ${seed}: ${SOLDIERS} soldiers a side, bot skill ${SKILL}`);
  return new Match({ seed, soldiers: SOLDIERS, skill: SKILL, log: (m) => console.log(m) });
}

function restart() {
  restartTimer = null;
  seed = (seed + 1) >>> 0;
  match = createMatch();
  for (const c of conns) {
    c.client = match.addClient(c.send);
    if (c.join) match.message(c.client, c.join);
  }
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 8192 });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws') return; // leave other upgrades (Vite HMR) alone
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  const send = (msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
  const conn = { ws, send, join: null, client: match.addClient(send) };
  conns.add(conn);

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'join') {
      if (conn.join) return;
      conn.join = { t: 'join', name: msg.name, race: msg.race, team: msg.team, role: msg.role, loadout: msg.loadout };
    }
    match.message(conn.client, msg);
  });

  ws.on('close', () => {
    conns.delete(conn);
    match.removeClient(conn.client);
  });
});

// ---------------------------------------------------------------- Loops
setInterval(() => {
  if (!conns.size) return; // nobody watching: pause
  match.tick(1 / TICK_RATE);
  if (match.over && !restartTimer) restartTimer = setTimeout(restart, MATCH.restartDelay * 1000);
}, 1000 / TICK_RATE);

// Drop connections that stopped answering.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    ws.ping();
  }
}, 10000);

server.listen(PORT, () => {
  console.log(`Starfall ${PROD ? '(production)' : '(dev)'} on http://localhost:${PORT}`);
});
