// Abilities: the active effects of programs (key E, on a cooldown) and utilities (single-use
// charges), DESIGN §3.3 and §3.6. Everything is validated here, so people and bots (through
// match.abilities.use) follow the same rules: a living soldier, the item equipped, the cooldown
// or a charge, a finite unit aim vector, and each ability's range.
//
// Messages: program / utility { d: [dx,dy,dz] } (client → match); ability (broadcast; scan
// positions to the user's team only) and cooldown (to the user) (match → client). See
// docs/ARCHITECTURE.md. Item numbers come from abilityParams(item) (items-data.js); the rest is
// in ../abilities-data.js.
//
// Programs: cloak (turrets ignore the soldier, isCloaked for bots; firing ends it), blink,
// wall (an entity with a collider and hp), scan, jack (turretActive), overdrive (playerStats),
// beacon (a timed state read with beaconUntil until capture zones exist).
// Utilities: stim (heal over time), mine (blast that credits the owner), decoy (a targetable
// entity), flare (own turrets prioritise targets near it), repair (friendly structure hp).

import { getBase, abilityParams, itemEffects } from '../items.js';
import { STRUCTURES } from '../data.js';
import { getRace } from '../../races.js';
import { ABILITIES as A } from '../abilities-data.js';

const r2 = (v) => Math.round(v * 100) / 100;

/** Unit vector from an aim array, or null when it is not 3 finite numbers of length ≈ 1. */
export function aimVector(d) {
  if (!Array.isArray(d) || d.length !== 3) return null;
  const v = d.map(Number);
  if (!v.every(Number.isFinite)) return null;
  const len = Math.hypot(...v);
  if (Math.abs(len - 1) > A.aimTolerance) return null;
  return v.map((x) => x / len);
}

