// HTTP JSON API for accounts and the stash. Mounted by server/index.js under /api/.
//
//   GET  /api/status    { accounts: bool }                         (always available)
//   POST /api/register  { username, password }  → { account, token, expiresAt }   + session cookie
//   POST /api/login     { username, password }  → { account, token, expiresAt }   + session cookie
//   POST /api/logout                             → { ok: true }                    clears the cookie
//   GET  /api/me                                 → { account }
//   GET  /api/profile[?before=cursor]            → { account, totals, professions, matches, next }   (your own; server/career.js)
//   GET  /api/friends                            → { friends, incoming, outgoing }   (server/friends.js)
//   POST /api/friends  { op: 'add' | 'remove', username } → { message, friends, incoming, outgoing }; 404 unknown name, 409/429 refused
//   GET  /api/party                              → { party: { leader, you, members, invited, chat } | null, invites: [leader], battle | null }   (server/party.js)
//   POST /api/party    { op: 'invite' | 'accept' | 'decline' | 'kick' (username) | 'leave' | 'say' (m) } → { message, ...the GET }; 409/429 refused
//   GET  /api/player?name=username[&before=cursor] → { account: { username, createdAt }, totals, professions, matches, next }   (anyone's; signed in)
//   GET  /api/leaderboard?by=wins|winRate|score|kills|captures|healed[&people=others] → { by, rows: [{ rank, username, value, matches }], you, minDecided }
//   GET  /api/stash                              → { cap, catalystCap, items, catalysts, presets }   (read-only; items brought into a running match carry locked: true;
//                                                   presets: the last 3 brought loadouts, newest first, [{ uids, at }])
//   GET  /api/cosmetics → { totals: { featId: n }, equipped }     (server/cosmetics.js, DESIGN §11.4)
//   POST /api/cosmetics  { emblem?, marking?, finish? } (id or null) → { equipped }; 409 for one not earned
//   POST /api/workshop/merge|fuse|reroll|salvage  one transaction each (server/workshop.js, DESIGN §11.2) → { ok, action, result?, consumed, cost, spent, gain?, stash }
//   POST /api/workshop/preview  { action, ...same fields }  → what the action would do, nothing changes
//
// Admins only (STARFALL_ADMINS; anyone else gets 404). `account` carries admin: true for them. server/bans.js.
//   GET  /api/admin/reports[?all=1]  → { reports, open }        POST /api/admin/reports/dismiss { id, dismissed }
//   GET  /api/admin/bans             → { bans }
//   POST /api/admin/ban   { username, days (0 = no end), reason, reportId? }      POST /api/admin/unban { username }
//
// Authentication is the `sf_session` cookie (HttpOnly, SameSite=Strict, same-origin) or `Authorization: Bearer <token>`.
// Cross-origin callers need the origin in STARFALL_CORS_ORIGINS and must use the bearer token; cookies are never sent
// cross-site. Every response is JSON, uncacheable and carries security headers. Without a database, everything except
// /api/status answers 503 and the game runs guest-only.

import { SESSION } from './account-data.js';
import { AuthError } from './auth.js';
import { readStash, StashError } from './stash.js';
import { listPresets } from './presets.js';
import { readCosmetics, equipCosmetics } from './cosmetics.js';
import { createWorkshop, WorkshopError } from './workshop.js';
import { readProfile, findPlayer, readStandings, rankBoard, BOARDS } from './career.js';
import { CAREER } from './career-data.js';
import { RateLimiter } from './ratelimit.js';
import { BanError } from './bans.js';
import { WORKSHOP_LIMIT } from './limits-data.js';

const SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** Headers for non-API (static/Vite) responses. Kept light: no CSP, since Vite dev and the client use inline code. */
export function baseHeaders(res, { https = false } = {}) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (https) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
}

/** The client address used for rate limiting. X-Forwarded-For is believed only behind a trusted proxy (the last hop's entry). */
export function clientIp(req, trustProxy) {
  if (trustProxy) {
    const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (xff.length) return xff[xff.length - 1].slice(0, 64);
  }
  return req.socket?.remoteAddress || '';
}

