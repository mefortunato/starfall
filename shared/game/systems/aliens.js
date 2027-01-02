// Aliens (the Vey, DESIGN §7): creatures native to K-7 that attack both factions. Each alien is a
// match entity (match.addEntity) so shots, splash, turrets and abilities already hit it; this system
// owns their stats, brain (../alien-brain.js), spit projectiles, nests and wire data. Numbers are in
// ../aliens-data.js.
//
// API (match.aliens): spawn(type, x, z, { nest, threat, march }) → alien, list() → [alien] (read-only,
//   rebuilt when aliens come and go), nests() → [{ id, kind, alive, regrowAt }], byId(id),
//   kill(alien, killer) (a soldier or null), despawn(alien) (silent), alienCount, refresh() (list() anew: an alien changed sides).
// Hook for other systems: onAlienKilled(alien, killerPlayer|null, team|null).
// Wire: welcome.sys.aliens, snap.sys.aliens, alienadd / aliendel / alienhit / nest / alienatk
//   (docs/ARCHITECTURE.md). Aliens only exist where a nest was placed (match.map.nests) or a system
//   (raids, P2.5) spawns them; without either the system does nothing per tick.
//
// An alien: { id 'a<n>', num, team ALIEN_TEAM, kind 'alien', type ('skitter'…), typeIndex, def, pos, vel,
//   yaw, radius, height, body, targetable, hp, maxHp, nest, scale (threat multiplier), ai, damage() }.

import { mulberry32 } from '../../terrain.js';
import { onLanes } from '../lanes.js';
import { ALIENS, ALIEN_TYPES, ALIEN_TEAM, ALIEN_SYSTEM as S, BRAIN as B, RETALIATE, nestPack, NEST_REGROW } from '../aliens-data.js';
import { NESTS } from '../nests.js';
import { newBrain, think, move, retaliate, retaliating, structReach, isDeployed, deployedAlive, deployedBody } from '../alien-brain.js';
import tyrant from '../tyrant.js';
import { COMBAT } from '../combat-data.js';

// Per-type brains: a def with `brain: id` is driven by BRAINS[id] = { init(a, env), update(a, dt, env, step), onDeath(a, env) }.
const BRAINS = { tyrant };

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

