// Bots at the Vault (P4.3, DESIGN section 6). A bot that passes within BOT_VAULT.detour of its team's finished Vault, out of a fight,
// not hurt lately and with no enemy it sees near, walks up to it and uses the real channel (match.vault.bank / withdraw, the path a
// person's `bank` / `withdraw` message takes, so the same rules break it). Never while the Vault is under attack (it took damage
// lately, or an enemy the bot sees is near it): an open channel is called off then. Numbers in vault-data.js (BOT_VAULT).
//
//  * Bank: its most valuable found item (gear rating, then uid) it can spare: a pack item it would not equip, of at least minRating;
//    from secureAfter (or in the late game) also its best equipped found items of at least equippedMin, since the match may end soon.
//    At most its share of the slots (ceil(capacity / the team's soldiers)) at a time, so one bot does not fill the team's Vault.
//  * Withdraw: before secureAfter, one of its own banked items that adds at least withdrawMinGain to its gear, into a free pack slot
//    (then it equips it). A fresh spawn has lost its found gear, so this is how banked loot comes back into the fight.
//
// bot.vault = { op: 'bank' | 'withdraw', ref (uid | entry id), x, z, since, started } while a job is on (cleared on spawn by
// bot.reset). Counters per match in vaultBotStats(m) (tools/sim.mjs).

import { STRUCTURES } from './data.js';
import { gearRating } from './items.js';
import { itemGain } from './bot-gear.js';
import { BOT_VAULT as B } from './vault-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const statsOf = new WeakMap();

/** Bot vault counters of a match: { jobs, banks, withdraws, refused, gaveUp, calledOff }. */
export function vaultBotStats(m) {
  let s = statsOf.get(m);
  if (!s) statsOf.set(m, (s = { jobs: 0, banks: 0, withdraws: 0, refused: 0, gaveUp: 0, calledOff: 0 }));
  return s;
}

/** Is the team's Vault under attack (damaged lately, or an enemy the bot sees close to it)? */
export function vaultUnderAttack(bot, s) {
  return bot.m.time - (s.lastHit ?? -1e9) < B.attacked || bot.enemiesNear(s.x, s.z, B.enemySafe).length > 0;
}

/** Is the match in the phase where bots secure their equipped finds (and stop withdrawing)? */
export const securing = (m) => !!m.lateGame || m.time >= B.secureAfter;

/** How many slots one bot may hold at a time: ceil(capacity / the team's soldiers). */
function share(m, team) {
  let n = 0;
  for (const q of m.players.values()) if (q.team === team && q.role === 'soldier') n++;
  return Math.max(1, Math.ceil(m.vault.cap(team) / Math.max(1, n)));
}

/** The item the bot would bank now (an inventory item), or null. */
export function bankPick(bot) {
  const m = bot.m, p = bot.p, inv = m.inventory, vt = m.vault;
  if (typeof inv?.invOf !== 'function' || vt.free(p.team) < 1) return null;
  if (vt.list(p.team).filter((e) => e.by === p.id).length >= share(m, p.team)) return null;
  const bag = inv.invOf(p), weapons = bot.weapons();
  const cands = [];
  for (const it of bag.pack) {
    if (!it?.found || gearRating(it) < B.minRating) continue;
    // A spare: it would not equip it (it adds nothing over what it wears and carries).
    const rest = { eq: bag.eq, pack: bag.pack.map((x) => (x === it ? null : x)) };
    if (itemGain(it, rest, weapons) > 0) continue;
    cands.push(it);
  }
  if (securing(m)) {
    for (const arr of Object.values(bag.eq)) for (const it of arr) if (it?.found && gearRating(it) >= B.equippedMin) cands.push(it);
  }
  cands.sort((a, b) => gearRating(b) - gearRating(a) || (a.uid < b.uid ? -1 : 1));
  return cands[0] ?? null;
}

