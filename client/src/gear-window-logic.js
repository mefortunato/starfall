// Pure logic for the paper-doll gear window (Track G.3): race silhouette lookup,
// weapon-to-mod mapping, and equipped set/rating summary without DOM or three.js.

import { WEAPONS } from '../../shared/game/data.js';
import { getBase, loadoutRating, SLOTS, MODULE_SLOTS, ARMOR_FAMILIES } from '../../shared/game/items.js';
import { RACE_SILHOUETTES } from './gear-window-data.js';

export const EQ_SLOTS = Object.keys(SLOTS);

/** Return the silhouette entry for `raceId` (defaults to terran). */
export function raceSilhouette(raceId) {
  return RACE_SILHOUETTES[raceId] || RACE_SILHOUETTES.terran;
}

/**
 * Map equipped weapons (`arsenal.items`) and equipped mods (`inv.eq.mod`) into a view-model:
 *   - `weapons`: `[{ id, name, active, mods: [{ slotIndex, item }] }]`
 *   - `modSlots`: `[{ i, item, fitsId, fitsName }]`
 */
export function weaponModModel(weaponIds = [], activeWeapon = null, modItems = []) {
  const modSlots = (modItems || []).map((item, i) => {
    const fitsId = item ? (getBase(item.base)?.fits || null) : null;
    const fitsName = fitsId ? (WEAPONS[fitsId]?.name || fitsId) : null;
    return { i, item: item || null, fitsId, fitsName };
  });

  const weapons = (weaponIds || []).map((id) => ({
    id,
    name: WEAPONS[id]?.name || id,
    active: id === activeWeapon,
    mods: modSlots.filter((m) => m.item && (!m.fitsId || m.fitsId === id)),
  }));

  return { weapons, modSlots };
}

/**
 * Summarize equipped gear: `{ rating, equippedCount, totalCount, sets: [{ family, name, count }] }`.
 */
export function gearSummary(inv) {
  const eqItems = EQ_SLOTS.flatMap((s) => inv?.eq?.[s] || []).filter(Boolean);
  const packItems = (inv?.pack || []).filter(Boolean);
  const modItems = MODULE_SLOTS.map((s) => inv?.mods?.[s]).filter(Boolean);

  const familyCounts = new Map();
  for (const it of eqItems) {
    const base = getBase(it.base);
    if (base?.kind === 'armor' && base.family) {
      familyCounts.set(base.family, (familyCounts.get(base.family) || 0) + 1);
    }
  }
  const sets = [...familyCounts.entries()]
    .map(([family, count]) => ({
      family,
      name: ARMOR_FAMILIES[family]?.name || family,
      count,
    }))
    .sort((a, b) => b.count - a.count);

  return {
    rating: loadoutRating(eqItems),
    equippedCount: eqItems.length,
    totalCount: eqItems.length + packItems.length + modItems.length,
    sets,
  };
}
