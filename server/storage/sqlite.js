// Local SQLite driver on node:sqlite (Node 22.13+). Development, tests and small single-host installs.
//
// node:sqlite is synchronous and has one connection, so a statement issued while a transaction is open would
// join it. Every top-level call therefore waits its turn on a queue, and a transaction holds the queue until it
// commits or rolls back. Code inside `transaction(fn)` talks to the `tx` object, which skips the queue.

import fs from 'node:fs';
import path from 'node:path';

function plain(row) { return row ? { ...row } : undefined; }

export async function openSqlite(url) {
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import('node:sqlite'));
  } catch {
    throw new Error('The sqlite driver needs node:sqlite (Node 22.13 or newer); use a libsql:// URL on older Node');
  }
  const file = url === ':memory:' ? ':memory:' : url.startsWith('file:') ? decodeURIComponent(new URL(url).pathname) : url;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

  const ops = {
    async query(sql, args = []) { return db.prepare(sql).all(...args).map(plain); },
    async get(sql, args = []) { return plain(db.prepare(sql).get(...args)); },
    async run(sql, args = []) { const r = db.prepare(sql).run(...args); return { changes: Number(r.changes) }; },
    async exec(sql) { db.exec(sql); },
  };

  let tail = Promise.resolve();
  const queued = (fn) => {
    const result = tail.then(fn);
    tail = result.catch(() => {});
    return result;
  };

  return {
    kind: 'sqlite',
    query: (sql, args) => queued(() => ops.query(sql, args)),
    get: (sql, args) => queued(() => ops.get(sql, args)),
    run: (sql, args) => queued(() => ops.run(sql, args)),
    exec: (sql) => queued(() => ops.exec(sql)),
    /** Run fn(tx) atomically: commit if it resolves, roll back if it throws. */
    transaction: (fn) => queued(async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = await fn(ops);
        db.exec('COMMIT');
        return out;
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch { /* already rolled back */ }
        throw e;
      }
    }),
    close: () => queued(async () => { db.close(); }),
  };
}