export function isHttps(req, trustProxy) {
  return Boolean(req.socket?.encrypted) || (trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',').pop().trim() === 'https');
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** The session token on a request: bearer header first, then the cookie. */
export function tokenFrom(req) {
  const h = String(req.headers.authorization || '');
  if (/^bearer /i.test(h)) return h.slice(7).trim();
  return parseCookies(req.headers.cookie)[SESSION.cookie] || '';
}

class HttpError extends Error {
  constructor(status, code, message, headers = {}) { super(message); Object.assign(this, { status, code, headers }); }
}

async function readJson(req, limit) {
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'bad_type', 'Send application/json');
  if (Number(req.headers['content-length']) > limit) throw new HttpError(413, 'too_large', 'Request too large');
  const chunks = [];
  let size = 0;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new HttpError(408, 'timeout', 'Request timed out')), 10000);
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { clearTimeout(timer); chunks.length = 0; reject(new HttpError(413, 'too_large', 'Request too large', { Connection: 'close' })); return; }
      if (size <= limit) chunks.push(c);
    });
    req.on('end', () => { clearTimeout(timer); resolve(); });
    req.on('error', (e) => { clearTimeout(timer); reject(e); });
  });
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'bad_json', 'Invalid JSON'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_json', 'Expected a JSON object');
  return body;
}

/**
 * Build the API handler. `db` and `auth` are null when no database is configured.
 * Returns handle(req, res) → true if the request was for /api/ (and has been answered), false otherwise.
 */
