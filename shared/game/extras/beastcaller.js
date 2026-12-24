// Beastcaller: The Beast (DESIGN §17.20). The Ridgeback itself is systems/pets.js (it grows with the rank: PET_RANKS); this adds
// Pounce, the Shrieker on the grown beast's back, and the owner's blade mending it.

import { EXTRA_FX, EXTRA_ERRORS, PET_MEND } from '../extras-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default function beastcaller(match, { tell, hurt, stagger, rank, idOf, live, mod }) {
  const P = EXTRA_FX.pounce, C = EXTRA_FX.cry;
  const leaps = new Map();     // pet → { v, from, to, at (it leaves the ground), done }
  const cries = new Map();     // pet → { next, at (null: none on the way) }
  const beast = (p) => { const e = match.pets?.of(p); return e?.type === 'beast' && e.alive ? e : null; };

  /** Whom the beast would jump: the soldier it is after, else the nearest in reach and sight; with no soldier there, the creature it is after. */
  function prey(pet) {
    const range = P.range * mod(pet.ownerP, 'leap');
    let best = null, bd = range;
    for (const q of match.players.values()) {
      if (!live(q) || q.team === pet.team) continue;
      const d = flat(q.pos, pet.pos) - (pet.tgt?.obj === q ? 3 : 0);
      if (d < bd && flat(q.pos, pet.pos) < range && match.los([pet.pos.x, pet.pos.y + 1, pet.pos.z], [q.pos.x, q.pos.y + 1, q.pos.z])) { bd = d; best = q; }
    }
    const a = pet.tgt?.obj;
    return best ?? (a?.kind === 'alien' && a.alive && !a.thrall && flat(a.pos, pet.pos) < range ? a : null);
  }
  function land(pet, L) {
    const q = L.v, soldier = !q.kind, close = (soldier ? live(q) : q.alive) && flat(q.pos, pet.pos) < P.reach + (q.radius ?? 0);
    pet.stillUntil = match.time;
    if (!close) { tell(pet.pos, { k: 'pin', b: pet.id, v: null }); return; }
    if (!soldier) {
      match.melee?.stun(q, P.pin, pet.ownerP);
      tell(pet.pos, { k: 'pin', b: pet.id, v: q.id, r: 'hit', s: P.pin, n: Math.round(hurt({ kind: 'entity', obj: q }, P.dmg, pet.ownerP, 'beast')) });
      return;
    }
    const how = match.guard.guarding(q, L.from);
    if (how) {
      if (how === 'fresh') { pet.stillUntil = match.time + pet.def.stunned; match.extras.timed(q, pet); }
      tell(pet.pos, { k: 'pin', b: pet.id, v: idOf(q), r: 'guard' });
      return;
    }
    const s = stagger(q, P.pin);
    pet.stillUntil = match.time + s * 0.6;
    tell(pet.pos, { k: 'pin', b: pet.id, v: idOf(q), r: 'hit', s, n: Math.round(hurt({ kind: 'player', obj: q }, P.dmg, pet.ownerP, 'beast')) });
  }

  return {
    moves: {
      'extra.beastcaller.pounce'(p) {
        const pet = beast(p);
        if (!pet) return EXTRA_ERRORS.noPet;
        if (pet.stillUntil > match.time) return EXTRA_ERRORS.busy;
        const q = prey(pet);
        if (!q) return EXTRA_ERRORS.noPrey;
        leaps.set(pet, { v: q, from: null, at: match.time + P.crouch });
        pet.stillUntil = match.time + P.crouch + P.flight + 0.1;
        tell(pet.pos, { k: 'crouch', b: pet.id, a: idOf(p), v: idOf(q), s: P.crouch });
        return null;
      },
    },
    api: { pounceAt: (q) => { for (const [pet, L] of leaps) if (L.v === q) return { pet, land: L.at + P.flight }; return null; },
      preyOf: (p) => { const e = beast(p); return e ? prey(e) : null; } },

    tick() {
      const t = match.time;
      for (const [pet, L] of leaps) {
        if (!pet.alive) { leaps.delete(pet); continue; }
        const dx = L.v.pos.x - pet.pos.x, dz = L.v.pos.z - pet.pos.z;
        if (t < L.at) { pet.yaw = Math.atan2(-dx, -dz); continue; }
        if (!L.from) {                       // off the ground, to where they stand now
          const d = Math.hypot(dx, dz) || 1, go = Math.min(P.range * mod(pet.ownerP, 'leap') + 1, d) - (pet.radius + 0.5);
          L.from = { ...pet.pos }; L.to = { x: pet.pos.x + dx / d * go, z: pet.pos.z + dz / d * go };
        }
        const k = Math.min(1, (t - L.at) / P.flight), x = L.from.x + (L.to.x - L.from.x) * k, z = L.from.z + (L.to.z - L.from.z) * k, px = pet.pos.x, pz = pet.pos.z;
        pet.pos.x = x; pet.pos.z = z; pet.pos.y = match.terrain.heightAt(x, z) + P.rise * 4 * k * (1 - k);
        if (k < 1) continue;
        match.colliders.resolve(pet.pos, pet.body, px, pz);
        leaps.delete(pet);
        land(pet, L);
      }
      if (!match.pets?.count || match.guard.frozen) return;
      for (const pet of match.pets.list()) {
        if (pet.type !== 'beast' || pet.rank < 3 || !pet.alive || !match.players.has(pet.owner)) continue;
        const c = cries.get(pet) ?? { next: t + C.first, at: null };
        cries.set(pet, c);
        const near = (r) => [...match.players.values()].filter((q) => live(q) && q.team !== pet.team && flat(q.pos, pet.pos) <= r);
        if (c.at !== null && t >= c.at) {
          c.at = null;
          for (const q of near(C.radius)) { const s = match.guard.of(q); s.nextGuard = Math.max(s.nextGuard, t + C.stops); }
          tell(pet.pos, { k: 'cry', b: pet.id, r: C.radius, s: 0 });
        } else if (c.at === null && t >= c.next && near(C.radius - 1).length) {
          c.at = t + C.tell; c.next = t + C.every;
          tell(pet.pos, { k: 'cry', b: pet.id, r: C.radius, s: C.tell });
        }
      }
      for (const pet of cries.keys()) if (!pet.alive) cries.delete(pet);
    },
    clear(p) { if (match.settings.duel && p.alive && match.extras.prof(p) === 'beastcaller') match.pets.renew(p); },
    onBlow(p, id, r) {
      const pet = (r === 'hit' || r === 'break') && match.pets?.of(p);
      if (pet && rank(p) > 0) pet.hp = Math.min(pet.maxHp, pet.hp + pet.maxHp * PET_MEND * mod(p, 'petMend'));      // (a Dronewright's drone as well)
    },
  };
}