export default function abilities(match) {
  const states = new WeakMap(); // player → { readyAt, cloakUntil, odUntil, healRate, healUntil, beaconUntil, beaconWeight }
  const walls = new Map();      // id → { e, col, until }
  const decoys = new Map();     // id → { e, until, base }
  const mines = [];             // { id, owner, team, x, y, z, armAt, until, p (params) }
  const flares = [];            // { team, x, z, radius, until }
  const jacked = new Map();     // structure id → until
  let nextId = 1;

  const st = (p) => {
    let s = states.get(p);
    if (!s) { s = { readyAt: 0, cloakUntil: 0, odUntil: 0, healRate: 0, healUntil: 0, beaconUntil: 0, beaconWeight: 0 }; states.set(p, s); }
    return s;
  };
  const now = () => match.time;
  const isCloaked = (p) => !!p?.alive && (states.get(p)?.cloakUntil ?? 0) > now();

  /** Broadcasts an ability event (`team`-only extra fields go to that team; the rest get the plain event). */
  function emit(p, base, { x = p.pos.x, y = p.pos.y, z = p.pos.z, d = null, until = null, id, ...rest } = {}, teamOnly = null) {
    const ev = { t: 'ability', p: p.id, base, x: r2(x), y: r2(y), z: r2(z), d: d ? d.map(r2) : null, until };
    if (id !== undefined) ev.id = id;
    Object.assign(ev, rest);
    if (!teamOnly) return match.broadcast(ev);
    match.broadcast({ ...ev, ...teamOnly }, (q) => q.team === p.team);
    match.broadcast(ev, (q) => q.team !== p.team);
  }
  const endEvent = (pid, base, x, y, z, id) => {
    const ev = { t: 'ability', p: pid, base, x: r2(x), y: r2(y), z: r2(z), d: null, until: now() };
    if (id !== undefined) ev.id = id;
    match.broadcast(ev);
  };

  /** Point `dist` m in front of p along the horizontal part of d, on the ground. */
  function ahead(p, d, dist) {
    const h = Math.hypot(d[0], d[2]);
    const fx = h > 1e-3 ? d[0] / h : -Math.sin(p.yaw), fz = h > 1e-3 ? d[2] / h : -Math.cos(p.yaw);
    const x = p.pos.x + fx * dist, z = p.pos.z + fz * dist;
    return { x, z, y: match.terrain.heightAt(x, z), fx, fz };
  }
  const eye = (p) => [p.pos.x, p.pos.y + getRace(p.race).height * 0.9, p.pos.z];

  function breakCloak(p) {
    const s = states.get(p);
    if (!s || s.cloakUntil <= now()) return;
    s.cloakUntil = now();
    endEvent(p.id, 'program.cloak', p.pos.x, p.pos.y, p.pos.z);
  }

  // ---- programs: each returns an error string or the event fields

  const PROGRAMS = {
    cloak(p, d, k) {
      const s = st(p);
      s.cloakUntil = now() + k.duration;
      for (const t of match.structures.values()) if (t.target === p.id) t.target = null;
      return { until: s.cloakUntil };
    },

    blink(p, d, k, fx, ctx) {
      const b = A.blink;
      const o = [p.pos.x, p.pos.y + b.eye, p.pos.z];
      let dist = Math.min(k.range, ctx?.maxDist ?? Infinity); // an action aimed at a target stops short of it
      const c = match.colliders.raycast(o[0], o[1], o[2], d[0], d[1], d[2], k.range);
      if (c) dist = Math.min(dist, c.t - b.margin);
      // Aiming into the ground lands there; otherwise the landing spot is lifted onto the terrain.
      const g = d[1] < b.groundAim ? match.terrainHit(o, d, k.range) : null;
      if (g !== null) dist = Math.min(dist, g);
      const h = getRace(p.race).height;
      for (; dist >= b.minDistance; dist -= b.step) {
        const x = o[0] + d[0] * dist, z = o[2] + d[2] * dist;
        if (Math.hypot(x, z) > match.map.radius - b.edge) continue;
        const ground = match.terrain.heightAt(x, z);
        let y = Math.max(o[1] + d[1] * dist - b.eye, ground);
        y = Math.max(y, match.colliders.groundAt(x, z, y, ground));
        if ([0.3, 0.5, 0.95].some((f) => match.colliders.pointBlocked(x, y + h * f, z))) continue;
        // Never through a wall: the straight path at body height must miss every solid.
        const a0 = [p.pos.x, p.pos.y + b.body, p.pos.z], a1 = [x, y + b.body, z];
        const len = Math.hypot(a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]);
        if (len > 1e-3 && match.colliders.raycast(a0[0], a0[1], a0[2], (a1[0] - a0[0]) / len, (a1[1] - a0[1]) / len, (a1[2] - a0[2]) / len, len)) continue;
        const from = { ...p.pos };
        p.pos.x = x; p.pos.y = y; p.pos.z = z;
        p.client?.send({ t: 'correct', p: [x, y, z] });
        return { x: from.x, y: from.y, z: from.z, d, to: [r2(x), r2(y), r2(z)] };
      }
      return 'No room to blink';
    },

    wall(p, d, k) {
      const w = A.wall;
      const at = ahead(p, d, w.distance);
      const id = `w${nextId++}`;
      const e = match.addEntity({
        id, team: p.team, owner: p.id, kind: 'wall', structure: true,
        pos: { x: at.x, y: at.y + w.height / 2, z: at.z }, vel: { x: 0, y: 0, z: 0 },
        radius: k.width / 2, hp: k.hp, maxHp: k.hp,
        span: { half: k.width / 2, thick: w.thickness, x: -at.fz, z: at.fx }, // its real footprint (aliens strike the face)
        damage(dmg) { e.hp -= dmg; if (e.hp <= 0) removeWall(id); },
      });
      // A box across the aim: its local x axis (cos yaw, -sin yaw) is forward (thickness), local z the width.
      const col = match.colliders.add({
        kind: 'box', x: at.x, z: at.z, yaw: Math.atan2(-at.fz, at.fx),
        hx: w.thickness / 2, hz: k.width / 2, y0: at.y - w.sink, top: at.y + w.height, owner: id,
      });
      walls.set(id, { e, col, until: now() + k.duration, team: p.team, owner: p.id });
      return { x: at.x, y: at.y, z: at.z, d: [at.fx, 0, at.fz], until: now() + k.duration, id };
    },

    scan(p, d, k) {
      const seen = [];
      for (const q of match.players.values()) {
        if (!q.alive || q.team === p.team) continue;
        if (Math.hypot(q.pos.x - p.pos.x, q.pos.z - p.pos.z) <= k.radius) seen.push([q.id, r2(q.pos.x), r2(q.pos.z)]);
      }
      return { until: now() + k.duration, teamOnly: { seen } };
    },

    jack(p, d, k, fx, ctx) {
      let best = null, bestD = Infinity;
      if (ctx?.structure) {
        // Aimed through an action: exactly that turret, if it is a finished enemy turret within range.
        const s = ctx.structure;
        const dist = Math.max(0, Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - STRUCTURES[s.type].radius);
        if (s.team !== p.team && s.progress >= 1 && STRUCTURES[s.type].turret && dist <= k.range) best = s;
      } else for (const s of match.structures.values()) {
        if (s.team === p.team || s.progress < 1 || !STRUCTURES[s.type].turret) continue;
        const dist = Math.max(0, Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - STRUCTURES[s.type].radius);
        if (dist <= k.range && dist < bestD) { best = s; bestD = dist; }
      }
      if (!best) return 'No enemy turret in range';
      const until = now() + k.duration;
      jacked.set(best.id, until);
      best.target = null;
      return { x: best.x, y: best.y, z: best.z, until, sid: best.id };
    },

    overdrive(p, d, k) {
      const s = st(p);
      s.odUntil = now() + k.duration;
      s.odSpeed = k.speed; s.odFire = k.fireRate;
      match.refreshStats(p);
      return { until: s.odUntil };
    },

    beacon(p, d, k) {
      const s = st(p);
      s.beaconUntil = now() + k.duration;
      s.beaconWeight = k.weight;
      return { until: s.beaconUntil };
    },
  };

  // ---- utilities: each returns an error string or the event fields

  const UTILITIES = {
    stim(p, d, k) {
      const s = st(p);
      s.healRate = k.heal / k.duration;
      s.healUntil = now() + k.duration;
      return { until: s.healUntil };
    },

    mine(p, d, k) {
      const m = A.mine;
      const at = ahead(p, d, m.distance);
      const id = `m${nextId++}`;
      mines.push({ id, owner: p.id, team: p.team, x: at.x, y: at.y, z: at.z, armAt: now() + m.armTime, until: now() + m.life, k });
      const own = mines.filter((n) => n.owner === p.id);
      if (own.length > m.maxPerPlayer) removeMine(own[0], false);
      return { x: at.x, y: at.y, z: at.z, d, until: now() + m.life, id };
    },

    decoy(p, d, k) {
      const at = ahead(p, d, A.decoy.distance);
      const race = getRace(p.race);
      const id = `d${nextId++}`;
      const e = match.addEntity({
        id, team: p.team, owner: p.id, kind: 'decoy', decoy: true, targetable: true, race: p.race,
        pos: { x: at.x, y: at.y, z: at.z }, vel: { x: 0, y: 0, z: 0 },
        radius: race.radius + 0.1, height: race.height, hp: A.decoy.hp, defense: A.decoy.defense,
        damage(dmg) { e.hp -= dmg; if (e.hp <= 0) removeDecoy(id); },
      });
      const until = now() + k.duration;
      decoys.set(id, { e, until });
      return { x: at.x, y: at.y, z: at.z, d: [at.fx, 0, at.fz], until, id };
    },

    flare(p, d, k) {
      const o = eye(p);
      const hit = match.trace(o, d, A.flare.range, p.team, p.id);
      const [x, , z] = hit.end;
      const y = match.terrain.heightAt(x, z);
      const until = now() + k.duration;
      flares.push({ team: p.team, x, z, radius: k.radius, until });
      return { x, y, z, d, until };
    },

    repair(p, d, k, fx, ctx) {
      const s = ctx?.structure ?? match.trace(eye(p), d, A.repair.range, -1, p.id, true).structure;
      if (ctx?.structure && Math.hypot(s.x - p.pos.x, s.z - p.pos.z) - STRUCTURES[s.type].radius > A.repair.range) return 'Too far from that structure';
      if (!s || s.team !== p.team) return 'Aim at a friendly structure';
      if (s.hp >= s.maxHp) return 'That structure is not damaged';
      s.hp = Math.min(s.maxHp, s.hp + k.repair * (1 + (fx.repair || 0)));
      match.dirty.add(s.id);
      return { x: s.x, y: s.y, z: s.z, d, sid: s.id };
    },
  };

  // ---- removal of placed things

  function removeWall(id) {
    const w = walls.get(id);
    if (!w) return;
    walls.delete(id);
    match.colliders.remove(w.col);
    match.removeEntity(w.e);
    endEvent(w.owner, 'program.wall', w.e.pos.x, w.e.pos.y, w.e.pos.z, id);
  }
  function removeDecoy(id) {
    const dc = decoys.get(id);
    if (!dc) return;
    decoys.delete(id);
    match.removeEntity(dc.e);
    for (const s of match.structures.values()) if (s.target === id) s.target = null;
    endEvent(dc.e.owner, 'utility.decoy', dc.e.pos.x, dc.e.pos.y, dc.e.pos.z, id);
  }
  function removeMine(mine, boom) {
    const i = mines.indexOf(mine);
    if (i < 0) return;
    mines.splice(i, 1);
    if (boom) {
      const at = [mine.x, mine.y + 0.3, mine.z];
      match.broadcast({ t: 'boom', kind: 'mine', pos: at.map(r2) });
      match.blast(at, { dmg: mine.k.dmg, splash: mine.k.radius, structMul: A.mine.structMul, selfMul: 0 },
        { team: mine.team, owner: match.players.get(mine.owner) || null, weapon: 'mine' });
    }
    endEvent(mine.owner, 'utility.mine', mine.x, mine.y, mine.z, mine.id);
  }

  // ---- use

  /**
   * Uses p's equipped program or one utility charge, aimed along d. Null on success, else an error.
   * ctx (from the action system, C.2): { structure?: a targeted structure, maxDist?: blink stops this far out }.
   * The legacy `program` / `utility` messages (below) call this without ctx; they stay one release as aliases of
   * the `program.*` / `utility.*` actions and skip the global cooldown.
   */
  function use(p, kind, d, ctx = null) {
    if (match.over) return 'The match is over';
    if (!p || p.role !== 'soldier' || !p.alive) return 'Only living soldiers can do that';
    if (kind !== 'program' && kind !== 'utility') return 'Bad ability';
    const inv = match.inventory;
    const item = kind === 'program' ? inv?.programOf(p) : inv?.utilityOf(p);
    if (!item) return kind === 'program' ? 'No program equipped' : 'No utility equipped';
    const base = getBase(item.base);
    const name = base.id.split('.')[1];
    const handler = (kind === 'program' ? PROGRAMS : UTILITIES)[name];
    if (!handler) return 'Cannot do that';
    const s = st(p);
    if (kind === 'program' && s.readyAt > now()) return `${base.name} is recharging`;
    if (kind === 'utility' && inv.chargesOf(p) <= 0) return `No ${base.name} charges left`;
    const aim = aimVector(d);
    if (!aim) return 'Bad aim';
    const k = abilityParams(item);
    const fx = itemEffects(inv.equipped(p));
    const r = handler(p, aim, k, fx, ctx);
    if (typeof r === 'string') return r;
    if (kind === 'program') {
      const cut = Math.min(A.maxCooldownReduction, Math.max(0, fx.programCooldown || 0));
      s.readyAt = now() + k.cooldown * (1 - cut);
      p.client?.send({ t: 'cooldown', readyAt: r2(s.readyAt) });
    } else inv.useCharge(p);
    const { teamOnly, ...fields } = r;
    emit(p, base.id, fields, teamOnly);
    return null;
  }

  match.abilities = {
    isCloaked,
    beaconUntil: (p) => states.get(p)?.beaconUntil ?? 0,
    beaconWeight: (p) => ((states.get(p)?.beaconUntil ?? 0) > now() ? states.get(p).beaconWeight : 0),
    decoys: () => [...decoys.values()].map(({ e }) => ({ id: e.id, team: e.team, x: e.pos.x, y: e.pos.y, z: e.pos.z })),
    readyAt: (p) => states.get(p)?.readyAt ?? 0,
    isJacked: (s) => (jacked.get(s.id) ?? 0) > now(),
    use,
  };

  const err = (p, m) => { if (m) p.client?.send({ t: 'err', m }); };

  return {
    id: 'abilities',

    tick(dt) {
      const t = now();
      for (const p of match.players.values()) {
        const s = states.get(p);
        if (!s) continue;
        if (s.odUntil && s.odUntil <= t) { s.odUntil = 0; match.refreshStats(p); }
        if (p.alive && s.healUntil > t) p.hp = Math.min(p.maxHp, p.hp + s.healRate * dt);
      }
      for (const [id, w] of walls) if (w.until <= t) removeWall(id);
      for (const [id, dc] of decoys) if (dc.until <= t) removeDecoy(id);
      for (const [sid, until] of jacked) if (until <= t) jacked.delete(sid);
      for (let i = flares.length - 1; i >= 0; i--) if (flares[i].until <= t) flares.splice(i, 1);
      for (const mine of [...mines]) {
        if (mine.until <= t) { removeMine(mine, false); continue; }
        if (mine.armAt > t) continue;
        const trig = mine.k.trigger;
        for (const q of match.players.values()) {
          if (!q.alive || q.team === mine.team) continue;
          if (Math.hypot(q.pos.x - mine.x, q.pos.z - mine.z) <= trig && Math.abs(q.pos.y - mine.y) <= A.mine.triggerHeight) {
            removeMine(mine, true);
            break;
          }
        }
      }
    },

    onSpawn(p) {
      const s = states.get(p);
      if (s) { s.healUntil = 0; s.cloakUntil = 0; s.beaconUntil = 0; }
    },

    onKill(v) {
      const s = states.get(v);
      if (!s) return;
      if (s.cloakUntil > now()) { s.cloakUntil = now(); endEvent(v.id, 'program.cloak', v.pos.x, v.pos.y, v.pos.z); }
      s.healUntil = 0; s.beaconUntil = 0;
      if (s.odUntil) { s.odUntil = 0; match.refreshStats(v); }
    },

    onAttack(attacker) { if (attacker.role === 'soldier') breakCloak(attacker); },

    playerStats(stats, p) {
      const s = states.get(p);
      if (!s || !(s.odUntil > now())) return stats;
      return { ...stats, speed: stats.speed * s.odSpeed, fireRate: stats.fireRate * s.odFire };
    },

    turretActive(ok, s) { return ok && !((jacked.get(s.id) ?? 0) > now()); },

    turretTargets(list, s) {
      if (!list.length) return list;
      const t = now();
      const fl = flares.filter((f) => f.team === s.team && f.until > t);
      let out = list.filter((c) => !isCloaked(c.q)); // entities are never in `states`
      if (fl.length || decoys.size) {
        out = out.map((c) => {
          let score = c.score;
          if (c.q.decoy) score *= A.decoy.priority;
          if (fl.some((f) => Math.hypot(c.q.pos.x - f.x, c.q.pos.z - f.z) <= f.radius)) score *= A.flare.priority;
          return score === c.score ? c : { ...c, score };
        });
      }
      return out;
    },

    messages: {
      program(p, msg) {
        if (match.services?.isOpen(p) || match.actions?.casting(p) || match.combat?.stunned(p) || (match.actions?.gcdUntil?.(p) ?? 0) > now()) return;
        err(p, use(p, 'program', msg.d));
      },
      utility(p, msg) {
        if (match.services?.isOpen(p) || match.actions?.casting(p) || match.combat?.stunned(p) || (match.actions?.gcdUntil?.(p) ?? 0) > now()) return;
        err(p, use(p, 'utility', msg.d));
      },
    },
  };
}