export default function aliens(match) {
  const rnd = mulberry32(match.seed ^ 0xa11e45);
  const byId = new Map();          // id → alien
  const nestState = new Map();     // nest id → { id, kind, x, z, radius, side, members:Set, core, alive, regrowAt, alarmAt }
  const spits = [];                // spit projectiles in flight
  let cache = [];                  // list(): rebuilt when dirty
  let dirty = false;
  let nextNum = 1;
  let seenNests = null;
  const callStats = { calls: 0, joined: 0, entered: 0 };
  const retalStats = { started: 0, refreshed: 0, joined: 0, nest: 0, camp: 0 }; // A.5 retaliation leash (tools/sim.mjs)

  const deployedStats = { wall: 0, decoy: 0 }; // attacks that landed on deployed walls and decoys (tools/sim.mjs)
  const list = () => {
    if (dirty) { cache = [...byId.values()]; wild = cache.filter((a) => !a.thrall); dirty = false; }
    return cache;
  };
  let wild = [];                   // without the compelled ones (extras/herald.js): what others look for when they look for creatures
  const cloaked = (p) => !!match.abilities?.isCloaked?.(p);
  const eyeBuf = [0, 0, 0];
  const ctx = {
    match, rnd, cloaked, fieldBuilds: 0, retalStats,
    eye(a) { eyeBuf[0] = a.pos.x; eyeBuf[1] = a.pos.y + a.height * 0.8; eyeBuf[2] = a.pos.z; return eyeBuf; },
  };

  // ---------------------------------------------------------------- spawning and dying

  function spawn(type, x, z, { nest = null, threat = null, march = null, spare = null, tamed = null, brain = null } = {}) {
    const def = ALIENS[type];
    if (!def) throw new Error(`unknown alien type ${type}`);
    const th = Math.max(1, threat ?? match.threat ?? 1);
    const scale = 1 + S.threatScale * (th - 1);
    const num = nextNum++;
    // Lane maps (§8.7): a spawn up in the highland (a raid from the arena edge) comes down onto the nearest lane.
    if (match.terrain.walkable && !match.terrain.walkable(x, z, def.radius)) ({ x, z } = onLanes(match.map, { x, z }, def.radius + 1));
    const y = match.terrain.heightAt(x, z);
    const a = {
      id: `a${num}`, num, team: ALIEN_TEAM, kind: 'alien', type, typeIndex: ALIEN_TYPES.indexOf(type), def,
      pos: { x, y, z }, vel: { x: 0, y: 0, z: 0 }, yaw: rnd() * Math.PI * 2,
      radius: def.radius, height: def.height, body: { radius: def.radius, height: def.height, step: def.step },
      targetable: true, hp: def.hp * scale, maxHp: def.hp * scale, nest, scale, threat: th,
      hurtUntil: 0, attackUntil: 0, hitSent: -9, hitPending: false, broodAt: match.time + def.brood?.every * (0.3 + rnd() * 0.7) || 0, kids: def.brood ? new Set() : null, parent: null,
      ai: null,
      spare,         // the team a raid leaves alone because it follows their scent (systems/scent.js), until one of them shoots it
      damage(dmg, attacker, weapon) { hurt(a, dmg, attacker, weapon); },
    };
    a.ai = newBrain(ctx, x, z, march);
    a.pack = nest ? nestState.get(nest) ?? null : null; // the retaliation leash's group (A.5); camps set their own
    a.retalBy = null;
    a.brain = brain ?? (def.brain ? BRAINS[def.brain] : null);
    if (tamed !== null) Object.assign(a, { team: tamed, thrall: { tamed }, tamed }); // systems/tamer.js: on a faction's side from the start
    match.addEntity(a);
    byId.set(a.id, a);
    dirty = true;
    match.broadcast({ t: 'alienadd', id: a.id, type: a.typeIndex, x: r1(x), y: r1(y), z: r1(z), nest, ...(tamed !== null && { m: tamed }) });
    a.brain?.init?.(a, brainEnv);
    return a;
  }

  /** Removes an alien from the world and the nest it belongs to. Returns false if it was already gone. */
  function drop(a) {
    if (!a.alive) return false;
    match.removeEntity(a);
    byId.delete(a.id);
    dirty = true;
    a.parent?.kids?.delete(a);
    const n = a.nest ? nestState.get(a.nest) : null;
    if (n) {
      n.members.delete(a);
      if (a === n.core || (!n.core && n.members.size === 0)) {
        n.alive = false; n.core = null;
        n.regrowAt = match.time + NEST_REGROW;
        match.broadcast({ t: 'nest', id: n.id, alive: false, regrowAt: r1(n.regrowAt) });
      }
    }
    return true;
  }

  function kill(a, killer = null, team = null) {
    if (!drop(a)) return;
    a.hp = 0;
    match.broadcast({ t: 'aliendel', id: a.id, by: killer?.id ?? null });
    a.brain?.onDeath?.(a, brainEnv);
    match.hook('onAlienKilled', a, killer ?? null, killer?.team ?? team ?? null);
  }
  const despawn = (a) => { if (drop(a)) match.broadcast({ t: 'aliendel', id: a.id, by: null }); };

  function hurt(a, dmg, attacker, weapon) {
    if (!a.alive || match.over || a.dormant) return;
    const def = a.def, ai = a.ai, t = match.time;
    if (def.front && attacker?.pos) {
      const dx = attacker.pos.x - a.pos.x, dz = attacker.pos.z - a.pos.z, l = Math.hypot(dx, dz);
      if (l > 1e-3 && (dx * -Math.sin(a.yaw) + dz * -Math.cos(a.yaw)) / l > def.frontDot) dmg *= def.front;
    }
    if (a.spare !== null && attacker && attacker.team === a.spare) a.spare = null;
    a.hp -= dmg;
    a.hurtUntil = t + S.hurtAnim;
    // Retaliation leash (A.5): a hit from beyond the leash brings the pack after the shooter (a kill too, before it leaves the pack).
    if (attacker?.role === 'soldier' && a.pack) retaliate(ctx, a, attacker, a.hp <= 0, retalStats);
    if (a.hp <= 0) {
      const team = attacker?.team ?? (typeof weapon === 'object' && weapon ? weapon.team : null);
      kill(a, attacker?.alive !== undefined ? attacker : null, Number.isInteger(team) ? team : null);
      return;
    }
    if (t - a.hitSent >= S.hitMsgEvery) sendHit(a); else a.hitPending = true;
    // Retaliate against a soldier who hit it, and call the nest.
    if (attacker?.alive && attacker.pos && attacker.role === 'soldier' && !cloaked(attacker) && ai.state !== 'return' && def.speed > 0) {
      const dx = attacker.pos.x - a.pos.x, dz = attacker.pos.z - a.pos.z;
      const reach = (a.aggro ?? def.aggro) * 1.6;
      if (dx * dx + dz * dz < reach * reach && (!ai.tp || ai.ts)) {
        ai.tp = attacker; ai.ts = null; ai.thinkAt = Math.min(ai.thinkAt, t + 0.05);
        ai.rescanAt = Math.max(ai.rescanAt || 0, t + 3);
      }
    }
    const n = a.nest ? nestState.get(a.nest) : null;
    if (!n || !attacker?.alive) return;
    const C = NESTS.call[n.kind];
    if (C && def.speed > 0) { callHelp(a, attacker); return; } // gated (N.5c): only mates near the fight, after a delay
    // The lair (old rule), or the Broodmother hurt: the whole pack within reach joins.
    const every = C?.every ?? B.alarmEvery, R = (C?.coreRadius ?? B.alarmRange) ** 2;
    if (t - n.alarmAt < every) return;
    n.alarmAt = t;
    for (const m of n.members) {
      if (m === a || m.def.speed <= 0 || m.ai.state === 'return' || (m.ai.tp || m.ai.ts)) continue;
      if ((m.pos.x - a.pos.x) ** 2 + (m.pos.z - a.pos.z) ** 2 > R) continue;
      if (attacker.role === 'soldier') { m.ai.tp = attacker; m.ai.thinkAt = Math.min(m.ai.thinkAt, t + 0.1 + rnd() * 0.3); m.ai.rescanAt = Math.max(m.ai.rescanAt || 0, t + (C ? C.hold : 3)); }
    }
  }

  // ---------------------------------------------------------------- the gated nest call for help (N.5c, DESIGN §17.12)

  /** Pack member a (hit or lured) calls for help: after the kind's delay, idle mates within its radius of a's position then. */
  function callHelp(a, by) {
    const n = a.nest ? nestState.get(a.nest) : null;
    const C = n ? NESTS.call[n.kind] : null;
    if (!C || !by?.alive || by.role !== 'soldier') return false;
    if (n.calls.some((c) => c.from === a)) return false; // one pending call per member
    n.calls.push({ from: a, by, at: match.time + C.delay, x: a.pos.x, z: a.pos.z });
    callStats.calls++;
    return true;
  }

  function runCalls(n) {
    const C = NESTS.call[n.kind], t = match.time;
    for (let i = n.calls.length - 1; i >= 0; i--) {
      const c = n.calls[i];
      if (t < c.at) continue;
      n.calls.splice(i, 1);
      if (!c.by.alive || cloaked(c.by)) continue;
      const x = c.from.alive ? c.from.pos.x : c.x, z = c.from.alive ? c.from.pos.z : c.z; // the fight position now
      const R2 = C.radius * C.radius;
      for (const m of n.members) {
        if (m === c.from || m.def.speed <= 0 || m.ai.state === 'return' || m.ai.tp || m.ai.ts) continue;
        if ((m.pos.x - x) ** 2 + (m.pos.z - z) ** 2 > R2) continue;
        m.ai.tp = c.by; m.ai.thinkAt = Math.min(m.ai.thinkAt, t + 0.1 + rnd() * 0.3); m.ai.rescanAt = t + C.hold; // short aggro: hold the call
        callStats.joined++;
      }
    }
  }

  /** A soldier inside a gated nest (its radius + enter): the whole pack wakes, as walking into a nest always did. */
  function enterWake(n) {
    const C = NESTS.call[n.kind], t = match.time;
    if (t - n.enterAt < C.every) return;
    const R = (n.radius ?? S.defaultNestRadius) + C.enter;
    let who = null, best = R * R;
    for (const q of match.players.values()) {
      if (!q.alive || q.role !== 'soldier' || cloaked(q)) continue;
      const d2 = (q.pos.x - n.x) ** 2 + (q.pos.z - n.z) ** 2;
      if (d2 < best) { best = d2; who = q; }
    }
    if (!who) return;
    n.enterAt = t;
    callStats.entered++;
    for (const m of n.members) {
      if (m.def.speed <= 0 || m.ai.state === 'return' || m.ai.tp || m.ai.ts) continue;
      m.ai.tp = who; m.ai.thinkAt = Math.min(m.ai.thinkAt, t + 0.1 + rnd() * 0.3); m.ai.rescanAt = t + C.hold;
    }
  }

  /** The aggro a nest member of type `type` uses (gated kinds: short, the Broodmother sees the nest's edge), or undefined. */
  function nestAggro(n, type) {
    if (!n) return undefined;
    if (type === 'broodmother') return NESTS.call[n.kind] ? (n.radius ?? S.defaultNestRadius) + NESTS.call[n.kind].enter : undefined;
    return NESTS.aggro[n.kind]?.[type];
  }

  /** The leash a hit on `a` is measured against (A.5): its own, or for a creature that cannot walk (the Broodmother) the pack's shortest. */
  function nestLeash(n, a) {
    if (a.def.leash > 0) return a.def.leash;
    let l = Infinity;
    for (const m of n.members) if (m.def.leash > 0 && m.def.leash < l) l = m.def.leash;
    return Number.isFinite(l) ? l : 0;
  }

  function sendHit(a) {
    a.hitSent = match.time; a.hitPending = false;
    match.broadcast({ t: 'alienhit', id: a.id, hp01: r2(Math.max(0, a.hp / a.maxHp)) });
  }

  // ---------------------------------------------------------------- attacks

  /** by: the creature's name, for the death recap (systems/report.js). */
  const damagePlayers = (v, dmg, by) => { v.bittenBy = by; return match.damagePlayer(v, dmg, null, 'alien'); };

  function atkEvent(a, kind, tx, ty, tz) {
    a.attackUntil = match.time + S.attackAnim;
    match.broadcast({ t: 'alienatk', id: a.id, kind, x: r1(a.pos.x), y: r1(a.pos.y + a.height * 0.6), z: r1(a.pos.z), tx: r1(tx), ty: r1(ty), tz: r1(tz) });
  }

  const eb = [0, 0, 0];
  /** An alien's blow or acid on a deployed wall (structMul applies, as to any structure) or decoy. */
  function hurtDeployed(e, dmg, structMul) {
    deployedStats[e.kind]++;
    match.damageEntity(e, e.kind === 'wall' ? dmg * structMul : dmg, null, null);
  }

  /** Performs the attack an alien's brain asked for (ai.want), when its cooldown is up. */
  function strike(a) {
    const ai = a.ai, def = a.def, t = match.time;
    const tp = ai.tp, ts = tp ? null : ai.ts, te = tp || ts ? null : ai.te;
    if (tp ? !tp.alive : ts ? (ts.hp <= 0 || match.structures.get(ts.id) !== ts) : !(te && deployedAlive(match, te))) return;
    if (te) deployedBody(te, a.pos.x, a.pos.z, eb);
    const tx = tp ? tp.pos.x : ts ? ts.x : eb[0], tz = tp ? tp.pos.z : ts ? ts.z : eb[1];
    const dx = tx - a.pos.x, dz = tz - a.pos.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    const jitter = 0.9 + rnd() * 0.2;
    if (def.melee) {
      const m = def.melee;
      const edge = d - a.radius - (tp ? 0.45 : ts ? structReach(ts.type) : eb[2]);
      if (edge > m.range + (tp || te ? 0.8 : ai.blocked ? 6.5 : 1.5)) return;
      ai.atkAt = t + m.cooldown * jitter;
      atkEvent(a, 'melee', tx, tp ? tp.pos.y + 1 : ts ? ts.y + 2 : te.pos.y, tz);
      if (tp) damagePlayers(tp, m.dmg * a.scale * (match.guard?.bite(tp, a.pos) ?? 1), a.def.name);
      else if (ts) match.damageStructure(ts, m.dmg * m.structMul * a.scale, null, 'vey');
      else hurtDeployed(te, m.dmg * a.scale, m.structMul);
    } else if (def.spit) {
      const sp = def.spit;
      if (d - a.radius > sp.range + 2) return;
      if (sp.settle && t - (a.moveAt ?? -1e9) < sp.settle) return; // ranged rule: it spits only after standing still (alien-brain stops it to spit)
      ai.atkAt = t + sp.cooldown * jitter;
      spit(a, sp, tp, ts, d, te);
    }
  }

  /** Launches an acid arc: flat speed sp.speed, flight time D / speed, vertical speed solved for gravity. */
  function spit(a, sp, tp, ts, d, te) {
    let tx, ty, tz;
    const T = Math.max(0.25, d / sp.speed);
    if (tp) {
      const lead = S.spitLead * T;
      tx = tp.pos.x + (tp.vel?.x ?? 0) * lead; tz = tp.pos.z + (tp.vel?.z ?? 0) * lead; ty = tp.pos.y + 0.9;
    } else if (ts) { tx = ts.x; tz = ts.z; ty = ts.y + 1.5; }
    else { tx = eb[0]; tz = eb[1]; ty = te.pos.y + (te.span ? 0 : 0.9); } // eb: strike() just worked it out
    const ox = a.pos.x, oy = a.pos.y + a.height * 0.8, oz = a.pos.z;
    // Aim error grows with distance.
    const err = (rnd() - 0.5) * 2 * S.spitSpread * d;
    const ex = tx - ox, ez = tz - oz, el = Math.hypot(ex, ez) || 1;
    tx += -ez / el * err; tz += ex / el * err;
    const hx = tx - ox, hz = tz - oz, flat = Math.hypot(hx, hz) || 1;
    const T2 = Math.max(0.25, flat / sp.speed);
    spits.push({
      x: ox, y: oy, z: oz,
      vx: hx / T2, vz: hz / T2, vy: (ty - oy + 0.5 * sp.gravity * T2 * T2) / T2,
      sp, scale: a.scale, life: S.spitLife, by: a.def.name,
    });
    atkEvent(a, 'spit', tx, ty, tz);
  }

  function explodeSpit(p, x, y, z) {
    const sp = p.sp;
    const R = sp.splash;
    for (const q of match.players.values()) {
      if (!q.alive) continue;
      const dx = q.pos.x - x, dz = q.pos.z - z;
      if (dx * dx + dz * dz > (R + 0.5) * (R + 0.5)) continue;
      const cy = Math.max(q.pos.y, Math.min(q.pos.y + 1.8, y));
      const dist = Math.max(0, Math.hypot(dx, cy - y, dz) - 0.45);
      if (dist >= R) continue;
      damagePlayers(q, sp.dmg * p.scale * (1 - 0.5 * dist / R), p.by);
    }
    for (const s of [...match.structures.values()]) {
      if (s.hp <= 0) continue;
      const dist = Math.max(0, Math.hypot(s.x - x, s.z - z) - structReach(s.type));
      if (dist >= R) continue;
      match.damageStructure(s, sp.dmg * sp.structMul * p.scale * (1 - 0.5 * dist / R), null, 'vey');
    }
    for (const e of [...match.entities.values()]) {
      if (!isDeployed(e)) continue;
      deployedBody(e, x, z, eb);
      const dist = Math.max(0, Math.hypot(eb[0] - x, eb[1] - z) - eb[2]);
      if (dist < R) hurtDeployed(e, sp.dmg * p.scale * (1 - 0.5 * dist / R), sp.structMul);
    }
  }

  function stepSpits(dt) {
    for (let i = spits.length - 1; i >= 0; i--) {
      const p = spits[i], sp = p.sp;
      const x0 = p.x, y0 = p.y, z0 = p.z;
      p.vy -= sp.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.life -= dt;
      let hit = false, hx = p.x, hy = p.y, hz = p.z;
      const ground = match.terrain.heightAt(p.x, p.z);
      if (p.y <= ground) { hit = true; hy = ground; }
      if (!hit) {
        const dx = p.x - x0, dy = p.y - y0, dz = p.z - z0, len = Math.hypot(dx, dy, dz);
        if (len > 1e-3) {
          const c = match.colliders.raycast(x0, y0, z0, dx / len, dy / len, dz / len, len);
          if (c) { hit = true; hx = x0 + dx / len * c.t; hy = y0 + dy / len * c.t; hz = z0 + dz / len * c.t; }
        }
      }
      if (!hit) {
        const hr = sp.hitRadius * sp.hitRadius;
        for (const q of match.players.values()) {
          if (!q.alive) continue;
          const dx = q.pos.x - p.x, dz = q.pos.z - p.z;
          if (dx * dx + dz * dz < hr && p.y > q.pos.y - 0.3 && p.y < q.pos.y + 2.2) { hit = true; break; }
        }
      }
      if (hit) { explodeSpit(p, hx, hy, hz); spits.splice(i, 1); }
      else if (p.life <= 0) spits.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- broodmothers

  function brood(a) {
    const b = a.def.brood, t = match.time;
    if (t < a.broodAt || !a.kids) return;
    a.broodAt = t + (a.ai.alert ? b.everyAlert : b.every);
    if (a.kids.size >= b.cap) return;
    const ang = rnd() * Math.PI * 2, r = a.radius + 1 + rnd() * b.spread;
    const kid = spawn(b.child, a.pos.x + Math.sin(ang) * r, a.pos.z + Math.cos(ang) * r, { nest: a.nest, threat: a.threat });
    kid.parent = a;
    kid.ai.hx = a.pos.x; kid.ai.hz = a.pos.z;
    a.kids.add(kid);
    atkEvent(a, 'brood', kid.pos.x, kid.pos.y + 0.5, kid.pos.z);   // the client shows the birth
    const n = a.nest ? nestState.get(a.nest) : null;
    if (n) { n.members.add(kid); toughen(n, kid); const ag = nestAggro(n, kid.type); if (ag !== undefined) kid.aggro = ag; }
    if (a.ai.tp) { kid.ai.tp = a.ai.tp; kid.ai.thinkAt = t + 0.1; }
  }

  // ---------------------------------------------------------------- nests

  /** A nest kind's pack toughness (NESTS.scale, N.5c) on a member just spawned. */
  function toughen(n, a) {
    const k = NESTS.scale?.[n.kind];
    if (!k) return;
    a.maxHp *= k.hp; a.hp = a.maxHp; a.scale *= k.dmg;
  }

  function fillNest(n, threat) {
    const have = {};
    for (const m of n.members) have[m.type] = (have[m.type] ?? 0) + 1;
    const scatter = (n.radius ?? S.defaultNestRadius) * S.nestScatter;
    for (const { type, count } of nestPack(n.kind, threat)) {
      for (let i = (have[type] ?? 0); i < count; i++) {
        let x = n.x, z = n.z;
        if (type !== 'broodmother') {
          const ang = rnd() * Math.PI * 2, r = 4 + rnd() * Math.max(1, scatter - 4);
          x += Math.sin(ang) * r; z += Math.cos(ang) * r;
        }
        const a = spawn(type, x, z, { nest: n.id, threat });
        a.ai.hx = n.x; a.ai.hz = n.z;
        if (a.def.perch?.[n.kind]) a.height = a.def.perch[n.kind];
        toughen(n, a);
        const ag = nestAggro(n, type);
        if (ag !== undefined) a.aggro = ag;
        if (a.alive) n.members.add(a);
        if (type === 'broodmother' && !n.core) n.core = a;
      }
    }
    n.alive = true;
  }

  /** Picks up nests in match.map.nests (also ones added after the match was built). */
  function syncNests() {
    const nests = match.map.nests;
    if (!nests || nests === seenNests) return;
    seenNests = nests;
    for (const d of nests) {
      if (nestState.has(d.id)) continue;
      const n = { id: d.id, kind: d.kind, x: d.x, z: d.z, radius: d.radius, side: d.side ?? null, members: new Set(), core: null, alive: false, regrowAt: null, alarmAt: -9, calls: [], enterAt: -9,
        retal: null, retalRules: RETALIATE, leashOf: (a) => nestLeash(n, a) };
      nestState.set(n.id, n);
      fillNest(n, match.threat ?? 1);
    }
  }

  function regrow() {
    const t = match.time;
    for (const n of nestState.values()) {
      if (n.alive || n.regrowAt === null || t < n.regrowAt) continue;
      n.regrowAt = null;
      fillNest(n, match.threat ?? 1);
      match.broadcast({ t: 'nest', id: n.id, alive: true, regrowAt: null });
    }
  }

  // ---------------------------------------------------------------- the API

  const brainEnv = { match, rnd, spawn, despawn: (a) => despawn(a), atkEvent };

  /** The generic per-tick step; frozen = only move (with ai.moving off the alien slows to a stop). */
  function step(a, dt, frozen = false) {
    const ai = a.ai;
    if ((a.stunUntil ?? 0) > match.time) { ai.moving = false; ai.want = false; frozen = true; } // stunned (systems/melee.js): no moving, no attacking
    if (!frozen && match.time >= ai.thinkAt) think(ctx, a);
    if (a.def.speed > 0) move(ctx, a, dt);
    if (a.vel.x * a.vel.x + a.vel.z * a.vel.z > COMBAT.movingSpeed * COMBAT.movingSpeed) a.moveAt = match.time;
    if (!frozen && ai.want && match.time >= ai.atkAt) strike(a);
    if (a.hitPending && match.time - a.hitSent >= S.hitMsgEvery) sendHit(a);
    if (a.def.brood) brood(a);
  }


  match.aliens = {
    spawn, list: () => { list(); return wild; }, all: () => list(), // all: the compelled and tamed ones too
    refresh() { dirty = true; }, byId: (id) => byId.get(id) ?? null, kill: (a, killer = null) => kill(a, killer), despawn,
    nests: () => [...nestState.values()].map((n) => ({ id: n.id, kind: n.kind, alive: n.alive, regrowAt: n.regrowAt })),
    /** The nest an alien belongs to: { id, kind, x, z, radius, side, core (the Broodmother or null), members (live Set, read-only) } or null. */
    nestOf: (a) => (a?.nest ? nestState.get(a.nest) ?? null : null),
    nestById: (id) => nestState.get(id) ?? null,
    callHelp, callStats, retalStats, deployedStats,
    /** Is alien a chasing a shooter past its leash right now (A.5 retaliation)? The camps system skips its leash and evade then. */
    retaliating: (a) => !!retaliating(ctx, a),
    get count() { return byId.size; },
  };
  syncNests();

  const animOf = (a, t) => (a.hurtUntil > t ? 3 : a.attackUntil > t ? 2 : (a.vel.x * a.vel.x + a.vel.z * a.vel.z > 1 ? 1 : 0));

  return {
    id: 'aliens',
    observe: true, // spectators see it (index.js)

    tick(dt) {
      if (match.over) return;
      syncNests();
      if (nestState.size) {
        regrow();
        for (const n of nestState.values()) {
          if (!NESTS.call[n.kind]) continue;
          if (n.calls.length) runCalls(n);
          if (n.alive) enterWake(n);
        }
      }
      if (!byId.size && !spits.length) return;
      const t = match.time;
      ctx.fieldBuilds = 0;
      const all = list();
      for (let i = 0; i < all.length; i++) {
        const a = all[i];
        if (!a.alive) continue;
        if (a.brain) a.brain.update(a, dt, brainEnv, step); else step(a, dt);
      }
      if (spits.length) stepSpits(dt);
    },

    welcome() {
      if (!byId.size && !nestState.size) return undefined;
      return {
        types: ALIEN_TYPES,
        aliens: list().map((a) => [a.id, a.typeIndex, r1(a.pos.x), r1(a.pos.y), r1(a.pos.z), r2(a.yaw), r2(a.hp / a.maxHp), a.dormant ? 1 : 0, a.tamed ?? null]),
        nests: [...nestState.values()].map((n) => ({ id: n.id, x: n.x, z: n.z, kind: n.kind, alive: n.alive })),
      };
    },

    snapshot(p) {
      if (!byId.size) return undefined;
      const all = list(), t = match.time;
      const everyone = !p?.pos || p.role === 'commander', at = everyone ? null : match.viewPos(p);
      const R2 = S.snapshotRange * S.snapshotRange;
      const out = [];
      for (let i = 0; i < all.length; i++) {
        const a = all[i];
        if (!everyone && (a.pos.x - at.x) ** 2 + (a.pos.z - at.z) ** 2 > R2) continue;
        out.push([a.num, r1(a.pos.x), r1(a.pos.y), r1(a.pos.z), r2(a.yaw), animOf(a, t)]);
      }
      return { a: out };
    },
  };
}
