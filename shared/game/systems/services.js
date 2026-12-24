// Stronghold services (DESIGN §17.4). Two things around a team's own stronghold:
//
//  * Services screen: a living soldier within SERVICES.enterRadius of their stronghold opens it
//    (client interact key → `svc` { on: true }). While open they are protected (invulnerable, can't
//    attack: SERVICES.protect), must stay within stayRadius, and may swap their primary weapon and
//    extras for credits (`swap`). The server validates tech (weaponUnlocked), credits (net price),
//    rebuilds the arsenal with makeArsenal and tells the client with `arsenal`. Gear (items) is
//    changed through the inventory panel, which already allows it near a spawn structure.
//  * Auto-heal: inside SERVICES.heal.radius of the own stronghold soldiers (bots too) regain a share of
//    max hp per second, unless an enemy soldier or alien is within heal.enemyRadius of them.
//
// API (match.services, also pure named exports taking the match, for bot behaviours):
//   canUseServices(match, p), inHealZone(match, p), healBlocked(match, p), requestSwap(p, loadout)
//   → { ok, error?, cost?, loadout? }, isOpen(p), enter(p), exit(p, why).
// Messages: svc { on } (client → match) and svc { on, why? } (match → client); swap { primary, mender,
// grenades } (client → match); arsenal { items, cur, ammo, credits } and heal { s } (match → client;
// s 0 none, 1 healing, 2 blocked (enemies near or just hurt), 3 in range and unhurt). Nothing per tick
// in snapshots. match.healTicks counts healing ticks (tools/sim.mjs reports it).

import { getRace } from '../../races.js';
import { cleanTier, unitUnlocked } from '../units-data.js';
import { STRUCTURES, PRIMARIES, WEAPONS, weaponUnlocked } from '../data.js';
import { makeArsenal } from '../arsenal.js';
import { outfit } from '../arms-data.js';
import { SERVICES as S, swapCost, loadoutOfItems } from '../services-data.js';

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Metres from p to the edge of their own complete stronghold (Infinity if it has none). */
export function strongholdDistance(match, p) {
  const s = match.teams[p.team]?.stronghold;
  if (!s || s.hp <= 0 || s.progress < 1 || !p.pos) return Infinity;
  return dist(p.pos, s) - STRUCTURES[s.type].radius;
}

export function inHealZone(match, p) {
  return !!p.alive && p.role === 'soldier' && strongholdDistance(match, p) <= S.heal.radius;
}

/** Is an enemy soldier or alien within the proximity radius of p? */
export function enemyNear(match, p, radius = S.heal.enemyRadius) {
  for (const q of match.players.values()) {
    if (q.team === p.team || !q.alive || q.role !== 'soldier' || !q.pos) continue;
    if (dist(p.pos, q.pos) <= radius) return true;
  }
  for (const a of match.aliens?.list() ?? []) {
    if (!a.alive || a.dormant || !a.pos) continue;
    if (dist(p.pos, a.pos) <= radius) return true;
  }
  return false;
}

export const healBlocked = (match, p) => enemyNear(match, p);

/** May p open the services screen now (alive soldier close to their own stronghold, match running)? */
export function canUseServices(match, p) {
  return !match.over && !!p.alive && p.role === 'soldier' && !!p.arsenal && strongholdDistance(match, p) <= S.enterRadius;
}

