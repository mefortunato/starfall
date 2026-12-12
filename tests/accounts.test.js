import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { openStorage } from '../server/storage/index.js';
import { createAuth, hashPassword, verifyPassword, usernameError, passwordError, BAD_LOGIN } from '../server/auth.js';
import { RateLimiter } from '../server/ratelimit.js';
import { createApi, clientIp } from '../server/api.js';
import { loadConfig } from '../server/config.js';
import * as stash from '../server/stash.js';
import { STASH_CAP, CATALYST_CAP, SESSION, LIMITS } from '../server/account-data.js';
import { makeItem } from '../shared/game/items.js';
import { BASES } from '../shared/game/items-data.js';

const FAST = { N: 1024, r: 8, p: 1, keyLen: 64, saltLen: 16 }; // cheap scrypt for tests
const PW = 'correct horse battery';
let hasLibsql = true;
try { await import('@libsql/client'); } catch { hasLibsql = false; }

function clock(t = 1_000_000) {
  const c = () => t;
  c.advance = (ms) => { t += ms; };
  return c;
}
async function setup(opts = {}) {
  const now = clock();
  const db = await openStorage({ url: opts.url || ':memory:', driver: opts.driver });
  const auth = createAuth(db, { now, scryptParams: FAST });
  return { db, auth, now };
}
function item() {
  const base = (Array.isArray(BASES) ? BASES : Object.values(BASES)).find((b) => b.kind === 'implant') || (Array.isArray(BASES) ? BASES[0] : Object.values(BASES)[0]);
  return makeItem(base.id, 1, []);
}

describe('passwords', () => {
  test('hash then verify; wrong password fails', async () => {
    const h = await hashPassword(PW, FAST);
    assert.ok(h.startsWith('scrypt$1024$8$1$'));
    assert.equal(await verifyPassword(PW, h), true);
    assert.equal(await verifyPassword(PW + 'x', h), false);
    assert.equal(await verifyPassword('', h), false);
  });
  test('each hash has its own salt', async () => {
    const [a, b] = [await hashPassword(PW, FAST), await hashPassword(PW, FAST)];
    assert.notEqual(a, b);
    assert.notEqual(a.split('$')[4], b.split('$')[4]);
  });
  test('malformed or hostile stored hashes verify as false instead of throwing', async () => {
    for (const bad of ['', 'x', 'scrypt$1$2$3', 'bcrypt$1024$8$1$aa$bb', 'scrypt$999999999$8$1$aa$bb', 'scrypt$1024$8$1$$', null, undefined]) {
      assert.equal(await verifyPassword(PW, bad), false, String(bad));
    }
  });
  test('the password is not in the stored hash', async () => {
    assert.ok(!(await hashPassword(PW, FAST)).includes(PW));
  });
});

describe('rules', () => {
  test('usernames', () => {
    assert.equal(usernameError('Nova_7'), null);
    for (const bad of ['', 'ab', 'a'.repeat(21), '_x_', 'has space', 'émile', 'a;b', 'Admin', 'ROOT', 42, null, "x' OR 1=1"]) assert.ok(usernameError(bad), String(bad));
  });
  test('passwords', () => {
    assert.equal(passwordError(PW, 'nova'), null);
    for (const bad of ['short', 'a'.repeat(129), 'aaaaaaaaaaaa', 'password123', 'NovaNovaNova', 7]) {
      assert.ok(passwordError(bad, bad === 'NovaNovaNova' ? 'novanovanova' : 'nova'), String(bad));
    }
  });
});

