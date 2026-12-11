// P5.4: the client half of accounts and the lobby: the pure parts (no DOM). Credentials, the session store, the account
// controller against a fake fetch, the create-form validation, listing rows, lobby error texts and the pre-deploy models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSession, saveSession, clearSession, checkCredentials, createAccount } from '../client/src/account.js';
import { validateCreate, rowModel, errorText, fetchMatches } from '../client/src/lobby.js';
import { budgetModel, settingsModel, stashModel } from '../client/src/predeploy.js';
import * as D from '../client/src/lobby-data.js';
import { SETTING_OPTIONS, SETTING_DEFAULTS, SIZE as SERVER_SIZE, NAME, LOBBY_TEXT } from '../server/lobby-data.js';
import { USERNAME, PASSWORD } from '../server/account-data.js';
import { validateSettings } from '../server/lobby.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const reply = (status, json) => ({ ok: status >= 200 && status < 300, status, json: async () => json });

test('client lists and limits match the server data', () => {
  assert.deepEqual(D.USERNAME, { min: USERNAME.min, max: USERNAME.max, pattern: USERNAME.pattern });
  assert.deepEqual(D.PASSWORD, { min: PASSWORD.min, max: PASSWORD.max });
  assert.deepEqual(D.SIZE, SERVER_SIZE);
  assert.equal(D.NAME_MAX, NAME.max);
  for (const key of Object.keys(D.OPTIONS)) {
    const server = Object.keys(SETTING_OPTIONS[key]).filter((v) => !(key === 'fields' && v === 'auto'));
    assert.deepEqual(D.OPTIONS[key].map(([id]) => id).sort(), server.sort(), key);
  }
  assert.deepEqual(D.DEFAULT_SETTINGS, { ...SETTING_DEFAULTS });
  for (const code of Object.keys(LOBBY_TEXT)) assert.equal(D.LOBBY_ERRORS[code], LOBBY_TEXT[code], code);
});

test('session store: round trip, expiry, junk', () => {
  const s = memory();
  assert.equal(readSession(s), null);
  saveSession(s, { token: 't1', username: 'ann', expiresAt: 5000 });
  assert.deepEqual(readSession(s, 1000), { token: 't1', username: 'ann', expiresAt: 5000 });
  assert.equal(readSession(s, 6000), null, 'expired');
  s.setItem(D.SESSION_KEY, '{nope');
  assert.equal(readSession(s), null);
  s.setItem(D.SESSION_KEY, JSON.stringify({ token: 5 }));
  assert.equal(readSession(s), null);
  saveSession(s, { token: 't2', username: 'bob' });
  clearSession(s);
  assert.equal(readSession(s), null);
});

test('credential checks mirror the server rules', () => {
  assert.equal(checkCredentials('ann_1', 'a long enough pass', { register: true }), null);
  assert.ok(checkCredentials('an', 'a long enough pass', { register: true }), 'too short');
  assert.ok(checkCredentials('_ann', 'a long enough pass', { register: true }), 'bad first character');
  assert.ok(checkCredentials('ann smith', 'a long enough pass', { register: true }), 'space');
  assert.ok(checkCredentials('ann', 'short', { register: true }), 'short password');
  assert.ok(checkCredentials('ann', 'x'.repeat(129), { register: true }), 'long password');
  assert.equal(checkCredentials('ann', 'x', { register: false }), null, 'login leaves the judging to the server');
  assert.ok(checkCredentials('', 'x'), 'empty username');
  assert.ok(checkCredentials('ann', ''), 'empty password');
});

