// Storage entry point: choose a driver from the config and bring the schema up to date.
// Returns null when no database is configured (guest play only); callers must handle that.
//
// The interface every driver implements (all async, parameters always bound with `?`, never concatenated):
//   query(sql, args) -> rows[]      get(sql, args) -> row | undefined      run(sql, args) -> { changes }
//   exec(sql)                       several statements, no parameters (migrations)
//   transaction(fn)                 fn(tx) with the same four methods; commits if fn resolves, rolls back if it throws
//   close(), kind

import { openSqlite } from './sqlite.js';
import { openLibsql } from './libsql.js';
import { migrate } from './migrate.js';

/** 'sqlite' or 'libsql' for a URL: remote schemes go to libsql, local paths and file: to node:sqlite. */
export function pickDriver({ url, driver }) {
  if (driver === 'sqlite' || driver === 'libsql') return driver;
  return /^(libsql|https?|wss?):/i.test(url) ? 'libsql' : 'sqlite';
}

export async function openStorage(dbConfig, opts = {}) {
  if (!dbConfig?.url) return null;
  const kind = pickDriver(dbConfig);
  const db = kind === 'libsql' ? await openLibsql(dbConfig.url, dbConfig.token) : await openSqlite(dbConfig.url);
  try {
    await migrate(db, opts);
  } catch (e) {
    await db.close().catch(() => {});
    throw e;
  }
  return db;
}

export { migrate, openSqlite, openLibsql };