describe('rate limiter', () => {
  test('locks after max, backs off exponentially, forgives after a quiet window', () => {
    const now = clock();
    const rl = new RateLimiter({ max: 3, windowMs: 1000, lockMs: 100, maxLockMs: 250 }, { now });
    rl.hit('k'); rl.hit('k');
    assert.equal(rl.wait('k'), 0);
    rl.hit('k');
    assert.equal(rl.wait('k'), 100);
    now.advance(101);
    assert.equal(rl.wait('k'), 0);
    rl.hit('k'); rl.hit('k'); rl.hit('k');
    assert.equal(rl.wait('k'), 200);
    now.advance(201);
    rl.hit('k'); rl.hit('k'); rl.hit('k');
    assert.equal(rl.wait('k'), 250); // capped
    now.advance(5000);
    rl.hit('k');
    assert.equal(rl.wait('k'), 0);
  });
  test('keys are independent, reset clears failures, memory is bounded', () => {
    const now = clock();
    const rl = new RateLimiter({ max: 2, windowMs: 1000, lockMs: 100, maxLockMs: 100 }, { now, maxKeys: 5 });
    rl.hit('a'); rl.hit('a');
    assert.ok(rl.wait('a') > 0);
    assert.equal(rl.wait('b'), 0);
    rl.hit('b'); rl.reset('b'); rl.hit('b');
    assert.equal(rl.wait('b'), 0);
    for (let i = 0; i < 50; i++) rl.hit(`k${i}`);
    assert.ok(rl.keys.size <= 5);
  });
});

