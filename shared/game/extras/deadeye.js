// Deadeye: Marksmanship (DESIGN §17.20). The guns are WEAPONS and arms-data.js; this adds what goes with them: spare magazines and where
// they are refilled, the time a gun takes to put away, and Dead Rest.

import { EXTRA_FX } from '../extras-data.js';
import { AMMO } from '../arms-data.js';
import { STRUCTURES, WEAPONS } from '../data.js';
import { isMelee } from '../melee-data.js';
import { magSize, spareSize } from '../arsenal.js';

const isGun = (id) => !!WEAPONS[id]?.mag;

export default function deadeye(match, { tell, rank, idOf, live }) {
  const D = EXTRA_FX.deadeye, R = EXTRA_FX.rest;
  const states = new WeakMap(), of = (p) => { let s = states.get(p); if (!s) states.set(p, s = { cur: null, x: 0, z: 0, since: 0, set: false, shot: -1 }); return s; };
  let next = 0;
  const sync = (p) => p.client?.send({ t: 'extra', k: 'ammo', r: Object.fromEntries(Object.entries(p.arsenal.reserve).map(([id, n]) => [id, Math.floor(n)])) });
  const change = (list, p) => list[Math.max(1, rank(p, 'deadeye')) - 1];
  const settle = (p, s, on) => { if (s.set !== on) { s.set = on; tell(p.pos, { k: 'rest', a: idOf(p), on: on ? 1 : 0 }); } };

  function add(p, share) {
    let any = false;
    const a = p.arsenal;
    for (const id of Object.keys(a.reserve)) {
      const full = spareSize(a, id);
      if (a.reserve[id] >= full) continue;
      a.reserve[id] = Math.min(full, a.reserve[id] + share * magSize(a, id)); any = true;
    }
    if (any) sync(p);
  }
  /** Beside an own complete stronghold or relay, or at the Vault. */
  const supplied = (p) => match.services?.inHealZone(p) || (match.vault?.on && match.vault.canUse(p) === null) || [...match.structures.values()].some((s) => s.team === p.team && s.progress >= 1 && STRUCTURES[s.type].spawn && Math.hypot(s.x - p.pos.x, s.z - p.pos.z) < AMMO.near);

  return {
    api: {
      /** Was p holding a gun a moment ago? The blade is not up yet. */
      stowing: (p) => isGun(of(p).cur) && isMelee(p.arsenal.cur),
      steady: (p) => of(p).set,
      /** Everybody with a gun to hand: does p have rounds left for anything? */
      rounds: (p) => p.arsenal.items.filter(isGun).reduce((n, id) => n + p.arsenal.ammo[id] + (p.arsenal.reserve?.[id] ?? 0), 0),
    },
    tick() {
      const refill = match.time >= next;
      if (refill) next = match.time + AMMO.refillEvery;
      for (const p of match.players.values()) {
        if (!live(p)) continue;
        const s = of(p), a = p.arsenal, G = match.guard.of(p);
        if (a.cur !== s.cur) {               // a gun takes a moment to put away
          if (isGun(s.cur) && isMelee(a.cur)) { G.nextSwing = Math.max(G.nextSwing, match.time + change(D.stow, p)); G.nextGuard = Math.max(G.nextGuard, match.time + change(D.stow, p)); }
          if (isGun(a.cur) && isMelee(s.cur)) a.nextFire = Math.max(a.nextFire, match.time + change(D.draw, p));
          s.cur = a.cur;
        }
        if (rank(p, 'deadeye') >= 3) {
          if (Math.hypot(p.pos.x - s.x, p.pos.z - s.z) > R.still || !isGun(a.cur) || match.guard.staggered(p)) { s.x = p.pos.x; s.z = p.pos.z; s.since = match.time; }
          settle(p, s, match.time - s.since >= R.after);
        }
        if (refill && a.reserve && supplied(p)) add(p, AMMO.refill * AMMO.mags);
      }
    },
    playerStats(s, p) { const n = rank(p, 'deadeye'); return n ? { ...s, swap: s.swap * D.swap[n - 1] } : s; },
    modifyAttack(info, p, id) {
      const s = of(p), n = rank(p, 'deadeye');
      if (info.source === 'guard' || !n || !isGun(info.weapon)) return info;
      const out = id?.[0] === 'p' && D.more[n - 1] ? { ...info, dmgMul: info.dmgMul * (1 + D.more[n - 1]) } : info;
      return n >= 3 && (s.set || s.shot === match.time) ? { ...out, critAdd: (out.critAdd || 0) + 1 } : out;
    },
    onAttack(p, id, result, info) {
      const s = states.get(p);
      if (s?.set && info && info.source !== 'guard' && isGun(info.weapon)) { s.shot = match.time; s.since = match.time; settle(p, s, false); }   // (every pellet of that one shot)
    },
    onBlow(p, id, r) { if ((r === 'hit' || r === 'break') && p.arsenal?.reserve && rank(p, 'deadeye')) add(p, AMMO.blow); },
    clear(p) { states.delete(p); },
    /** Rank I opened while alive: the pistol is handed over at once, the rest is for sale at the next deploy. */
    onRank(p, n) {
      const a = p.arsenal;
      if (!live(p) || rank(p, 'deadeye') !== n || a.items.includes('pistol')) return;
      a.items.push('pistol'); a.ammo.pistol = magSize(a, 'pistol'); a.reserve = { ...a.reserve, pistol: spareSize(a, 'pistol') };
      p.client?.send({ t: 'arsenal', items: a.items, cur: a.cur, ammo: { ...a.ammo }, reserve: a.reserve, credits: Math.floor(p.credits) });
    },
  };
}
