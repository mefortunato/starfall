// Server settings: defaults from limits-data.js, overridden by environment variables. See docs/DEPLOY.md for the list.

import { LIMITS, FEEDBACK } from './limits-data.js';
import path from 'node:path';
import { LOBBY, SETTING_OPTIONS, SPECTATE, REPLAYS } from './lobby-data.js';
import { MATCH } from '../shared/game/data.js';

const num = (v, d, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== '' ? Math.max(lo, Math.min(hi, n)) : d;
};
const flag = (v) => v === '1' || v === 'true' || v === 'yes';
const pick = (v, allowed, d) => (allowed.includes(String(v ?? '').toLowerCase()) ? String(v).toLowerCase() : d);

/** Builds the config from an env-like object; `over` wins (tests pass small limits). */
export function loadConfig(env = process.env, over = {}) {
  const cfg = {
    port: num(env.PORT, 3000, 0, 65535),
    seed: (Number(env.WORLD_SEED) || 20261204) >>> 0,
    soldiers: Math.round(num(env.TEAM_SIZE, MATCH.soldiers, 1, 16)),
    skill: num(env.BOT_SKILL, 0.5, 0, 1),
    disableOnline: flag(env.DISABLE_ONLINE),
    trustProxy: flag(env.TRUST_PROXY), // read the client address from X-Forwarded-For (only behind your own proxy)
    feedbackDir: env.FEEDBACK_DIR || FEEDBACK.dir,
    feedbackEnabled: !flag(env.DISABLE_FEEDBACK),
    ...LIMITS,
    maxPlayers: Math.round(num(env.MAX_PLAYERS, LIMITS.maxPlayers, 1, 200)),
    maxConnections: Math.round(num(env.MAX_CONNECTIONS, LIMITS.maxConnections, 1, 1000)),
    // Lobby (P5.2): how many matches one process holds, who may create them, and when they are cleaned up. The default
    // public match (the one-click flow) is one of them. Gear budget and alien pressure are those of the default match.
    budget: pick(env.GEAR_BUDGET, Object.keys(SETTING_OPTIONS.budget), 'fresh'),
    pressure: pick(env.ALIEN_PRESSURE, Object.keys(SETTING_OPTIONS.pressure), 'normal'),
    // The public match's map (ONLINE_MAP): a map id keeps it; 'alternate' (the default) takes the maps in turn.
    onlineMap: pick(env.ONLINE_MAP, ['alternate', ...Object.keys(SETTING_OPTIONS.map)], 'alternate'),
    maxMatches: Math.round(num(env.MAX_MATCHES, LOBBY.maxMatches, 1, 16)),
    guestCreate: env.LOBBY_GUEST_CREATE === undefined ? LOBBY.guestCreate : flag(env.LOBBY_GUEST_CREATE),
    perAddressMatches: Math.round(num(env.MATCHES_PER_ADDRESS, LOBBY.perAddressMatches, 1, 16)),
    emptyCloseSeconds: num(env.EMPTY_CLOSE_SECONDS, LOBBY.emptyCloseSeconds, 1, 3600),
    endedCloseSeconds: num(env.ENDED_CLOSE_SECONDS, LOBBY.endedCloseSeconds, 1, 3600),
    spectateDelay: num(env.SPECTATE_DELAY_SECONDS, SPECTATE.delay, 0, 600),
    maxSpectators: Math.round(num(env.MAX_SPECTATORS, SPECTATE.perMatch, 0, 200)),
    spectateAddressLock: env.SPECTATE_ADDRESS_LOCK === undefined || env.SPECTATE_ADDRESS_LOCK === '' ? SPECTATE.addressLock : flag(env.SPECTATE_ADDRESS_LOCK),
    replaysDir: env.REPLAYS_DIR || path.join(over.feedbackDir ?? (env.FEEDBACK_DIR || FEEDBACK.dir), 'replays'),
    replaysKeep: Math.round(num(env.REPLAYS_KEEP, REPLAYS.keep, 0, 10000)),
    replaysMaxMb: num(env.REPLAYS_MAX_MB, REPLAYS.maxMb, 1, 1e6),
    tickBudgetMs: num(env.TICK_BUDGET_MS, LOBBY.tickBudgetMs, 5, 200),
    messagesPerSec: num(env.MSG_RATE, LIMITS.messagesPerSec, 1, 1000),
    messageBurst: num(env.MSG_BURST, LIMITS.messageBurst, 1, 5000),
    maxMessageBytes: Math.round(num(env.MAX_MESSAGE_BYTES, LIMITS.maxMessageBytes, 256, 65536)),
    wsCompression: env.WS_COMPRESSION === undefined || env.WS_COMPRESSION === '' ? LIMITS.wsCompression : flag(env.WS_COMPRESSION),
    restartDelay: MATCH.restartDelay,
    // On SIGTERM (a deploy) matches being played get this long to finish before the restart; 0 restarts at once.
    drainMinutes: num(env.DRAIN_MINUTES, LIMITS.drainMinutes, 0, 110), // (compose.yaml's stop_grace_period must be longer)
    // Accounts and storage (P5.1). Unset STARFALL_DB_URL = no database: guests only, accounts off. A plain path or file:
    // URL = local SQLite (node:sqlite); libsql:// or https:// = Turso (libSQL) through @libsql/client. Secrets come
    // from the environment only and are never logged.
    db: { url: env.STARFALL_DB_URL || '', token: env.STARFALL_DB_TOKEN || '', driver: env.STARFALL_DB_DRIVER || '' },
    // Accounts (usernames, comma-separated) that see the report screen and may ban. Register the name before listing it here.
    admins: String(env.STARFALL_ADMINS ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
    // Origins allowed to call /api/ from another site (bearer token only, no cookies). Same-origin needs none.
    corsOrigins: String(env.STARFALL_CORS_ORIGINS ?? '').split(',').map((x) => x.trim()).filter(Boolean),
    cookieSecure: env.STARFALL_COOKIE_SECURE === undefined ? 'auto' : flag(env.STARFALL_COOKIE_SECURE),
    maxBodyBytes: Math.round(num(env.STARFALL_MAX_BODY, 4096, 256, 65536)),
    ...over,
  };
  cfg.maxConnections = Math.max(cfg.maxConnections, cfg.maxPlayers);
  return cfg;
}

/** The database URL in a form safe to log: scheme and host or file name only, never credentials or query. */
export function describeDb(db) {
  if (!db.url) return 'none (guest play only)';
  try {
    const u = new URL(db.url);
    if (u.protocol === 'file:') return `file ${u.pathname}`;
    return `${u.protocol}//${u.hostname}`;
  } catch {
    return `file ${db.url.replace(/[?#].*$/, '')}`;
  }
}