for (const [name, mk, skip] of [
  ['sqlite', () => setup(), false],
  ['libsql file: mode', async () => setup({ url: `file:${(await import('node:fs')).mkdtempSync((await import('node:os')).tmpdir() + '/sf-')}/x.db`, driver: 'libsql' }), hasLibsql ? false : '@libsql/client is not installed'],
]) {
  describe(`accounts on ${name}`, { skip }, () => {
    test('register, then login, verify, logout', async () => {
      const { auth, db } = await mk();
      const reg = await auth.register({ username: 'Nova', password: PW }, '1.1.1.1');
      assert.equal(reg.account.username, 'Nova');
      assert.ok(reg.token.length >= 40);
      assert.equal((await auth.verify(reg.token)).username, 'Nova');
      const login = await auth.login({ username: 'nova', password: PW }, '1.1.1.1'); // case-insensitive
      assert.notEqual(login.token, reg.token);
      assert.equal((await auth.verify(login.token)).id, reg.account.id);
      await auth.logout(login.token);
      assert.equal(await auth.verify(login.token), null);
      assert.ok(await auth.verify(reg.token)); // other session unaffected
      await auth.logout('no-such-token'); // harmless
      await db.close();
    });

    test('only hashes are stored: neither the password nor the token', async () => {
      const { auth, db } = await mk();
      const reg = await auth.register({ username: 'Nova', password: PW });
      const dump = JSON.stringify([await db.query('SELECT * FROM accounts'), await db.query('SELECT * FROM sessions')]);
      assert.ok(!dump.includes(PW));
      assert.ok(!dump.includes(reg.token));
      assert.ok(dump.includes(crypto.createHash('sha256').update(reg.token).digest('hex')));
      await db.close();
    });

    test('duplicate usernames (any case) are refused', async () => {
      const { auth, db } = await mk();
      await auth.register({ username: 'Nova', password: PW });
      await assert.rejects(auth.register({ username: 'NOVA', password: PW }), { code: 'taken', status: 409 });
      await db.close();
    });

    test('invalid registrations are refused and create nothing', async () => {
      const { auth, db } = await mk();
      await assert.rejects(auth.register({ username: 'x', password: PW }), { code: 'invalid' });
      await assert.rejects(auth.register({ username: 'Nova', password: 'short' }), { code: 'invalid' });
      await assert.rejects(auth.register({}), { code: 'invalid' });
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM accounts')).n, 0);
      await db.close();
    });

    test('a failed login gives the same error whether or not the username exists', async () => {
      const { auth, db } = await mk();
      await auth.register({ username: 'Nova', password: PW });
      const errs = [];
      for (const c of [{ username: 'Nova', password: 'wrong password!' }, { username: 'Ghost', password: 'wrong password!' }, { username: 5, password: 5 }, { username: 'Nova' }, {}]) {
        errs.push(await auth.login(c, 'ip').catch((e) => e));
      }
      for (const e of errs) assert.deepEqual([e.code, e.status, e.message], ['bad_login', 401, BAD_LOGIN]);
      await db.close();
    });

    test('sessions expire', async () => {
      const { auth, db, now } = await mk();
      const reg = await auth.register({ username: 'Nova', password: PW });
      now.advance(SESSION.ttlMs - 1);
      assert.ok(await auth.verify(reg.token));
      now.advance(1);
      assert.equal(await auth.verify(reg.token), null);
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM sessions')).n, 0); // pruned
      await db.close();
    });

    test('sweep removes expired sessions; tokens of the wrong shape never hit the database', async () => {
      const { auth, db, now } = await mk();
      await auth.register({ username: 'Nova', password: PW });
      now.advance(SESSION.ttlMs + 1);
      assert.equal(await auth.sweep(), 1);
      for (const bad of [undefined, null, 5, '', 'short', 'x'.repeat(500), { a: 1 }]) assert.equal(await auth.verify(bad), null);
      await db.close();
    });

    test('each login mints a new token and only the newest sessions are kept', async () => {
      const { auth, db, now } = await mk();
      const first = await auth.register({ username: 'Nova', password: PW });
      const tokens = [first.token];
      for (let i = 0; i < SESSION.maxPerAccount + 2; i++) { now.advance(1000); tokens.push((await auth.login({ username: 'Nova', password: PW }, `ip${i}`)).token); }
      assert.equal(new Set(tokens).size, tokens.length);
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM sessions')).n, SESSION.maxPerAccount);
      assert.equal(await auth.verify(first.token), null);
      assert.ok(await auth.verify(tokens.at(-1)));
      await db.close();
    });

    test('login throttling by username and by IP, with a Retry-After, and a good login is not blocked before the limit', async () => {
      const { auth, db, now } = await mk();
      await auth.register({ username: 'Nova', password: PW });
      for (let i = 0; i < LIMITS.loginUser.max; i++) await assert.rejects(auth.login({ username: 'Nova', password: 'nope nope nope' }, `10.0.0.${i}`), { code: 'bad_login' });
      const locked = await auth.login({ username: 'Nova', password: PW }, '10.9.9.9').catch((e) => e); // right password, still locked
      assert.deepEqual([locked.code, locked.status], ['rate_limited', 429]);
      assert.ok(locked.retryAfterMs > 0);
      now.advance(locked.retryAfterMs + 1);
      assert.ok((await auth.login({ username: 'Nova', password: PW }, '10.9.9.9')).token);
      // one IP guessing many usernames
      for (let i = 0; i < LIMITS.loginIp.max; i++) await assert.rejects(auth.login({ username: `user${i}`, password: 'nope nope nope' }, '6.6.6.6'), { code: 'bad_login' });
      await assert.rejects(auth.login({ username: 'fresh', password: 'nope nope nope' }, '6.6.6.6'), { code: 'rate_limited' });
      await db.close();
    });

    test('registration is throttled per IP', async () => {
      const { auth, db } = await mk();
      for (let i = 0; i < LIMITS.registerIp.max; i++) await auth.register({ username: `user${i}`, password: PW }, '7.7.7.7');
      await assert.rejects(auth.register({ username: 'one_more', password: PW }, '7.7.7.7'), { code: 'rate_limited' });
      assert.ok(await auth.register({ username: 'other_ip', password: PW }, '8.8.8.8'));
      await db.close();
    });

    test('stash: add, list, remove, with real validated items', async () => {
      const { auth, db } = await mk();
      const { account } = await auth.register({ username: 'Nova', password: PW });
      const stored = await stash.addItems(db, account.id, [item(), item()]);
      assert.equal(new Set(stored.map((s) => s.uid)).size, 2);
      const view = await stash.readStash(db, account.id);
      assert.equal(view.cap, STASH_CAP);
      assert.equal(view.items.length, 2);
      assert.deepEqual(view.items.map((i) => i.uid), stored.map((s) => s.uid));
      assert.equal(await stash.removeItems(db, account.id, [stored[0].uid]), 1);
      assert.equal((await stash.listItems(db, account.id)).length, 1);
      await assert.rejects(stash.removeItems(db, account.id, [stored[0].uid]), { code: 'not_found' });
      await db.close();
    });

    test('stash: invalid items are refused and nothing is stored', async () => {
      const { auth, db } = await mk();
      const { account } = await auth.register({ username: 'Nova', password: PW });
      for (const bad of [{ base: 'nope', tier: 1, traits: [] }, { ...item(), tier: 9 }, { ...item(), traits: [{ id: 'nope', roll: 0.5 }] }, null, 'x']) {
        await assert.rejects(stash.addItems(db, account.id, [item(), bad]), { code: 'bad_item' });
      }
      assert.equal((await stash.listItems(db, account.id)).length, 0);
      await db.close();
    });

    test('stash: cap of 60, all-or-nothing, and the database trigger backs it up', async () => {
      const { auth, db } = await mk();
      const { account } = await auth.register({ username: 'Nova', password: PW });
      await stash.addItems(db, account.id, Array.from({ length: STASH_CAP - 1 }, item));
      await assert.rejects(stash.addItems(db, account.id, [item(), item()]), { code: 'stash_full' });
      assert.equal((await stash.listItems(db, account.id)).length, STASH_CAP - 1);
      await stash.addItems(db, account.id, [item()]);
      await assert.rejects(stash.addItems(db, account.id, [item()]), { code: 'stash_full' });
      // bypass the code check: the trigger still refuses
      await assert.rejects(db.run("INSERT INTO stash_items (uid, owner, item, created_at) VALUES ('raw', ?, '{}', 0)", [account.id]), /stash full/);
      // another account is unaffected
      const other = (await auth.register({ username: 'Other', password: PW }, 'x')).account;
      await stash.addItems(db, other.id, [item()]);
      await db.close();
    });

    test('stash: an item belongs to one owner; one account cannot remove another\'s items', async () => {
      const { auth, db } = await mk();
      const a = (await auth.register({ username: 'Alpha', password: PW }, '1')).account;
      const b = (await auth.register({ username: 'Bravo', password: PW }, '2')).account;
      const [x] = await stash.addItems(db, a.id, [item()]);
      await assert.rejects(db.run("INSERT INTO stash_items (uid, owner, item, created_at) VALUES (?, ?, '{}', 0)", [x.uid, b.id]), /UNIQUE|constraint/i);
      await assert.rejects(stash.removeItems(db, b.id, [x.uid]), { code: 'not_found' });
      assert.equal((await stash.listItems(db, a.id)).length, 1);
      assert.equal((await stash.listItems(db, b.id)).length, 0);
      await db.close();
    });

    test('stash: a corrupt row is skipped, not fatal', async () => {
      const { auth, db } = await mk();
      const { account } = await auth.register({ username: 'Nova', password: PW });
      await stash.addItems(db, account.id, [item()]);
      await db.run("INSERT INTO stash_items (uid, owner, item, created_at) VALUES ('bad1', ?, '{not json', 1)", [account.id]);
      await db.run("INSERT INTO stash_items (uid, owner, item, created_at) VALUES ('bad2', ?, '{\"base\":\"zzz\"}', 2)", [account.id]);
      assert.equal((await stash.listItems(db, account.id)).length, 1);
      await db.close();
    });

    test('catalysts: per family, capped at 99, spend is all-or-nothing', async () => {
      const { auth, db } = await mk();
      const { account } = await auth.register({ username: 'Nova', password: PW });
      assert.equal((await stash.listCatalysts(db, account.id)).assault, 0);
      assert.equal(await stash.addCatalysts(db, account.id, 'assault', 90), 90);
      assert.equal(await stash.addCatalysts(db, account.id, 'assault', 20), CATALYST_CAP - 90);
      assert.equal((await stash.listCatalysts(db, account.id)).assault, CATALYST_CAP);
      await assert.rejects(db.run("UPDATE catalysts SET count = 100 WHERE family = 'assault'"), /CHECK|constraint/i);
      await stash.spendCatalysts(db, account.id, 'assault', 9);
      assert.equal((await stash.listCatalysts(db, account.id)).assault, 90);
      await assert.rejects(stash.spendCatalysts(db, account.id, 'assault', 91), { code: 'short' });
      await assert.rejects(stash.spendCatalysts(db, account.id, 'breach', 1), { code: 'short' });
      assert.equal((await stash.listCatalysts(db, account.id)).assault, 90);
      for (const bad of [['nope', 1], ['assault', 0], ['assault', 1.5], ['assault', -1], ['__proto__', 1]]) {
        await assert.rejects(stash.addCatalysts(db, account.id, ...bad), { code: 'bad_catalyst' });
      }
      await db.close();
    });

    test('a failed stash write inside a larger transaction rolls the whole thing back', async () => {
      const { auth, db } = await mk();
      const { account } = await auth.register({ username: 'Nova', password: PW });
      await assert.rejects(db.transaction(async (tx) => {
        await tx.run('INSERT INTO catalysts (owner, family, count) VALUES (?, ?, ?)', [account.id, 'hunter', 5]);
        await tx.run('INSERT INTO catalysts (owner, family, count) VALUES (?, ?, ?)', [account.id, 'hunter', 6]); // duplicate key
      }));
      assert.equal((await stash.listCatalysts(db, account.id)).hunter, 0);
      await db.close();
    });
  });
}

