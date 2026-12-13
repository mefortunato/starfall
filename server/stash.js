// The stash: items and catalysts stored per account (DESIGN §2, §11). All of it is written by the server only;
// clients can read their stash over HTTP but never send item data to be stored. P5.3 (outcomes) and P6 (workshop)
// call these functions inside their own transactions.

import crypto from 'node:crypto';
import { itemError } from '../shared/game/items.js';
import { STASH_CAP, CATALYST_CAP, CATALYST_FAMILIES } from './account-data.js';

export class StashError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const newUid = () => `itm_${crypto.randomBytes(12).toString('hex')}`;
const clean = (item) => ({ base: item.base, tier: item.tier, traits: item.traits.map((t) => ({ id: t.id, roll: t.roll })) });

/** Items in an account's stash, oldest first: [{ uid, base, tier, traits }]. Unreadable rows are skipped. */
export async function listItems(db, owner) {
  const out = [];
  for (const row of await db.query('SELECT uid, item FROM stash_items WHERE owner = ? ORDER BY created_at, rowid', [owner])) {
    try {
      const item = JSON.parse(row.item);
      if (!itemError(item)) out.push({ uid: row.uid, ...clean(item) });
    } catch { /* a corrupt row must not take the whole stash down */ }
  }
  return out;
}

/** Catalyst counts for every family (0 when none). */
export async function listCatalysts(db, owner) {
  const out = Object.fromEntries(CATALYST_FAMILIES.map((f) => [f, 0]));
  for (const row of await db.query('SELECT family, count FROM catalysts WHERE owner = ?', [owner])) {
    if (row.family in out) out[row.family] = row.count;
  }
  return out;
}

/** The whole stash view returned by GET /api/stash. */
export async function readStash(db, owner, { locked = () => false } = {}) {
  // `locked: true` marks an item brought into a running match (the lock the workshop checks): it cannot be worked on until that match is saved.
  const items = (await listItems(db, owner)).map((it) => (locked(it.uid) ? { ...it, locked: true } : it));
  return { cap: STASH_CAP, catalystCap: CATALYST_CAP, items, catalysts: await listCatalysts(db, owner) };
}

/**
 * The write halves of addItems / removeItems for code that already holds a transaction (the outcome writer, P5.3): a
 * transaction on the local SQLite driver holds the queue, so opening a second one from inside would never return.
 * addItemsIn inserts as many items as fit under the cap when `partial` (returns { stored, dropped }), else throws StashError('stash_full').
 */
export async function addItemsIn(tx, owner, items, { now = Date.now, partial = false } = {}) {
  for (const item of items) {
    const e = itemError(item);
    if (e) throw new StashError('bad_item', `invalid item: ${e}`);
  }
  const { n } = await tx.get('SELECT COUNT(*) AS n FROM stash_items WHERE owner = ?', [owner]);
  if (!partial && n + items.length > STASH_CAP) throw new StashError('stash_full', `The stash holds at most ${STASH_CAP} items`);
  const room = Math.max(0, STASH_CAP - n);
  const stored = [];
  for (const item of items.slice(0, partial ? room : items.length)) {
    const uid = newUid();
    const doc = clean(item);
    await tx.run('INSERT INTO stash_items (uid, owner, item, created_at) VALUES (?, ?, ?, ?)', [uid, owner, JSON.stringify(doc), now()]);
    stored.push({ uid, ...doc });
  }
  return { stored, dropped: items.length - stored.length };
}

/** Delete the owner's items with these uids inside a transaction; uids the owner does not hold are skipped. Returns how many were deleted. */
export async function removeItemsIn(tx, owner, uids) {
  let n = 0;
  for (const uid of uids) n += (await tx.run('DELETE FROM stash_items WHERE uid = ? AND owner = ?', [uid, owner])).changes;
  return n;
}

/**
 * Add items to a stash, all or nothing. Each is validated against the catalog; a uid is assigned here.
 * Throws StashError('stash_full' | 'bad_item'). Returns the stored items with their uids.
 */
export async function addItems(db, owner, items, now = Date.now) {
  if (!Array.isArray(items)) throw new StashError('bad_item', 'items must be an array');
  for (const item of items) {
    const e = itemError(item);
    if (e) throw new StashError('bad_item', `invalid item: ${e}`);
  }
  return db.transaction(async (tx) => (await addItemsIn(tx, owner, items, { now })).stored);
}