export default function services(match) {
  const open = new Set();          // players with the screen open
  const lastSwap = new WeakMap();  // player → match time of their last swap
  const healState = new WeakMap(); // player → last heal indicator sent

  const send = (p, msg) => p.client?.send(msg);

  function enter(p) {
    if (open.has(p) || !canUseServices(match, p)) return false;
    if (match.combat?.inCombat?.(p)) return false;
    open.add(p);
    match.combat.setTarget(p, null);
    match.combat.disengage(p);
    match.actions?.cancel?.(p, 'services');
    match.vault?.cancel?.(p, 'services');
    match.redeploy?.cancel?.(p, 'services');
    match.recall?.cancel?.(p, 'services');
    send(p, { t: 'svc', on: true });
    return true;
  }

  function exit(p, why = 'closed') {
    if (!open.delete(p)) return false;
    send(p, { t: 'svc', on: false, why });
    return true;
  }

  /**
   * Validates and applies a loadout change for p (must be near their stronghold; the message handler
   * also requires the screen to be open). loadout = { primary, mender, grenades }.
   */
  function requestSwap(p, loadout) {
    if (!canUseServices(match, p)) return { ok: false, error: 'You must be at your stronghold.' };
    if (!loadout || typeof loadout !== 'object') return { ok: false, error: 'Bad loadout.' };
    const have = loadoutOfItems(p.arsenal.items);
    const want = { unit: loadout.unit === undefined ? have.unit : cleanTier(loadout.unit), primary: loadout.primary ?? null, mender: !!loadout.mender, grenades: !!loadout.grenades };
    if (want.primary !== null && !PRIMARIES.includes(want.primary)) return { ok: false, error: 'Unknown weapon.' };
    const tech = match.teams[p.team].tech, who = match.extras?.who(p) ?? null;
    // A weapon being added must be unlocked (one already carried may stay).
    const added = [];
    if (want.primary && want.primary !== have.primary) added.push(want.primary);
    if (want.mender && !have.mender) added.push('mender');
    if (want.grenades && !have.grenades) added.push('grenade');
    const locked = added.find((id) => !weaponUnlocked(id, tech, who));
    if (locked) return { ok: false, error: `${WEAPONS[locked].name} isn't unlocked yet.` };
    if (want.unit !== have.unit && !unitUnlocked(want.unit, tech)) return { ok: false, error: 'That unit isn\'t unlocked yet.' };
    const cost = swapCost(have, want);
    if (!added.length && have.unit === want.unit && have.primary === want.primary && have.mender === want.mender && have.grenades === want.grenades) {
      return { ok: true, cost, loadout: want, unchanged: true };
    }
    if (match.time - (lastSwap.get(p) ?? -99) < S.swapCooldown) return { ok: false, error: 'Wait a moment before swapping again.' };
    if (cost.net > p.credits) return { ok: false, error: `Not enough credits: that costs ¤ ${cost.net}.` };

    const old = p.arsenal;
    p.credits -= cost.net;
    if (p.unit !== want.unit) {      // the new body keeps the share of health the old one had
      const share = p.hp / p.maxHp;
      p.unit = want.unit;
      match.refreshStats(p);
      p.maxHp = getRace(p.race).hp + match.statsOf(p).maxHp; p.hp = p.maxHp * share;
    }
    const next = makeArsenal(outfit(want, who), match.statsOf(p));
    if (next.reserve && old.reserve) for (const id in next.reserve) next.reserve[id] = old.reserve[id] ?? next.reserve[id];
    for (const id of next.items) if (old.items.includes(id) && Number.isFinite(old.ammo[id])) next.ammo[id] = old.ammo[id];
    if (next.items.includes(old.cur)) next.cur = old.cur;
    p.arsenal = next;
    lastSwap.set(p, match.time);
    match.refreshStats(p);
    send(p, { t: 'arsenal', items: next.items, cur: next.cur, ammo: { ...next.ammo }, reserve: next.reserve, credits: Math.floor(p.credits) });
    return { ok: true, cost, loadout: want };
  }

  match.services = {
    canUseServices: (p) => canUseServices(match, p), inHealZone: (p) => inHealZone(match, p), healBlocked: (p) => healBlocked(match, p),
    strongholdDistance: (p) => strongholdDistance(match, p),
    requestSwap, isOpen: (p) => open.has(p), enter, exit,
  };

  function setHeal(p, s) {
    if (healState.get(p) === s || (s === 0 && healState.get(p) === undefined)) return;
    healState.set(p, s);
    send(p, { t: 'heal', s });
  }

  return {
    id: 'services',

    tick(dt) {
      for (const p of [...open]) {
        if (!p.alive || match.over) { exit(p, 'dead'); continue; }
        if (strongholdDistance(match, p) > S.stayRadius) { exit(p, 'left'); continue; }
        if (S.protect.noAttack) { match.combat.setTarget(p, null); match.combat.disengage(p); }
      }
      for (const p of match.players.values()) {
        if (!p.alive || p.role !== 'soldier') { setHeal(p, 0); continue; }
        if (!inHealZone(match, p)) { setHeal(p, 0); continue; }
        if (enemyNear(match, p)) { setHeal(p, 2); continue; }
        if (p.hp >= p.maxHp) { setHeal(p, 3); continue; }
        if (match.time - (p.lastHurt || 0) < S.heal.hurtDelay) { setHeal(p, 2); continue; }
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * S.heal.perSecond * dt);
        match.healTicks = (match.healTicks || 0) + 1;
        setHeal(p, 1);
      }
    },

    onKill(victim) { exit(victim, 'dead'); },
    onLeave(p) { open.delete(p); },
    onFinish() { for (const p of [...open]) exit(p, 'over'); },

    modifyPlayerDamage(dmg, victim) { return S.protect.invulnerable && open.has(victim) ? 0 : dmg; },
    modifyAttack(info, attacker) { return S.protect.noAttack && open.has(attacker) ? { ...info, dmgMul: 0 } : info; },

    messages: {
      svc(p, msg) {
        if (msg.on === false) { exit(p, 'closed'); return; }
        if (!enter(p) && !open.has(p)) {
          send(p, { t: 'err', m: canUseServices(match, p) ? 'Cannot use services while in combat.' : 'Get closer to your stronghold to use its services.' });
        }
      },
      swap(p, msg) {
        if (!open.has(p)) return;
        const r = requestSwap(p, msg);
        if (!r.ok) send(p, { t: 'err', m: r.error });
      },
    },
  };
}