// ---- HTTP API over a real server on an ephemeral port

async function startApi({ withDb = true, env = {}, scrypt = FAST } = {}) {
  const config = loadConfig({ ...env }, {});
  const db = withDb ? await openStorage({ url: ':memory:' }) : null;
  const auth = db ? createAuth(db, { scryptParams: scrypt }) : null;
  const api = createApi({ db, auth, config });
  const server = http.createServer(async (req, res) => { if (!(await api(req, res))) { res.statusCode = 404; res.end('static'); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { body, headers = {}, raw } = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(body !== undefined || raw ? { 'content-type': 'application/json' } : {}), ...headers }, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, json, text };
  };
  return { call, base, db, close: async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await db?.close(); } };
}

describe('HTTP API', () => {
  test('register, me, stash, logout with a bearer token', async () => {
    const s = await startApi();
    const reg = await s.call('POST', '/api/register', { body: { username: 'Nova', password: PW } });
    assert.equal(reg.status, 201);
    assert.deepEqual(Object.keys(reg.json.account).sort(), ['id', 'username']);
    const auth = { authorization: `Bearer ${reg.json.token}` };
    assert.equal((await s.call('GET', '/api/me', { headers: auth })).json.account.username, 'Nova');
    const st = await s.call('GET', '/api/stash', { headers: auth });
    assert.deepEqual([st.json.cap, st.json.catalystCap, st.json.items], [60, 99, []]);
    assert.equal(st.json.catalysts.command, 0);
    assert.equal((await s.call('POST', '/api/logout', { headers: auth, body: {} })).status, 200);
    assert.equal((await s.call('GET', '/api/me', { headers: auth })).status, 401);
    await s.close();
  });

  test('the session cookie is HttpOnly and SameSite=Strict, works instead of a bearer, and is cleared on logout', async () => {
    const s = await startApi();
    const reg = await s.call('POST', '/api/register', { body: { username: 'Nova', password: PW } });
    const set = reg.headers.get('set-cookie');
    assert.match(set, /^sf_session=[\w-]+; Path=\/; HttpOnly; SameSite=Strict; Max-Age=\d+$/);
    const cookie = set.split(';')[0];
    assert.equal((await s.call('GET', '/api/me', { headers: { cookie } })).json.account.username, 'Nova');
    const out = await s.call('POST', '/api/logout', { headers: { cookie }, body: {} });
    assert.match(out.headers.get('set-cookie'), /Max-Age=0/);
    assert.equal((await s.call('GET', '/api/me', { headers: { cookie } })).status, 401);
    await s.close();
  });

  test('Secure is added behind a trusted https proxy, but forwarded headers are ignored otherwise', async () => {
    const trusted = await startApi({ env: { TRUST_PROXY: '1' } });
    const a = await trusted.call('POST', '/api/register', { body: { username: 'Nova', password: PW }, headers: { 'x-forwarded-proto': 'https' } });
    assert.match(a.headers.get('set-cookie'), /; Secure$/);
    await trusted.close();
    const plain = await startApi();
    const b = await plain.call('POST', '/api/register', { body: { username: 'Nova', password: PW }, headers: { 'x-forwarded-proto': 'https' } });
    assert.doesNotMatch(b.headers.get('set-cookie'), /Secure/);
    await plain.close();
  });

  test('responses carry security headers and are never cached', async () => {
    const s = await startApi();
    for (const r of [await s.call('GET', '/api/status'), await s.call('GET', '/api/me'), await s.call('GET', '/api/nope')]) {
      assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.match(r.headers.get('content-security-policy'), /default-src 'none'/);
      assert.match(r.headers.get('content-type'), /application\/json/);
    }
    await s.close();
  });

  test('login errors are generic and identical for unknown users and wrong passwords', async () => {
    const s = await startApi();
    await s.call('POST', '/api/register', { body: { username: 'Nova', password: PW } });
    const a = await s.call('POST', '/api/login', { body: { username: 'Nova', password: 'wrong password!' } });
    const b = await s.call('POST', '/api/login', { body: { username: 'Ghost', password: 'wrong password!' } });
    assert.equal(a.status, 401);
    assert.equal(a.text, b.text);
    await s.close();
  });

  test('rate limiting answers 429 with Retry-After', async () => {
    const s = await startApi();
    let last;
    for (let i = 0; i < LIMITS.loginUser.max + 1; i++) last = await s.call('POST', '/api/login', { body: { username: 'Nova', password: 'wrong password!' } });
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get('retry-after')) > 0);
    await s.close();
  });

  test('bodies: size limit, content type, JSON shape', async () => {
    const s = await startApi();
    assert.equal((await s.call('POST', '/api/login', { raw: 'x'.repeat(10000) })).status, 413);
    assert.equal((await s.call('POST', '/api/login', { raw: '{"username":"a","password":"' + 'x'.repeat(10000) + '"}' })).status, 413);
    assert.equal((await s.call('POST', '/api/login', { raw: '{nope' })).status, 400);
    assert.equal((await s.call('POST', '/api/login', { raw: '[1,2]' })).status, 400);
    assert.equal((await s.call('POST', '/api/login', { raw: 'null' })).status, 400);
    const form = await fetch(`${s.base}/api/login`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
    assert.equal(form.status, 415);
    const proto = await s.call('POST', '/api/login', { raw: '{"__proto__":{"x":1},"username":"a","password":"b"}' });
    assert.equal(proto.status, 401);
    await s.close();
  });

  test('methods and unknown routes', async () => {
    const s = await startApi();
    const m = await s.call('GET', '/api/login');
    assert.equal(m.status, 405);
    assert.equal(m.headers.get('allow'), 'POST');
    assert.equal((await s.call('POST', '/api/stash', { body: {} })).status, 405); // the stash is read-only over HTTP
    assert.equal((await s.call('PUT', '/api/stash', { body: { items: [] } })).status, 405);
    assert.equal((await s.call('GET', '/api/nothing')).status, 404);
    assert.equal((await s.call('GET', '/')).text, 'static'); // non-API requests fall through
    await s.close();
  });

  test('authenticated routes refuse missing, garbage and other-scheme credentials', async () => {
    const s = await startApi();
    for (const h of [{}, { authorization: 'Bearer ' }, { authorization: 'Bearer nonsense' }, { authorization: 'Basic abc' }, { cookie: 'sf_session=nonsense' }]) {
      assert.equal((await s.call('GET', '/api/stash', { headers: h })).status, 401);
    }
    await s.close();
  });

  test('stash responses only ever contain the caller\'s own items', async () => {
    const s = await startApi();
    const a = (await s.call('POST', '/api/register', { body: { username: 'Alpha', password: PW } })).json;
    const b = (await s.call('POST', '/api/register', { body: { username: 'Bravo', password: PW } })).json;
    await stash.addItems(s.db, a.account.id, [item()]);
    assert.equal((await s.call('GET', '/api/stash', { headers: { authorization: `Bearer ${a.token}` } })).json.items.length, 1);
    assert.equal((await s.call('GET', '/api/stash', { headers: { authorization: `Bearer ${b.token}` } })).json.items.length, 0);
    await s.close();
  });

  test('cross-origin: refused unless the origin is allowed; allowed origins get CORS for bearer use, no credentials', async () => {
    const s = await startApi({ env: { STARFALL_CORS_ORIGINS: 'https://play.example' } });
    const evil = await s.call('POST', '/api/login', { body: { username: 'a', password: 'b' }, headers: { origin: 'https://evil.example' } });
    assert.equal(evil.status, 403);
    const same = await s.call('GET', '/api/status', { headers: { origin: s.base } });
    assert.equal(same.status, 200);
    assert.equal(same.headers.get('access-control-allow-origin'), null);
    const ok = await s.call('GET', '/api/status', { headers: { origin: 'https://play.example' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://play.example');
    assert.equal(ok.headers.get('access-control-allow-credentials'), null);
    const pre = await s.call('OPTIONS', '/api/login', { headers: { origin: 'https://play.example' } });
    assert.equal(pre.status, 204);
    assert.match(pre.headers.get('access-control-allow-headers'), /Authorization/);
    assert.equal((await s.call('OPTIONS', '/api/login', { headers: { origin: 'https://evil.example' } })).status, 403);
    await s.close();
  });

  test('client address: forwarded headers count only behind a trusted proxy', () => {
    const req = { headers: { 'x-forwarded-for': '9.9.9.9, 1.2.3.4' }, socket: { remoteAddress: '10.0.0.1' } };
    assert.equal(clientIp(req, false), '10.0.0.1');
    assert.equal(clientIp(req, true), '1.2.3.4');
  });

  test('an internal error is reported without details and without the request body', async () => {
    const s = await startApi();
    await s.db.exec('DROP TABLE accounts');
    const logged = [];
    const orig = console.error; console.error = (...a) => logged.push(a.join(' '));
    const r = await s.call('POST', '/api/login', { body: { username: 'Nova', password: 'secret-password-value' } });
    console.error = orig;
    assert.equal(r.status, 500);
    assert.deepEqual(r.json, { error: 'Server error', code: 'server_error' });
    assert.ok(!logged.join('\n').includes('secret-password-value'));
    await s.close();
  });
});

describe('no database configured (guest path)', () => {
  test('the API reports accounts as off and refuses everything else with 503', async () => {
    const s = await startApi({ withDb: false });
    assert.deepEqual((await s.call('GET', '/api/status')).json, { accounts: false });
    for (const [m, p] of [['POST', '/api/register'], ['POST', '/api/login'], ['POST', '/api/logout'], ['GET', '/api/me'], ['GET', '/api/stash']]) {
      const r = await s.call(m, p, { body: m === 'POST' ? {} : undefined });
      assert.equal(r.status, 503, `${m} ${p}`);
      assert.equal(r.json.code, 'accounts_unavailable');
    }
    await s.close();
  });

  test('the default config has no database, and opening storage touches nothing', async () => {
    const c = loadConfig({}, {});
    assert.equal(c.db.url, '');
    assert.equal(await openStorage(c.db), null);
  });
});