function fakeServer({ accounts = true } = {}) {
  const calls = [];
  const fetchFn = async (path, opt = {}) => {
    calls.push({ path, method: opt.method || 'GET', auth: opt.headers?.Authorization, body: opt.body ? JSON.parse(opt.body) : null });
    if (path === '/api/status') return reply(200, { accounts });
    if (path === '/api/login' || path === '/api/register') {
      const b = JSON.parse(opt.body);
      if (b.password === 'wrong password!') return reply(401, { error: 'Wrong username or password', code: 'invalid_credentials' });
      return reply(path === '/api/register' ? 201 : 200, { account: { id: 1, username: b.username }, token: 'tok-1', expiresAt: 9e12 });
    }
    if (path === '/api/me') return reply(opt.headers?.Authorization === 'Bearer tok-1' ? 200 : 401, opt.headers?.Authorization === 'Bearer tok-1' ? { account: { id: 1, username: 'ann' } } : { error: 'Sign in first', code: 'unauthorized' });
    if (path === '/api/logout') return reply(200, { ok: true });
    if (path === '/api/stash') return reply(200, { cap: 60, catalystCap: 99, items: [], catalysts: {} });
    return reply(404, {});
  };
  return { fetchFn, calls };
}

test('account controller: register, login, logout, token', async () => {
  const s = memory(), srv = fakeServer();
  const a = createAccount({ fetchFn: srv.fetchFn, storage: s });
  assert.deepEqual(a.state(), { available: null, username: null });
  await a.init();
  assert.deepEqual(a.state(), { available: true, username: null });
  assert.equal(a.token(), null);
  assert.equal((await a.login('ann', 'wrong password!')).error, 'Wrong username or password');
  assert.equal((await a.register('an', 'a long enough pass')).ok, false, 'checked locally, never sent');
  assert.equal(srv.calls.filter((c) => c.path === '/api/register').length, 0);
  assert.equal((await a.register('ann', 'a long enough pass')).ok, true);
  assert.equal(a.token(), 'tok-1');
  assert.equal(a.state().username, 'ann');
  assert.equal(readSession(s).token, 'tok-1');
  assert.equal((await a.stash()).stash.cap, 60);
  assert.equal(srv.calls.at(-1).auth, 'Bearer tok-1');
  let n = 0; a.onChange(() => n++);
  await a.logout();
  assert.equal(a.token(), null);
  assert.equal(readSession(s), null);
  assert.ok(n >= 1);
  assert.equal(srv.calls.at(-1).path, '/api/logout');
  assert.equal((await a.stash()).ok, false, 'guests have no stash');
});

test('account controller: a saved session is verified; a dead one is dropped; no database means guests only', async () => {
  const s = memory();
  saveSession(s, { token: 'tok-1', username: 'old' });
  const a = createAccount({ fetchFn: fakeServer().fetchFn, storage: s });
  await a.init();
  assert.equal(a.state().username, 'ann', 'the name comes from the server');
  saveSession(s, { token: 'dead', username: 'x' });
  const b = createAccount({ fetchFn: fakeServer().fetchFn, storage: s });
  await b.init();
  assert.equal(b.token(), null);
  assert.equal(readSession(s), null);
  saveSession(s, { token: 'tok-1', username: 'ann' });
  const c = createAccount({ fetchFn: fakeServer({ accounts: false }).fetchFn, storage: s });
  await c.init();
  assert.deepEqual(c.state(), { available: false, username: null });
  assert.equal(readSession(s), null);
  const d = createAccount({ fetchFn: async () => { throw new Error('offline'); }, storage: memory() });
  await d.init();
  assert.equal(d.state().available, false, 'a static host with no API is guests only');
  assert.equal((await d.login('ann', 'x')).ok, false);
});

