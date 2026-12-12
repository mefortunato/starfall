// Bots and the AI commander at the Team Locker (DESIGN §17.12, N.5d). Pure helpers over the match's
// locker and inventory APIs; the numbers are in locker-data.js (BOT_LOCKER).
//
//  * A bot at its stronghold services (a trip home, or just standing in the range after a spawn) sends
//    found pack items it would never equip (unusable, or not among its best of a kind) to the locker, and
//    takes the free or reserved item that adds the most gear rating for it (bot-gear.js itemGain).
//    A trip home also starts when the pack holds such a spare, or the locker holds something for it,
//    so camp parties' loot ends up in the locker once the party disbands.
//  * The AI commander reserves unreserved locker items by role (heal gear for a healer profession on its
//    team, bulwark gear for a tank...), for the first profession of that role its team has.

import { itemGain, worstPackItem } from './bot-gear.js';
import { getBase } from './items.js';
import { PROFESSIONS } from './professions-data.js';
import { BOT_LOCKER as BL } from './locker-data.js';

/** The pack item a bot would send to the locker (found, never equipped by it), or null. */
export function spareItem(bot) {
  const inv = bot.m.inventory;
  if (typeof inv?.invOf !== 'function') return null;
  const mine = inv.invOf(bot.p);
  const w = worstPackItem(mine, bot.weapons());
  const it = w && mine.pack.find((x) => x?.uid === w.uid);
  return it?.found ? it : null;
}

/** The locker entry that adds the most for the bot and that it may take now (null if none or its pack is full). */
export function wantedEntry(bot) {
  const m = bot.m, lk = m.locker, inv = m.inventory;
  if (!lk || typeof inv?.invOf !== 'function') return null;
  const mine = inv.invOf(bot.p);
  if (!mine.pack.includes(null)) return null;
  const weapons = bot.weapons();
  let best = null, bs = 0;
  for (const e of lk.list(bot.p.team)) {
    if (!lk.mayTake(bot.p, e)) continue;
    const gain = itemGain(e.item, mine, weapons) + (e.res ? 0.5 : 0);
    if (gain >= BL.minGain && gain > bs) { bs = gain; best = e; }
  }
  return best;
}

/** Does the bot have locker business (a spare to leave, or an item to take)? */
export function lockerWork(bot) {
  const lk = bot.m.locker;
  if (!lk) return false;
  const rows = lk.list(bot.p.team);
  const room = rows.length < lk.cap || rows.some((e) => !e.res); // a put would be refused when full of reserved items
  return (room && !!spareItem(bot)) || !!wantedEntry(bot);
}

/**
 * Does the bot's locker business now (in the services range): puts spares, takes the best wanted item,
 * then re-sorts its gear. Self-throttled (BOT_LOCKER.botThink) unless force. Returns true if it did something.
 */
export function lockerVisit(bot, force = false) {
  const m = bot.m, lk = m.locker;
  if (!lk || !bot.p.alive || !lk.canUse(bot.p)) return false;
  if (!force && m.time - (bot.lockerAt ?? -1e9) < BL.botThink) return false;
  bot.lockerAt = m.time;
  let did = 0;
  for (let i = 0; i < BL.perThink; i++) {
    const spare = spareItem(bot);
    if (!spare || lk.put(bot.p, spare.uid) !== null) break;
    did++;
  }
  for (let i = 0; i < BL.perThink; i++) {
    const e = wantedEntry(bot);
    if (!e || lk.take(bot.p, e.id) !== null) break;
    did++;
    bot.sortGear();
  }
  if (did) bot.sortGear();
  return did > 0;
}

// ================================================================ the AI commander

/** The role of the first role in BOT_LOCKER.roleOrder whose families match one of the item's families, or null. */
export function itemRole(item) {
  const fams = getBase(item?.base)?.families ?? [];
  for (const role of BL.roleOrder) if (fams.some((f) => BL.roleFamilies[role]?.includes(f))) return role;
  return null;
}

/** A profession id of `role` among the team's soldiers (the most common one), or null. */
function profOfRole(m, team, role) {
  const counts = m.professions?.counts(team) ?? {};
  let best = null, n = 0;
  for (const [id, c] of Object.entries(counts)) if (PROFESSIONS[id]?.role === role && c > n) { best = id; n = c; }
  return best;
}

/** AI commander: reserve every unreserved locker item for the profession whose role fits it. Returns reservations made. */
export function commanderReserve(m, team) {
  const lk = m.locker;
  if (!lk) return 0;
  let n = 0;
  for (const e of lk.list(team)) {
    if (e.res) {
      if (e.rat !== null && m.time - e.rat > BL.reserveTtl) lk.reserve(team, e.id, null);
      continue;
    }
    if (e.released) continue;
    const role = itemRole(e.item);
    const prof = role && profOfRole(m, team, role);
    if (prof && lk.reserve(team, e.id, { prof }) === null) n++;
  }
  return n;
}
