// An account's cosmetics (DESIGN §11.4): its lifetime feat totals and what it wears. Rules in shared/game/cosmetics.js.
import { cleanCosmetics, cosmeticById, isUnlocked, unlockedIds } from '../shared/game/cosmetics.js';
import { COSMETIC_SLOTS } from '../shared/game/cosmetics-data.js';
import { FEATS } from '../shared/game/feats-data.js';

const FEAT_IDS = new Set(FEATS.map((f) => f.id));

export async function featTotals(db, account) {
  const rows = await db.query('SELECT feat, count FROM feat_totals WHERE account = ?', [account]);
  return Object.fromEntries(rows.map((r) => [r.feat, Number(r.count)]));
}

/** Count the feats of one finished match (inside the settle transaction). Returns the ids of the cosmetics this unlocked. */
export async function addFeatsIn(tx, account, done) {
  const ids = done.filter((id) => FEAT_IDS.has(id));
  if (!ids.length) return [];
  const before = new Set(unlockedIds(await featTotals(tx, account)));
  for (const id of ids) {
    await tx.run('INSERT INTO feat_totals (account, feat, count) VALUES (?, ?, 1) ON CONFLICT (account, feat) DO UPDATE SET count = count + 1', [account, id]);
  }
  return unlockedIds(await featTotals(tx, account)).filter((id) => !before.has(id));
}

/** Only what the totals have unlocked (a threshold raised later takes the cosmetic off again). */
const earned = (choice, totals) => cleanCosmetics(Object.fromEntries(Object.entries(choice ?? {}).filter(([, id]) => cosmeticById(id) && isUnlocked(cosmeticById(id), totals))));

async function stored(db, account) {
  const row = await db.get('SELECT choice FROM cosmetics_equipped WHERE account = ?', [account]);
  try { return cleanCosmetics(JSON.parse(row?.choice ?? 'null')); } catch { return null; }
}

/** { totals, equipped } for GET /api/cosmetics. */
export async function readCosmetics(db, account) {
  const totals = await featTotals(db, account);
  return { totals, equipped: earned(await stored(db, account), totals) ?? {} };
}

/** What the account wears into a match: validated against its totals, or null. */
export async function equippedCosmetics(db, account) {
  return earned(await stored(db, account), await featTotals(db, account));
}

/** Wear `choice` ({ slot: id | null }, only the slots named change). Returns { equipped } or { error } for a locked or unknown one. */
export async function equipCosmetics(db, account, choice) {
  return db.transaction(async (tx) => {
    const totals = await featTotals(tx, account);
    const next = { ...(await stored(tx, account)) };
    for (const slot of COSMETIC_SLOTS) {
      if (!(slot in (choice ?? {}))) continue;
      const id = choice[slot];
      if (id === null) { delete next[slot]; continue; }
      const c = cosmeticById(id);
      if (!c || c.slot !== slot) return { error: 'unknown' };
      if (!isUnlocked(c, totals)) return { error: 'locked' };
      next[slot] = id;
    }
    await tx.run('INSERT INTO cosmetics_equipped (account, choice) VALUES (?, ?) ON CONFLICT (account) DO UPDATE SET choice = excluded.choice', [account, JSON.stringify(next)]);
    return { equipped: next };
  });
}
