// The Tamer capstone (DESIGN §7.3): while a team holds it, a cleared nest near its territory sends a brood out on that
// team's side until the nest regrows. The brood holds the nest's ground: it goes for enemy soldiers, pets and other
// team things, and structures (never the stronghold) within reach of the nest, then walks back. It needs no orders, so
// it works the same for people, bots and the AI commander. Numbers: ../perks-data.js TAMER.
//
// The creatures are ordinary aliens spawned with `tamed: team` (systems/aliens.js): their `team` is the faction's, so
// that side's shots and turrets leave them alone and the enemy's hit them. match.aliens.list() leaves them out;
// match.tamer.against(team) is what a soldier of `team` has to fight (bots.js).

import { TAMER } from '../perks-data.js';
import { move, structReach } from '../alien-brain.js';
import { ALIEN_SYSTEM } from '../aliens-data.js';

const flat = (a, x, z) => Math.hypot(a.x - x, a.z - z);
const r1 = (v) => Math.round(v * 10) / 10;

export default function tamer(match) {
  const broods = new Map();   // nest id → { team, list, at (hatch time), out }
  const stats = { broods: [0, 0], kills: 0 };

  /** The team that nest n answers to now, or null. */
  function claimant(n) {
    let best = null, bd = Infinity;
    for (const t of match.teams) {
      if (!match.perks?.has(t.id, TAMER.card)) continue;
      const posts = [];
      for (const s of match.structures.values()) {
        if (s.team !== t.id || s.hp <= 0 || s.progress < 1) continue;
        if (s.type === 'stronghold') posts.push([s, TAMER.near.stronghold]);
        else if (s.type === 'beacon') posts.push([s, TAMER.near.outpost]);
      }
      for (const f of match.fields?.list() ?? []) if (f.owner === t.id) posts.push([f, TAMER.near.outpost]);
      for (const [p, reach] of posts) {
        const d = flat(p, n.x, n.z);
        if (d <= reach && d < bd) { bd = d; best = t.id; }
      }
    }
    return best;
  }

  const eye = (o, h) => [o.pos.x, o.pos.y + h, o.pos.z];

  /** The nearest enemy of creature a within TAMER.guard of its nest: { obj, x, z, reach, kind } or null. */
  function foeOf(a) {
    const { home } = a;
    let best = null, bd = Infinity;
    const offer = (kind, obj, x, z, radius) => {
      if (flat(home, x, z) > TAMER.guard) return;
      const d = flat(a.pos, x, z) - radius;
      if (d < bd) { bd = d; best = { kind, obj, x, z, radius }; }
    };
    for (const q of match.players.values()) {
      if (q.alive && q.role === 'soldier' && q.team !== a.team && !match.abilities?.isCloaked?.(q)) offer('player', q, q.pos.x, q.pos.z, 0.45);
    }
    for (const e of match.entities.values()) {
      if (e.alive && e.targetable !== false && e.team === 1 - a.team) offer('entity', e, e.pos.x, e.pos.z, e.radius ?? 0.5);
    }
    for (const s of match.structures.values()) {
      if (s.team !== a.team && s.hp > 0 && s.type !== 'stronghold') offer('structure', s, s.x, s.z, structReach(s.type));
    }
    return best;
  }

  function serve(a, dt) {
    const t = match.time, ai = a.ai;
    if (t >= a.thinkAt || (a.foe && !(a.foe.kind === 'structure' ? a.foe.obj.hp > 0 : a.foe.obj.alive))) { a.thinkAt = t + TAMER.think; a.foe = foeOf(a); }
    const foe = a.foe;
    if (foe && foe.kind !== 'structure') { foe.x = foe.obj.pos.x; foe.z = foe.obj.pos.z; }
    const atk = a.def.melee ?? a.def.spit;
    const reach = foe ? a.radius + foe.radius + (a.def.melee ? a.def.melee.range : a.def.spit.keepMax) : 1;
    const d = foe ? flat(a.pos, foe.x, foe.z) : flat(a.pos, a.post.x, a.post.z);
    ai.wx = foe ? foe.x : a.post.x; ai.wz = foe ? foe.z : a.post.z;
    ai.moving = d > reach * 0.9 && (a.stunUntil ?? 0) <= t;
    ai.speedMul = 1; ai.want = false;
    ai.face = foe ? Math.atan2(-(foe.x - a.pos.x), -(foe.z - a.pos.z)) : null;
    move({ match }, a, dt);
    if (!foe || d > reach + 0.5 || t < a.atkAt || (a.stunUntil ?? 0) > t) return;
    const s = foe.kind === 'structure' ? foe.obj : null;
    if (!match.los(eye(a, a.height * 0.8), s ? [s.x, s.y + 2, s.z] : eye(foe.obj, 1), s ? s.id : foe.obj)) return;
    a.atkAt = t + atk.cooldown;
    a.attackUntil = t + ALIEN_SYSTEM.attackAnim;
    const ty = s ? s.y + 2 : foe.obj.pos.y + 1;
    match.broadcast({ t: 'alienatk', id: a.id, kind: a.def.melee ? 'melee' : 'spit', x: r1(a.pos.x), y: r1(a.pos.y + a.height * 0.6), z: r1(a.pos.z), tx: r1(foe.x), ty: r1(ty), tz: r1(foe.z) });
    const n = atk.dmg * a.scale * TAMER.dmg;
    if (s) match.damageStructure(s, n * (atk.structMul ?? 1), null, 'vey');
    else if (foe.kind === 'player') foe.obj.bittenBy = a.def.name, match.damagePlayer(foe.obj, n * (match.guard?.bite(foe.obj, a.pos) ?? 1), null, 'alien');
    else match.damageEntity(foe.obj, n, null, a);
  }

  function hatch(n, team, brood) {
    // What is left of the wild pack goes; the brood takes its place.
    for (const m of [...(match.aliens.nestById(n.id)?.members ?? [])]) match.aliens.despawn(m);
    const types = TAMER.brood[n.kind] ?? [];
    types.forEach((type, i) => {
      const ang = (i / types.length) * Math.PI * 2, r = (n.radius ?? ALIEN_SYSTEM.defaultNestRadius) * TAMER.stand;
      const post = { x: n.x + Math.sin(ang) * r, z: n.z + Math.cos(ang) * r }; // its place around the hive
      const a = match.aliens.spawn(type, post.x, post.z, { tamed: team, brain: { update: serve } }); // the aliens system runs this instead of the wild brain
      Object.assign(a, { home: { x: n.x, z: n.z }, post, thinkAt: 0, atkAt: match.time + 0.5, foe: null });
      brood.list.push(a);
    });
    brood.out = true;
    stats.broods[team]++;
    match.log(`tamer: team ${team} has the brood of nest ${n.id}`);
    match.toTeam(team, { t: 'note', m: TAMER.note(TAMER.where[n.kind] ?? 'a nest') });
  }

  function release(id) {
    for (const a of broods.get(id)?.list ?? []) if (a.alive) match.aliens.despawn(a);
    broods.delete(id);
  }

  match.tamer = {
    stats,
    /** Tamed creatures that fight team `team` (those of the other side). */
    against(team) {
      const out = [];
      for (const b of broods.values()) if (b.team !== team) for (const a of b.list) if (a.alive) out.push(a);
      return out;
    },
    of(team) { return [...broods.values()].filter((b) => b.team === team).flatMap((b) => b.list.filter((a) => a.alive)); },
  };

  return {
    id: 'tamer',
    tick() {
      if (match.over || !match.aliens || !match.perks) return;
      if (!broods.size && !match.teams.some((t) => match.perks.has(t.id, TAMER.card))) return;
      for (const nest of match.aliens.nests()) {
        if (nest.alive || nest.regrowAt === null || !TAMER.brood[nest.kind]) { if (broods.has(nest.id)) release(nest.id); continue; }
        let b = broods.get(nest.id);
        if (b?.out) continue;
        if (nest.regrowAt - match.time < TAMER.minLeft) continue;
        const n = match.aliens.nestById(nest.id);
        const team = claimant(n);
        if (team === null) { broods.delete(nest.id); continue; }
        if (!b || b.team !== team) {
          // A nest cleared just now (or a card just taken): the brood needs a moment to come out.
          broods.set(nest.id, b = { team, list: [], out: false, at: match.time + TAMER.hatch });
        }
        if (match.time >= b.at) hatch(n, team, b);
      }
    },
    alienXp: (xp, alien) => (alien.tamed !== undefined ? 0 : xp), // a tamed creature is no trophy
    onAlienKilled(alien) { if (alien.tamed !== undefined) stats.kills++; },
  };
}
