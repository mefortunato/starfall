// libSQL driver on @libsql/client (MIT): Turso in production (libsql:// or https:// URL plus an auth token) and the
// same engine in local `file:` mode. It speaks the same SQLite dialect as the sqlite driver, so one set of
// migrations and queries serves both.

function rowObject(columns, row) {
  const o = {};
  for (let i = 0; i < columns.length; i++) o[columns[i]] = row[i];
  return o;
}

export async function openLibsql(url, token) {
  let createClient;
  try {
    ({ createClient } = await import('@libsql/client'));
  } catch {
    throw new Error('The libsql driver needs the @libsql/client package (npm install)');
  }
  const client = createClient({ url, ...(token ? { authToken: token } : {}), intMode: 'number' });
  const rowsOf = (r) => r.rows.map((row) => rowObject(r.columns, row));

  const wrap = (c) => ({
    async query(sql, args = []) { return rowsOf(await c.execute({ sql, args })); },
    async get(sql, args = []) { return rowsOf(await c.execute({ sql, args }))[0]; },
    async run(sql, args = []) { return { changes: Number((await c.execute({ sql, args })).rowsAffected) }; },
    async exec(sql) { await c.executeMultiple(sql); },
  });
  const top = wrap(client);
  if (url.startsWith('file:')) await client.execute('PRAGMA foreign_keys = ON');

  // Reads and writes are serialised in this process so top-level queries never interleave with an open transaction.
  let tail = Promise.resolve();
  const enqueue = (fn) => {
    const result = tail.then(fn);
    tail = result.catch(() => {});
    return result;
  };
  return {
    kind: 'libsql',
    query: (sql, args) => enqueue(() => top.query(sql, args)),
    get: (sql, args) => enqueue(() => top.get(sql, args)),
    run: (sql, args) => enqueue(() => top.run(sql, args)),
    exec: (sql) => enqueue(() => top.exec(sql)),
    transaction(fn) {
      return enqueue(async () => {
        const tx = await client.transaction('write');
        try {
          const out = await fn(wrap(tx));
          await tx.commit();
          return out;
        } catch (e) {
          try { await tx.rollback(); } catch { /* connection already gone */ }
          throw e;
        } finally {
          tx.close();
        }
      });
    },
    async close() { client.close(); },
  };
}
