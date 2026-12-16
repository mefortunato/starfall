import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStorage, openSqlite, pickDriver } from '../server/storage/index.js';
import { migrate, loadMigrations } from '../server/storage/migrate.js';
import { loadConfig, describeDb } from '../server/config.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-db-'));
let hasLibsql = true;
try { await import('@libsql/client'); } catch { hasLibsql = false; }

// The same suite runs on every driver. libSQL runs in local file: mode, so it needs no network.
const drivers = [
  ['sqlite (memory)', async () => openStorage({ url: ':memory:' })],
  ['sqlite (file)', async () => openStorage({ url: path.join(tmp(), 'a.db') })],
  ['libsql (file: mode)', async () => openStorage({ url: `file:${path.join(tmp(), 'b.db')}`, driver: 'libsql' }), hasLibsql ? false : '@libsql/client is not installed'],
];

for (const [name, open, skip] of drivers) {
  describe(`storage driver contract: ${name}`, { skip }, () => {
    test('migrations create the schema and record versions', async () => {
      const db = await open();
      const versions = (await db.query('SELECT version FROM schema_version ORDER BY version')).map((r) => r.version);
      assert.deepEqual(versions, loadMigrations().map((m) => m.version));
      for (const t of ['accounts', 'sessions', 'stash_items', 'catalysts']) {
        assert.ok(await db.get("SELECT name FROM sqlite_master WHERE type='table' AND name = ?", [t]), t);
      }
      await db.close();
    });

    test('migrating again is a no-op', async () => {
      const db = await open();
      assert.deepEqual(await migrate(db), []);
      await db.close();
    });

    test('query, get and run bind parameters and return plain rows', async () => {
      const db = await open();
      await db.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, s TEXT)');
      assert.equal((await db.run('INSERT INTO t (s) VALUES (?), (?)', ['a', "b'; DROP TABLE t; --"])).changes, 2);
      const rows = await db.query('SELECT id, s FROM t ORDER BY id');
      assert.deepEqual(rows.map((r) => r.s), ['a', "b'; DROP TABLE t; --"]);
      assert.equal(typeof rows[0].id, 'number');
      assert.equal((await db.get('SELECT s FROM t WHERE id = ?', [1])).s, 'a');
      assert.equal(await db.get('SELECT s FROM t WHERE id = ?', [99]), undefined);
      await db.close();
    });

    test('a transaction commits when it resolves', async () => {
      const db = await open();
      await db.exec('CREATE TABLE t (n INTEGER)');
      const out = await db.transaction(async (tx) => { await tx.run('INSERT INTO t VALUES (1)'); await tx.run('INSERT INTO t VALUES (2)'); return 'ok'; });
      assert.equal(out, 'ok');
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM t')).n, 2);
      await db.close();
    });

    test('a transaction rolls back everything when it throws', async () => {
      const db = await open();
      await db.exec('CREATE TABLE t (n INTEGER)');
      await assert.rejects(db.transaction(async (tx) => { await tx.run('INSERT INTO t VALUES (1)'); throw new Error('boom'); }), /boom/);
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM t')).n, 0);
      await db.close();
    });

    test('a failing statement rolls the transaction back, and the database stays usable', async () => {
      const db = await open();
      await db.exec('CREATE TABLE t (n INTEGER PRIMARY KEY)');
      await assert.rejects(db.transaction(async (tx) => { await tx.run('INSERT INTO t VALUES (1)'); await tx.run('INSERT INTO t VALUES (1)'); }), /UNIQUE|constraint/i);
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM t')).n, 0);
      await db.run('INSERT INTO t VALUES (5)');
      assert.equal((await db.get('SELECT COUNT(*) AS n FROM t')).n, 1);
      await db.close();
    });

    test('concurrent transactions do not interleave', async () => {
      const db = await open();
      await db.exec('CREATE TABLE t (n INTEGER)');
      await db.run('INSERT INTO t VALUES (0)');
      const bump = () => db.transaction(async (tx) => {
        const { n } = await tx.get('SELECT n FROM t');
        await new Promise((r) => setTimeout(r, 2));
        await tx.run('UPDATE t SET n = ?', [n + 1]);
      });
      await Promise.all([bump(), bump(), bump(), db.run('INSERT INTO t VALUES (9)')]);
      assert.equal((await db.get('SELECT n FROM t WHERE n < 9')).n, 3);
      await db.close();
    });

    test('a failed migration leaves no partial schema and no version row', async () => {
      const db = await open();
      const dir = tmp();
      fs.writeFileSync(path.join(dir, '101-ok.sql'), 'CREATE TABLE ok1 (x INTEGER);');
      fs.writeFileSync(path.join(dir, '102-bad.sql'), 'CREATE TABLE half (x INTEGER);\nCREATE TABLE half (y INTEGER);');
      await assert.rejects(migrate(db, { dir }));
      assert.equal(await db.get("SELECT name FROM sqlite_master WHERE name = 'half'"), undefined);
      assert.ok(await db.get("SELECT name FROM sqlite_master WHERE name = 'ok1'"));
      const versions = (await db.query('SELECT version FROM schema_version')).map((r) => r.version);
      assert.ok(versions.includes(101) && !versions.includes(102));
      await db.close();
    });
  });
}

