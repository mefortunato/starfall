// Versioned migrations: server/storage/migrations/NNN-name.sql, applied in numeric order, each in its own
// transaction together with its schema_version row. Idempotent: applied versions are skipped, so running it on
// every start is safe. A file may hold several statements (a trigger body can contain semicolons).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

/** The migrations on disk as [{ version, name, sql }], sorted; throws on a duplicate or malformed file name. */
export function loadMigrations(dir = DIR) {
  const out = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const m = /^(\d{3})-([a-z0-9-]+)\.sql$/.exec(file);
    if (!m) throw new Error(`bad migration file name: ${file}`);
    const version = Number(m[1]);
    if (out.some((x) => x.version === version)) throw new Error(`duplicate migration version ${version}`);
    out.push({ version, name: m[2], sql: fs.readFileSync(path.join(dir, file), 'utf8') });
  }
  return out.sort((a, b) => a.version - b.version);
}

/** Apply every pending migration. Returns the versions applied by this call. */
export async function migrate(db, { dir, now = Date.now } = {}) {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)');
  const done = new Set((await db.query('SELECT version FROM schema_version')).map((r) => r.version));
  const migrations = loadMigrations(dir);
  const newest = migrations.at(-1)?.version ?? 0;
  for (const v of done) if (v > newest) throw new Error(`database is at schema version ${v}, newer than this server (${newest})`);
  const applied = [];
  for (const mig of migrations) {
    if (done.has(mig.version)) continue;
    await db.transaction(async (tx) => {
      if (await tx.get('SELECT 1 AS x FROM schema_version WHERE version = ?', [mig.version])) return;
      await tx.exec(mig.sql);
      await tx.run('INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)', [mig.version, mig.name, now()]);
    });
    applied.push(mig.version);
  }
  return applied;
}
