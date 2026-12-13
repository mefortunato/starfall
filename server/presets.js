// Loadout presets (P5.5): the last PRESETS.max sets of stash items an account brought into a match, newest first. Written by
// the lobby when a signed-in join carries brought gear; read by GET /api/stash. Guests and database-less servers have none.
// Bots do not use the stash, so nothing here concerns the AI.

import { PRESETS } from './account-data.js';

/** Saves `uids` as the account's newest preset (an identical set only moves to the front); older ones beyond the cap are dropped. */
export async function savePreset(db, owner, uids, { now = Date.now } = {}) {
  if (!Array.isArray(uids) || !uids.length || uids.some((u) => typeof u !== 'string')) return;
  const set = [...new Set(uids)];
  const key = [...set].sort().join(',');
  await db.transaction(async (tx) => {
    const top = await tx.get('SELECT MAX(seq) AS s FROM loadout_presets WHERE owner = ?', [owner]);
    const seq = (top?.s ?? 0) + 1;
    const t = now();
    const r = await tx.run('UPDATE loadout_presets SET used_at = ?, seq = ?, uids = ? WHERE owner = ? AND key = ?', [t, seq, JSON.stringify(set), owner, key]);
    if (!r.changes) await tx.run('INSERT INTO loadout_presets (owner, key, uids, used_at, seq) VALUES (?, ?, ?, ?, ?)', [owner, key, JSON.stringify(set), t, seq]);
    const rows = await tx.query('SELECT key FROM loadout_presets WHERE owner = ? ORDER BY seq DESC', [owner]);
    for (const row of rows.slice(PRESETS.max)) await tx.run('DELETE FROM loadout_presets WHERE owner = ? AND key = ?', [owner, row.key]);
  });
}

/** The account's presets, newest first: [{ uids, at }]. */
export async function listPresets(db, owner) {
  const out = [];
  for (const row of await db.query('SELECT uids, used_at FROM loadout_presets WHERE owner = ? ORDER BY seq DESC LIMIT ?', [owner, PRESETS.max])) {
    try {
      const uids = JSON.parse(row.uids);
      if (Array.isArray(uids) && uids.every((u) => typeof u === 'string')) out.push({ uids, at: row.used_at });
    } catch { /* a corrupt row is skipped */ }
  }
  return out;
}