describe('migrations and config', () => {
  test('migration files are numbered without gaps or duplicates', () => {
    const v = loadMigrations().map((m) => m.version);
    assert.deepEqual(v, v.map((_, i) => i + 1));
  });

  test('a database newer than the server is refused', async () => {
    const db = await openStorage({ url: ':memory:' });
    await db.run('INSERT INTO schema_version VALUES (999, ?, 0)', ['future']);
    await assert.rejects(migrate(db), /newer than this server/);
    await db.close();
  });

  test('a sqlite file persists across opens and migrates once', async () => {
    const file = path.join(tmp(), 'persist.db');
    let db = await openStorage({ url: file });
    await db.run("INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES ('a', 'A', 'a', 'x', 1)");
    await db.close();
    db = await openStorage({ url: `file:${file}` });
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM accounts')).n, 1);
    assert.equal((await db.get('SELECT COUNT(*) AS n FROM schema_version')).n, loadMigrations().length);
    await db.close();
  });

  test('no database configured: openStorage returns null', async () => {
    assert.equal(await openStorage({ url: '' }), null);
    assert.equal(await openStorage(loadConfig({}, {}).db), null);
  });

  test('the driver is chosen from the URL', () => {
    assert.equal(pickDriver({ url: './x.db' }), 'sqlite');
    assert.equal(pickDriver({ url: 'file:./x.db' }), 'sqlite');
    assert.equal(pickDriver({ url: ':memory:' }), 'sqlite');
    assert.equal(pickDriver({ url: 'libsql://db-org.turso.io' }), 'libsql');
    assert.equal(pickDriver({ url: 'https://db-org.turso.io' }), 'libsql');
    assert.equal(pickDriver({ url: 'file:./x.db', driver: 'libsql' }), 'libsql');
  });

  test('connection settings come only from the environment, and logging hides the token and query', () => {
    const c = loadConfig({ STARFALL_DB_URL: 'libsql://db-org.turso.io?authToken=SECRET', STARFALL_DB_TOKEN: 'SECRET2' }, {});
    assert.equal(c.db.token, 'SECRET2');
    const shown = describeDb(c.db);
    assert.ok(!shown.includes('SECRET'), shown);
    assert.equal(shown, 'libsql://db-org.turso.io');
    assert.equal(describeDb({ url: '' }), 'none (guest play only)');
    assert.equal(describeDb({ url: './data/x.db?x=SECRET' }), 'file ./data/x.db');
  });

  test('migration 005 converts old armor.<family> stash items to .chest', async () => {
    const db = await openSqlite(':memory:');
    const migs = loadMigrations();
    // Apply migrations 1..4 first, insert old-format items, then apply migration 5.
    await db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)');
    for (const m of migs.filter((x) => x.version < 5)) {
      await db.exec(m.sql);
      await db.run('INSERT INTO schema_version VALUES (?, ?, 0)', [m.version, m.name]);
    }
    await db.run("INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES ('a', 'A', 'a', 'x', 1)");
    await db.run("INSERT INTO stash_items VALUES ('u1', 'a', '{\"base\":\"armor.weave\",\"tier\":2,\"traits\":[]}', 1)");
    await db.run("INSERT INTO stash_items VALUES ('u2', 'a', '{\"base\":\"implant.reflex\",\"tier\":1,\"traits\":[]}', 2)");
    await db.run("INSERT INTO stash_items VALUES ('u3', 'a', '{\"base\":\"armor.aegis.legs\",\"tier\":3,\"traits\":[]}', 3)");
    await migrate(db);
    const rows = await db.query('SELECT uid, item FROM stash_items ORDER BY uid');
    assert.deepEqual(rows.map((r) => [r.uid, JSON.parse(r.item).base]), [
      ['u1', 'armor.weave.chest'],
      ['u2', 'implant.reflex'],
      ['u3', 'armor.aegis.legs'],
    ]);
    await db.close();
  });
});