test('create form: defaults pass the server validator; bad input is named', () => {
  const v = validateCreate({ ...D.DEFAULT_SETTINGS, name: '  Practice ' });
  assert.equal(v.ok, true);
  assert.equal(v.name, 'Practice');
  assert.equal(validateSettings(v.settings).ok, true, 'the server accepts what the form builds');
  for (const key of Object.keys(D.OPTIONS)) for (const [id] of D.OPTIONS[key]) {
    const r = validateCreate({ ...D.DEFAULT_SETTINGS, [key]: id });
    assert.equal(r.ok, true, `${key}=${id}`);
    assert.equal(validateSettings(r.settings).ok, true, `server ${key}=${id}`);
  }
  assert.equal(validateCreate({ ...D.DEFAULT_SETTINGS, fields: '3' }).settings.fields, 3);
  assert.equal('economy' in validateCreate({ ...D.DEFAULT_SETTINGS, economy: 'classic', construction: 'auto' }).settings, false, 'retired settings are ignored');
  assert.ok(validateCreate({ ...D.DEFAULT_SETTINGS, size: 1 }).errors.size);
  assert.ok(validateCreate({ ...D.DEFAULT_SETTINGS, size: 11 }).errors.size);
  assert.ok(validateCreate({ ...D.DEFAULT_SETTINGS, size: 4.5 }).errors.size);
  assert.ok(validateCreate({ ...D.DEFAULT_SETTINGS, size: 'many' }).errors.size);
  assert.ok(validateCreate({ ...D.DEFAULT_SETTINGS, budget: 'free' }).errors.budget);
  assert.ok(validateCreate({ ...D.DEFAULT_SETTINGS, name: 'x'.repeat(D.NAME_MAX + 1) }).errors.name);
  assert.equal(validateCreate({}).ok, true, 'an empty form is the defaults');
});

test('listing rows and lobby errors', async () => {
  const row = { id: 'abc', name: '<b>Pit</b>', main: false, settings: { ...D.DEFAULT_SETTINGS, fields: '5' }, players: 3, connected: 3, seats: 5, state: 'playing', age: 10, time: 5 };
  const m = rowModel(row);
  assert.equal(m.title, '<b>Pit</b>', 'text, never markup');
  assert.equal(m.joinable, true);
  assert.ok(m.meta.includes('5 v 5') && m.meta.includes('Skirmish') && m.meta.includes('Playing'));
  assert.equal(rowModel({ ...row, connected: 7 }).full, true);
  assert.equal(rowModel({ ...row, connected: 7 }).joinable, false);
  assert.equal(rowModel({ ...row, state: 'ended' }).joinable, false);
  assert.ok(rowModel({ id: 'z' }).title === '');
  assert.equal(errorText({ code: 'full' }), D.LOBBY_ERRORS.full);
  assert.equal(errorText({ code: 'nope' }), D.LOBBY_UI.generic);
  assert.equal(errorText({ code: 'rate', m: 'Server words' }), 'Server words');
  assert.equal(errorText(null), D.LOBBY_UI.generic);
  const ok = await fetchMatches(async () => reply(200, { matches: [row], max: 4, online: true }));
  assert.deepEqual([ok.ok, ok.matches.length, ok.max], [true, 1, 4]);
  assert.equal((await fetchMatches(async () => reply(503, {}))).ok, false);
  assert.equal((await fetchMatches(async () => { throw new Error('x'); })).ok, false);
  assert.equal((await fetchMatches(async () => reply(200, { nope: 1 }))).ok, false);
});

test('pre-deploy models', () => {
  assert.equal(budgetModel({ budget: 'fresh' }).value, 0);
  assert.equal(budgetModel({ budget: 'unlimited' }).value, Infinity);
  assert.match(budgetModel({ budget: 'veteran' }).text, /Veteran.*24/);
  assert.equal(budgetModel({}).id, 'skirmish', 'unknown falls back to the default');
  const facts = settingsModel({ ...D.DEFAULT_SETTINGS });
  assert.deepEqual(facts[0], ['Team size', '5 v 5']);
  assert.equal(facts.length, 1 + Object.keys(D.OPTIONS).length);
  const st = stashModel({ cap: 60, items: [{ uid: 'i1', base: 'nothing-here', tier: 2 }], catalysts: { assault: 2, breach: 0 } });
  assert.equal(st.count, 1);
  assert.equal(st.items[0].name, 'nothing-here');
  assert.deepEqual(st.catalysts, [['assault', 2]]);
  assert.equal(stashModel(null).count, 0);
});