/** The bot's own banked entry it would withdraw now, or null. */
export function withdrawPick(bot) {
  const m = bot.m, p = bot.p, inv = m.inventory;
  if (securing(m) || typeof inv?.invOf !== 'function') return null;
  const bag = inv.invOf(p);
  if (!bag.pack.includes(null)) return null;
  const weapons = bot.weapons();
  let best = null, bg = 0;
  for (const e of m.vault.list(p.team)) {
    if (e.by !== p.id) continue;
    const g = itemGain(e.item, bag, weapons);
    if (g >= B.withdrawMinGain && (g > bg || (g === bg && best && e.id < best.id))) { best = e; bg = g; }
  }
  return best;
}

function endJob(bot, key) {
  if (key) vaultBotStats(bot.m)[key]++;
  bot.vault = null;
  bot.vaultAt = bot.m.time;
}

/** Busy with something that must not be interrupted by a walk to the Vault? (A trip home that reached the services may.) */
function busy(bot) {
  return !!((bot.trip && bot.trip.phase !== 'heal') || bot.errand || bot.build || bot.loot || bot.guard || bot.hunt?.party || bot.camp || bot.cmd || bot.gather?.phase === 'back');
}

/** Each think: start, advance or end the bot's vault job. */
export function thinkVault(bot) {
  const m = bot.m, p = bot.p, vt = m.vault, now = m.time;
  if (!vt?.on || !p.alive || p.role !== 'soldier') { bot.vault = null; return; }
  const s = vt.structure(p.team);
  const job = bot.vault;
  const calm = !bot.threats && now - (bot.hurtBy?.at ?? -1e9) >= B.hurtQuiet;
  const quiet = calm && !bot.inFight();
  if (job) {
    const ch = vt.channeling(p);
    if (job.started && !ch) { // the channel ended: done, or broken by the system
      const done = job.op === 'bank'
        ? vt.list(p.team).some((e) => e.item.uid === job.ref)
        : !vt.list(p.team).some((e) => e.id === job.ref);
      if (done) { vaultBotStats(m)[job.op === 'bank' ? 'banks' : 'withdraws']++; bot.sortGear(); }
      endJob(bot, null);
      return;
    }
    // Walking over, any fight ends it (the bot goes to fight); a channel only breaks when it is attacked (a target far off waits 4 s).
    if (!s || vaultUnderAttack(bot, s) || !(ch ? calm : quiet)) {
      if (ch) vt.cancel(p, 'cancel');
      endJob(bot, 'calledOff');
      return;
    }
    if (ch) return; // channelling: the system finishes it (or breaks it)
    if (now - job.since > B.giveUp || flat(s, p.pos) > B.detour * 1.5) { endJob(bot, 'gaveUp'); return; } // slow, or moved off (a recall)
    if (!vt.near(p)) return; // still walking
    // Still worth it? (the pack may have changed on the way)
    const ok = job.op === 'bank' ? bankPick(bot)?.uid === job.ref : withdrawPick(bot)?.id === job.ref;
    if (!ok) { endJob(bot, null); return; }
    const why = job.op === 'bank' ? vt.bank(p, job.ref) : vt.withdraw(p, job.ref);
    if (why) { endJob(bot, 'refused'); return; }
    job.started = true;
    return;
  }
  if (!s || !quiet || busy(bot) || now - (bot.vaultAt ?? -1e9) < B.retry) return;
  if (flat(s, p.pos) > B.detour || vaultUnderAttack(bot, s) || bot.enemiesNear(p.pos.x, p.pos.z, B.enemySafe).length) return;
  const it = bankPick(bot), e = it ? null : withdrawPick(bot);
  if (!it && !e) return;
  // Stand at the edge of its footprint on the bot's side.
  const d = flat(s, p.pos) || 1, r = STRUCTURES.vault.radius + B.standOff;
  bot.vault = { op: it ? 'bank' : 'withdraw', ref: it ? it.uid : e.id, x: s.x + (p.pos.x - s.x) / d * r, z: s.z + (p.pos.z - s.z) / d * r, since: now, started: false };
  vaultBotStats(m).jobs++;
}

/** The goal of a vault job (walk up to the Vault), or null. */
export function vaultGoal(bot) {
  const j = bot.vault;
  return j && !j.started ? { kind: 'point', x: j.x, z: j.z, vault: true } : null;
}
