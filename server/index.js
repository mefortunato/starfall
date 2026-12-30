// Starfall game server: command-line entry. The server itself is in app.js; limits and env vars are in config.js and
// limits-data.js (docs/DEPLOY.md lists them).
//   npm run dev     Vite dev server + game server, hot reload
//   npm start       --prod: serves dist/ (run `npm run build` first)

import { randomInt } from 'node:crypto';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { SETTING_OPTIONS } from './lobby-data.js';

const prod = process.argv.includes('--prod');
const maps = Object.keys(SETTING_OPTIONS.map);
// Which map the public match opens with is drawn at each start: a server that is redeployed often would else rarely get past the first.
const cfg = loadConfig(process.env, { firstMap: maps[randomInt(maps.length)] });
const app = await createApp(cfg, { prod });
await app.start();

let stopping = false, draining = false;
const stop = (signal) => {
  if (stopping) return;
  stopping = true;
  app.log.event('signal', { signal });
  const force = setTimeout(() => process.exit(1), cfg.shutdownMs + 2000);
  force.unref();
  app.stop().then(() => process.exit(0), (e) => { app.log.error('shutdown', e); process.exit(1); });
};
// SIGTERM is how a deploy asks: matches being played finish first (DRAIN_MINUTES). A second one, or SIGINT, stops now.
process.on('SIGTERM', () => {
  if (draining || stopping || !cfg.drainMinutes) { stop('SIGTERM'); return; }
  draining = true;
  app.drain(cfg.drainMinutes * 60e3).then(() => stop('SIGTERM'), (e) => { app.log.error('drain', e); stop('SIGTERM'); });
});
process.on('SIGINT', () => stop('SIGINT'));
process.on('uncaughtException', (e) => { app.log.error('uncaught', e); stop('error'); });
process.on('unhandledRejection', (e) => app.log.error('unhandled', e));