/** Remove items by uid, only if the owner holds all of them; otherwise nothing changes. Returns the removed count. */
export async function removeItems(db, owner, uids) {
  if (!Array.isArray(uids) || new Set(uids).size !== uids.length) throw new StashError('bad_item', 'uids must be a list without repeats');
  return db.transaction(async (tx) => {
    for (const uid of uids) {
      if (typeof uid !== 'string' || !(await tx.get('SELECT 1 AS x FROM stash_items WHERE uid = ? AND owner = ?', [uid, owner]))) {
        throw new StashError('not_found', 'Item not in this stash');
      }
    }
    for (const uid of uids) await tx.run('DELETE FROM stash_items WHERE uid = ? AND owner = ?', [uid, owner]);
    return uids.length;
  });
}

/** Add catalysts, clamped at the cap. Returns how many were actually added. */
export async function addCatalysts(db, owner, family, n) {
  if (!CATALYST_FAMILIES.includes(family) || !Number.isInteger(n) || n < 1) throw new StashError('bad_catalyst', 'bad catalyst');
  return db.transaction(async (tx) => {
    const row = await tx.get('SELECT count FROM catalysts WHERE owner = ? AND family = ?', [owner, family]);
    const have = row?.count ?? 0;
    const next = Math.min(CATALYST_CAP, have + n);
    if (row) await tx.run('UPDATE catalysts SET count = ? WHERE owner = ? AND family = ?', [next, owner, family]);
    else await tx.run('INSERT INTO catalysts (owner, family, count) VALUES (?, ?, ?)', [owner, family, next]);
    return next - have;
  });
}

/** Spend catalysts; throws StashError('short') and changes nothing if the owner has fewer than n. */
export async function spendCatalysts(db, owner, family, n) {
  if (!CATALYST_FAMILIES.includes(family) || !Number.isInteger(n) || n < 1) throw new StashError('bad_catalyst', 'bad catalyst');
  const r = await db.run('UPDATE catalysts SET count = count - ? WHERE owner = ? AND family = ? AND count >= ?', [n, owner, family, n]);
  if (!r.changes) throw new StashError('short', 'Not enough catalysts');
}

// ---- Transaction halves for the workshop (P6.2, server/workshop.js): the caller already holds a transaction ----

/** One of the owner's items by uid, as { uid, base, tier, traits }, or null (missing, someone else's, or unreadable). */
export async function getItemIn(tx, owner, uid) {
  const row = await tx.get('SELECT uid, item FROM stash_items WHERE uid = ? AND owner = ?', [uid, owner]);
  if (!row) return null;
  try {
    const item = JSON.parse(row.item);
    return itemError(item) ? null : { uid: row.uid, ...clean(item) };
  } catch { return null; }
}

/** Overwrite an owned item in place (same uid). Throws StashError('bad_item' | 'not_found'). */
export async function replaceItemIn(tx, owner, uid, item) {
  const e = itemError(item);
  if (e) throw new StashError('bad_item', `invalid item: ${e}`);
  const r = await tx.run('UPDATE stash_items SET item = ? WHERE uid = ? AND owner = ?', [JSON.stringify(clean(item)), uid, owner]);
  if (!r.changes) throw new StashError('not_found', 'Item not in this stash');
}

/** Catalyst counts inside a transaction (every family, 0 when none). */
export async function listCatalystsIn(tx, owner) {
  const out = Object.fromEntries(CATALYST_FAMILIES.map((f) => [f, 0]));
  for (const row of await tx.query('SELECT family, count FROM catalysts WHERE owner = ?', [owner])) if (row.family in out) out[row.family] = row.count;
  return out;
}

/** Spend inside a transaction; throws StashError('short') (the caller's transaction then rolls back). */
export async function spendCatalystsIn(tx, owner, family, n) {
  if (!CATALYST_FAMILIES.includes(family) || !Number.isInteger(n) || n < 1) throw new StashError('bad_catalyst', 'bad catalyst');
  const r = await tx.run('UPDATE catalysts SET count = count - ? WHERE owner = ? AND family = ? AND count >= ?', [n, owner, family, n]);
  if (!r.changes) throw new StashError('short', 'Not enough catalysts');
}

/** Add inside a transaction, clamped at the cap; returns how many were added. */
export async function addCatalystsIn(tx, owner, family, n) {
  if (!CATALYST_FAMILIES.includes(family) || !Number.isInteger(n) || n < 1) throw new StashError('bad_catalyst', 'bad catalyst');
  const row = await tx.get('SELECT count FROM catalysts WHERE owner = ? AND family = ?', [owner, family]);
  const have = row?.count ?? 0;
  const next = Math.min(CATALYST_CAP, have + n);
  if (row) await tx.run('UPDATE catalysts SET count = ? WHERE owner = ? AND family = ?', [next, owner, family]);
  else await tx.run('INSERT INTO catalysts (owner, family, count) VALUES (?, ?, ?)', [owner, family, next]);
  return next - have;
}
