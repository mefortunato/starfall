// Starfall game server.
//  - Serves the client (through Vite in dev, from dist/ with --prod).
//  - Runs the shared world: hands every player the same seed, relays movement and chat,
//    and checks movement against the terrain and a speed limit.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Terrain } from '../shared/terrain.js';
import { cityById } from '../shared/cities.js';
import {
  SEA_LEVEL, TICK_RATE, MAX_SPEED, MAX_NAME_LENGTH, MAX_CHAT_LENGTH, ANIM,
} from '../shared/constants.js';
import { RACES, DEFAULT_RACE, getRace } from '../shared/races.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROD = process.argv.includes('--prod');
const PORT = Number(process.env.PORT) || 3000;
// A fixed default seed keeps the same world across restarts; set WORLD_SEED for a new one.
const SEED = (Number(process.env.WORLD_SEED) || 20261204) >>> 0;

const terrain = new Terrain(SEED);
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

// ---------------------------------------------------------------- Game state
const COLORS = ['#38f2ff', '#ff4fd8', '#a6ff4d', '#ffb238', '#8c7bff', '#ff5a5a', '#3dffa8', '#ffe94d'];
let nextId = 1;
const players = new Map(); // id -> player

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, socket, head) => {
  if (new URL(req.url, 'http://x').pathname !== '/ws') return; // leave other upgrades (Vite HMR) alone
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
});

const send = (ws, msg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg)); };
function broadcast(msg, exceptId) {
  const data = JSON.stringify(msg);
  for (const p of players.values()) {
    if (p.id !== exceptId && p.ws.readyState === p.ws.OPEN) p.ws.send(data);
  }
}

function cleanText(s, max) {
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

function citySpawn(id) {
  const c = cityById(String(id ?? ''));
  if (!c) return null;
  const x = c.x + c.arrival[0] + (Math.random() - 0.5) * 4, z = c.z + c.arrival[1] + (Math.random() - 0.5) * 4;
  return [x, terrain.heightAt(x, z) + 0.5, z];
}

function findSpawn() {
  for (let i = 0; i < 200; i++) {
    const r = 10 + i * 4;
    const a = Math.random() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const y = terrain.heightAt(x, z);
    if (y > SEA_LEVEL + 1 && y < 30) return [x, y + 0.5, z];
  }
  return [0, terrain.heightAt(0, 0) + 0.5, 0];
}

wss.on('connection', (ws) => {
  let me = null;
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (!me) {
      if (msg.t !== 'join') return;
      const id = nextId++;
      const name = cleanText(msg.name, MAX_NAME_LENGTH) || `Drifter-${id}`;
      const race = Object.hasOwn(RACES, msg.race) ? msg.race : DEFAULT_RACE;
      me = {
        id, ws, name, race,
        color: COLORS[(id - 1) % COLORS.length],
        pos: citySpawn(msg.at) || findSpawn(), yaw: 0, anim: ANIM.IDLE,
        lastUpdate: Date.now(),
      };
      players.set(id, me);
      send(ws, {
        t: 'welcome', id, seed: SEED, name, race, color: me.color, spawn: me.pos,
        players: [...players.values()].filter((p) => p.id !== id)
          .map((p) => ({ id: p.id, name: p.name, race: p.race, color: p.color, pos: p.pos, yaw: p.yaw })),
      });
      broadcast({ t: 'join', id, name, race, color: me.color, pos: me.pos }, id);
      broadcast({ t: 'sys', m: `${name} (${getRace(race).name}) made planetfall.` });
      console.log(`+ ${name} (#${id}, ${race}) — ${players.size} online`);
      return;
    }

    switch (msg.t) {
      case 's': handleState(me, msg); break;
      case 'chat': {
        const m = cleanText(msg.m, MAX_CHAT_LENGTH);
        if (m) broadcast({ t: 'chat', id: me.id, name: me.name, color: me.color, m });
        break;
      }
      case 'ping': send(ws, { t: 'pong', c: msg.c }); break;
    }
  });

  ws.on('close', () => {
    if (!me) return;
    players.delete(me.id);
    broadcast({ t: 'leave', id: me.id });
    broadcast({ t: 'sys', m: `${me.name} lost signal.` });
    console.log(`- ${me.name} (#${me.id}) — ${players.size} online`);
  });
});

// The client moves itself (so controls feel instant) and the server checks each step:
// moving faster than MAX_SPEED, or flying, sends a 'correct' that snaps the player back.
function handleState(p, msg) {
  const now = Date.now();
  const dt = Math.min(Math.max((now - p.lastUpdate) / 1000, 0.001), 1);
  p.lastUpdate = now;

  if (!Array.isArray(msg.p) || msg.p.length !== 3) return;
  let [x, y, z] = msg.p.map(Number);
  if (![x, y, z].every(Number.isFinite)) return;

  const dx = x - p.pos[0], dz = z - p.pos[2];
  const allowed = MAX_SPEED * getRace(p.race).speed * dt * 1.5 + 1.5;
  const ground = terrain.heightAt(x, z);
  if (Math.hypot(dx, dz) > allowed || y > ground + 120) {
    send(p.ws, { t: 'correct', p: p.pos });
    return;
  }
  if (y < ground - 1) y = ground;

  p.pos = [x, y, z];
  p.yaw = Number.isFinite(msg.r) ? msg.r : p.yaw;
  p.anim = Number.isInteger(msg.a) && msg.a >= 0 && msg.a <= 3 ? msg.a : ANIM.IDLE;
}

// ---------------------------------------------------------------- Loops
const r2 = (v) => Math.round(v * 100) / 100;
setInterval(() => {
  if (players.size === 0) return;
  const ps = [];
  for (const p of players.values()) ps.push([p.id, r2(p.pos[0]), r2(p.pos[1]), r2(p.pos[2]), r2(p.yaw), p.anim]);
  broadcast({ t: 'snap', ps });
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
  console.log(`Starfall ${PROD ? '(production)' : '(dev)'} on http://localhost:${PORT}  seed=${SEED}`);
});