export function createApi({ db, auth, config, bans = null, friends = null, parties = null, log = null, locked = () => false, now = Date.now }) {
  const workshop = db ? createWorkshop({ db, locked }) : null;
  const workshopLimit = new RateLimiter(WORKSHOP_LIMIT, { now });
  const standings = new Map(); // others (bool) -> { at, rows }: the leaderboard sums, shared by every board and caller
  const secureCookie = (req) => (config.cookieSecure === 'auto' ? isHttps(req, config.trustProxy) : config.cookieSecure);
  const cookie = (req, value, maxAgeS) =>
    `${SESSION.cookie}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeS}${secureCookie(req) ? '; Secure' : ''}`;

  function send(res, status, body, extra = {}) {
    const headers = { ...SECURITY_HEADERS, ...extra };
    res.writeHead(status, headers);
    res.end(JSON.stringify(body));
  }

  /** Same-origin, or an allowed cross-origin caller. Requests with no Origin (curl, bearer tools) pass: they carry no ambient cookies. */
  function originOk(req) {
    const origin = req.headers.origin;
    if (!origin) return { ok: true };
    if (config.corsOrigins.includes(origin)) return { ok: true, cors: origin };
    try { if (new URL(origin).host === req.headers.host) return { ok: true }; } catch { /* malformed */ }
    return { ok: false };
  }

  const routes = {
    'GET /api/status': async () => ({ body: { accounts: Boolean(auth) } }),

    'POST /api/register': async (req) => {
      const out = await auth.register(await readJson(req, config.maxBodyBytes), clientIp(req, config.trustProxy));
      return { status: 201, body: session(out), cookie: out };
    },
    'POST /api/login': async (req) => {
      const out = await auth.login(await readJson(req, config.maxBodyBytes), clientIp(req, config.trustProxy));
      return { body: session(out), cookie: out };
    },
    'POST /api/logout': async (req) => {
      await auth.logout(tokenFrom(req));
      return { body: { ok: true }, clearCookie: true };
    },
    'GET /api/me': async (req) => ({ body: { account: pub(await need(req)) } }),
    'GET /api/admin/reports': async (req, url) => {
      await needAdmin(req);
      return { body: await bans.reports({ all: url.searchParams.get('all') === '1' }) };
    },
    'GET /api/admin/bans': async (req) => { await needAdmin(req); return { body: { bans: await bans.list() } }; },
    'POST /api/admin/reports/dismiss': (req) => adminAct(req, (body, by) => bans.dismiss(body.id, body.dismissed !== false, by)),
    'POST /api/admin/ban': (req) => adminAct(req, (body, by) => bans.ban(body, by)),
    'POST /api/admin/unban': (req) => adminAct(req, (body, by) => bans.unban(body.username, by)),
    'GET /api/friends': async (req) => ({ body: await friends.list((await need(req)).id) }),
    'POST /api/friends': async (req) => {
      const acct = await need(req);
      const { op, username } = await readJson(req, config.maxBodyBytes);
      if (op !== 'add' && op !== 'remove') throw new HttpError(422, 'bad_op', 'Unknown action');
      const out = await friends[op](acct.id, username);
      if (!out.ok) throw new HttpError({ unknown: 404, rate: 429, self: 422 }[out.code] ?? 409, out.code, out.m);
      return { body: { message: out.m, ...(await friends.list(acct.id)) } };
    },
    'GET /api/party': async (req) => { const a = await need(req); return { body: parties.view({ id: a.id, username: a.username }) }; },
    'POST /api/party': async (req) => {
      const a = await need(req), me = { id: a.id, username: a.username };
      const body = await readJson(req, config.maxBodyBytes);
      const out = await parties.act(me, body.op, body);
      if (!out) throw new HttpError(422, 'bad_op', 'Unknown action');
      if (!out.ok) throw new HttpError(out.code === 'rate' ? 429 : 409, out.code, out.m);
      return { body: { message: out.m, ...parties.view(me) } };
    },
    'GET /api/stash': async (req) => {
      const id = (await need(req)).id;
      return { body: { ...(await readStash(db, id, { locked })), presets: await listPresets(db, id) } };
    },
    'GET /api/cosmetics': async (req) => ({ body: await readCosmetics(db, (await need(req)).id) }),
    'POST /api/cosmetics': async (req) => {
      const acct = await need(req);
      throttle(acct.id);
      const out = await equipCosmetics(db, acct.id, await readJson(req, config.maxBodyBytes));
      if (out.error) throw new HttpError(out.error === 'locked' ? 409 : 422, out.error, out.error === 'locked' ? 'You have not earned that yet' : 'Unknown cosmetic');
      return { body: out };
    },
    'GET /api/profile': async (req, url) => {
      const acct = await need(req);
      const account = { ...pub(acct), createdAt: acct.createdAt };
      return { body: { account, ...(await readProfile(db, acct.id, { before: url.searchParams.get('before') ?? undefined })) } };
    },
    'GET /api/player': async (req, url) => {
      await need(req);
      const who = await findPlayer(db, url.searchParams.get('name'));
      if (!who) throw new HttpError(404, 'not_found', 'No player by that name');
      const account = { username: who.username, createdAt: who.createdAt };
      return { body: { account, ...(await readProfile(db, who.id, { before: url.searchParams.get('before') ?? undefined })) } };
    },
    'GET /api/leaderboard': async (req, url) => {
      const acct = await need(req);
      const by = url.searchParams.get('by') ?? 'wins';
      if (!Object.hasOwn(BOARDS, by)) throw new HttpError(422, 'unknown_board', 'No such leaderboard');
      const others = url.searchParams.get('people') === 'others';
      let hit = standings.get(others);
      if (!hit || now() - hit.at >= CAREER.boardCacheMs) standings.set(others, (hit = { at: now(), rows: await readStandings(db, { others, now: now() }) }));
      return { body: rankBoard(hit.rows, by, acct.username) };
    },
    'POST /api/workshop/preview': async (req) => {
      const acct = await need(req);
      throttle(acct.id);
      const body = await readJson(req, config.maxBodyBytes);
      return { body: await workshopCall(() => workshop.preview(acct.id, body.action, body)) };
    },
  };
  for (const action of ['merge', 'fuse', 'reroll', 'salvage']) {
    routes[`POST /api/workshop/${action}`] = async (req) => {
      const acct = await need(req);
      throttle(acct.id);
      const body = await readJson(req, config.maxBodyBytes);
      return { body: await workshopCall(() => workshop.act(acct.id, action, body)) };
    };
  }
  /** Per account, workshop calls (previews too) are counted; past the limit the account waits (429 with Retry-After). */
  function throttle(accountId) {
    const key = `ws:${accountId}`;
    const wait = workshopLimit.wait(key);
    if (wait) throw new HttpError(429, 'rate_limited', 'Too many workshop actions, try again shortly', { 'Retry-After': String(Math.ceil(wait / 1000)) });
    workshopLimit.hit(key);
  }
  async function workshopCall(fn) {
    try { return await fn(); } catch (e) {
      if (e instanceof WorkshopError) throw new HttpError(e.status, e.code, e.message);
      if (e instanceof StashError) throw new HttpError(e.code === 'short' ? 409 : e.code === 'not_found' ? 404 : 422, e.code, e.message);
      throw e;
    }
  }
  const session = (out) => ({ account: pub(out.account), token: out.token, expiresAt: out.expiresAt });
  const isAdmin = (a) => config.admins.includes(a.username.toLowerCase());
  const pub = (a) => ({ id: a.id, username: a.username, ...(isAdmin(a) ? { admin: true } : {}) });
  async function needAdmin(req) {
    const acct = await auth.verify(tokenFrom(req));
    if (!acct || !bans || !isAdmin(acct)) throw new HttpError(404, 'not_found', 'Not found');
    return acct;
  }
  async function adminAct(req, fn) {
    const acct = await needAdmin(req);
    const body = await readJson(req, config.maxBodyBytes);
    try {
      const out = await fn(body, acct.username);
      log?.event?.('admin', { action: req.url.split('/').pop() }); // never names
      return { body: { ok: true, ...(out ?? {}) } };
    } catch (e) {
      if (e instanceof BanError) throw new HttpError(e.status, e.code, e.message);
      throw e;
    }
  }
  async function need(req) {
    const acct = await auth.verify(tokenFrom(req));
    if (!acct) throw new HttpError(401, 'unauthorized', 'Sign in first');
    return acct;
  }

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) return false;
    const o = originOk(req);
    const cors = o.cors ? {
      'Access-Control-Allow-Origin': o.cors, 'Vary': 'Origin',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '600',
    } : { Vary: 'Origin' };
    try {
      if (!o.ok) throw new HttpError(403, 'bad_origin', 'Cross-origin request refused');
      if (req.method === 'OPTIONS') { res.writeHead(204, { ...SECURITY_HEADERS, ...cors }); res.end(); return true; }
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) {
        const allowed = Object.keys(routes).filter((k) => k.endsWith(` ${url.pathname}`)).map((k) => k.split(' ')[0]);
        if (allowed.length) throw new HttpError(405, 'method', 'Method not allowed', { Allow: allowed.join(', ') });
        throw new HttpError(404, 'not_found', 'Not found');
      }
      if (!auth && url.pathname !== '/api/status') throw new HttpError(503, 'accounts_unavailable', 'Accounts are not enabled on this server');
      const out = await route(req, url);
      const headers = { ...cors };
      if (out.cookie) headers['Set-Cookie'] = cookie(req, out.cookie.token, Math.floor(SESSION.ttlMs / 1000));
      if (out.clearCookie) headers['Set-Cookie'] = cookie(req, '', 0);
      send(res, out.status || 200, out.body, headers);
    } catch (e) {
      const known = e instanceof HttpError || e instanceof AuthError;
      if (!known) { if (log) log.error('api', e); else console.error(`api failed: ${e?.message || e}`); } // error text only: never request bodies or tokens
      const status = known ? e.status : 500;
      const headers = { ...cors, ...(e.headers || {}) };
      if (e.headers?.Connection === 'close') res.on('finish', () => req.destroy());
      if (e instanceof AuthError && e.retryAfterMs) headers['Retry-After'] = String(Math.ceil(e.retryAfterMs / 1000));
      send(res, status, { error: known ? e.message : 'Server error', code: known ? e.code : 'server_error' }, headers);
    }
    return true;
  };
}
