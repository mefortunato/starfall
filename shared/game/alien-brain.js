// The Vey's brain: what an alien decides (think, every 0.25-0.45 s, staggered) and how it moves
// (move, every tick). Pure of side effects on the match except through the context `c` the aliens
// system passes in: { match, rnd, cloaked(p), melee-free: attacks are performed by the system when
// ai.want is set }. All numbers are in aliens-data.js.
//
// States: 'idle' (guard and roam near home, or march to a raid point), 'chase' (target noticed:
// close in, or for a ranged alien hold its distance), 'return' (dragged too far from home: walk
// back and heal, ignoring everything until there).
//
// Targets are soldiers (alive, not cloaked) and structures of either team, nearest first (a
// structure counts as B.structPenalty × farther). Far away the alien follows a nav flow field
// (match.nav, as team ALIEN_TEAM: every structure is an enemy one); closer than B.directRange, or
// when the field has no route, it steers straight at the target and the colliders slide it around.
//
// Yaw follows the soldiers' convention: forward = (-sin yaw, -cos yaw).

import { STRUCTURES } from './data.js';
import { ALIEN_TEAM, BRAIN as B } from './aliens-data.js';

const SOLDIER_RADIUS = 0.45;
const reachCache = new Map();

/** Radius of a structure type's body as seen from outside (the big half-extent of its biggest solid). */
export function structReach(type) {
  let r = reachCache.get(type);
  if (r === undefined) {
    r = 0;
    for (const s of STRUCTURES[type].solids) r = Math.max(r, s.kind === 'cyl' ? s.r : Math.max(s.hx, s.hz));
    reachCache.set(type, r);
  }
  return r;
}

const between = (rnd, [lo, hi]) => lo + (hi - lo) * rnd();
const angleDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; else if (d < -Math.PI) d += Math.PI * 2; return d; };

/** A new brain record for an alien that guards (hx, hz). */
export function newBrain(c, hx, hz, march = null) {
  return {
    state: 'idle', thinkAt: c.match.time + c.rnd() * B.thinkMax, lastThink: c.match.time, rescanAt: 0,
    hx, hz, march,
    tp: null, ts: null,            // current target: a soldier or a structure
    wx: hx, wz: hz, moving: false, speedMul: 1, face: null,
    roamAt: 0, want: false, atkAt: c.match.time + 0.5 + c.rnd(), blocked: false, lpx: hx, lpz: hz,
    strafe: 1, strafeAt: 0, alert: false,
  };
}

/** True while the alien's current target is still valid. */
export function targetValid(c, ai) {
  if (ai.tp) {
    const q = ai.tp;
    if (!q.alive || c.cloaked(q)) { ai.tp = null; return false; }
    return true;
  }
  if (ai.ts) {
    const s = ai.ts;
    if (s.hp <= 0 || c.match.structures.get(s.id) !== s) { ai.ts = null; return false; }
    return true;
  }
  return false;
}

/** Edge distance and position of the current target: fills out = [tx, tz, tr] and returns nothing. */
function targetBody(ai, out) {
  if (ai.tp) { out[0] = ai.tp.pos.x; out[1] = ai.tp.pos.z; out[2] = SOLDIER_RADIUS; } else { out[0] = ai.ts.x; out[1] = ai.ts.z; out[2] = structReach(ai.ts.type); }
}
const tb = [0, 0, 0];

/** Looks for the nearest target within aggro of the alien and within the leash of home. Sets ai.tp / ai.ts. */
function scan(c, a) {
  const m = c.match, ai = a.ai, def = a.def;
  const ax = a.pos.x, az = a.pos.z;
  let best = Infinity, bp = null, bs = null, nearSoldier2 = Infinity;
  const aggro = a.aggro ?? def.aggro; // a.aggro: set by a system that tunes it per alien (camps, N.5)
  const leash2 = def.leash > 0 ? (def.leash - 5) * (def.leash - 5) : Infinity;
  for (const q of m.players.values()) {
    if (!q.alive || q.role !== 'soldier') continue;
    const dx = q.pos.x - ax, dz = q.pos.z - az;
    const d2 = dx * dx + dz * dz;
    if (d2 < nearSoldier2) nearSoldier2 = d2;
    if (d2 >= best || (aggro + SOLDIER_RADIUS) * (aggro + SOLDIER_RADIUS) <= d2 || c.cloaked(q)) continue;
    if (def.leash > 0 && (q.pos.x - ai.hx) ** 2 + (q.pos.z - ai.hz) ** 2 > leash2) continue;
    best = d2; bp = q; bs = null;
  }
  const pen = B.structPenalty * B.structPenalty;
  for (const s of m.structures.values()) {
    if (s.hp <= 0) continue;
    const reach = structReach(s.type);
    const dx = s.x - ax, dz = s.z - az;
    const d2 = dx * dx + dz * dz;
    const lim = aggro + reach;
    if (d2 >= lim * lim) continue;
    const e = Math.max(0, Math.sqrt(d2) - reach);
    const score = e * e * pen;
    if (score >= best) continue;
    if (def.leash > 0 && (s.x - ai.hx) ** 2 + (s.z - ai.hz) ** 2 > leash2) continue;
    best = score; bs = s; bp = null;
  }
  ai.nearSoldier2 = nearSoldier2;
  if (bp || bs) { ai.tp = bp; ai.ts = bs; } else { ai.tp = null; ai.ts = null; }
}

/** Sets the waypoint (ai.wx, ai.wz) towards (tx, tz): a flow field when far, straight when near. */
function steer(c, a, tx, tz, structure) {
  const ai = a.ai, m = c.match;
  const dx = tx - a.pos.x, dz = tz - a.pos.z;
  ai.wx = tx; ai.wz = tz;
  if (dx * dx + dz * dz <= B.directRange * B.directRange || !m.nav) return;
  let goal;
  if (structure) goal = { kind: 'structure', id: structure.id };
  else {
    const s = B.navSnap;
    goal = { kind: 'point', x: Math.round(tx / s) * s, z: Math.round(tz / s) * s };
  }
  // At most B.fieldsPerTick flow fields are (re)built per tick across all aliens; others use a stale one or steer straight.
  const key = structure ? `${ALIEN_TEAM}:s${structure.id}` : `${ALIEN_TEAM}:p${m.nav.cellOf(goal.x, goal.z)}`;
  const old = m.nav.fields.get(key);
  const fresh = old && (old.version === m.nav.version || m.time - old.built < 1.5);
  if (!fresh && c.fieldBuilds >= B.fieldsPerTick && !old) return;
  if (!fresh) c.fieldBuilds++;
  const f = m.nav.field(ALIEN_TEAM, goal, m.time);
  const nx = m.nav.next(f, a.pos.x, a.pos.z);
  if (nx) { ai.wx = nx.x; ai.wz = nx.z; }
}

function heal(c, a, dt) {
  if (a.hp >= a.maxHp) return;
  a.hp = Math.min(a.maxHp, a.hp + a.maxHp * B.returnHeal * dt);
  a.hitPending = true;
}

/** One decision. Called when time >= ai.thinkAt; sets the movement goal and whether to attack. */
export function think(c, a) {
  const m = c.match, ai = a.ai, def = a.def, t = m.time;
  const dt = Math.min(2, t - ai.lastThink);
  ai.lastThink = t;
  let interval = B.thinkMin + c.rnd() * (B.thinkMax - B.thinkMin);
  ai.want = false;

  // Stuck detection (pressing against a structure): little progress since the last decision.
  const mx = a.pos.x - ai.lpx, mz = a.pos.z - ai.lpz;
  ai.lpx = a.pos.x; ai.lpz = a.pos.z;
  ai.blocked = ai.moving && def.speed > 0 && mx * mx + mz * mz < (def.speed * dt * 0.12) ** 2;

  if (def.speed <= 0) { // a nest core: only watches
    scan(c, a);
    ai.alert = !!(ai.tp || ai.ts);
    ai.thinkAt = t + (ai.nearSoldier2 > B.farRange * B.farRange && !ai.alert ? B.thinkFar : interval);
    return;
  }

  const hd2 = (a.pos.x - ai.hx) ** 2 + (a.pos.z - ai.hz) ** 2;

  if (ai.state === 'return') {
    heal(c, a, dt);
    if (hd2 < B.returnArrive * B.returnArrive) { ai.state = 'idle'; ai.moving = false; }
    else { steer(c, a, ai.hx, ai.hz, null); ai.moving = true; ai.speedMul = 1; ai.face = null; ai.thinkAt = t + interval; return; }
  }

  // Lured (systems/lure.js, N.5c): for the hold the caster is the target, whoever else is nearer.
  const lure = a.lure;
  if (lure && t < lure.until && lure.by?.alive && !c.cloaked(lure.by)) { ai.tp = lure.by; ai.ts = null; ai.rescanAt = Math.max(ai.rescanAt, t + 0.5); }

  // Keep or find a target. A held target is re-checked for something nearer once a second.
  const had = targetValid(c, ai);
  if (!had || t >= ai.rescanAt) { scan(c, a); ai.rescanAt = t + 1; }
  if (!ai.tp && !ai.ts) {
    // No target: guard, or head for the march point.
    ai.state = 'idle';
    ai.face = null;
    if (ai.march) {
      steer(c, a, ai.march.x, ai.march.z, null);
      ai.moving = true; ai.speedMul = 1;
      if ((a.pos.x - ai.march.x) ** 2 + (a.pos.z - ai.march.z) ** 2 < B.marchArrive * B.marchArrive) { ai.hx = ai.march.x; ai.hz = ai.march.z; ai.march = null; }
    } else if (def.leash > 0 && hd2 > B.returnArrive * B.returnArrive * 4) {
      ai.state = 'return';
      steer(c, a, ai.hx, ai.hz, null); ai.moving = true; ai.speedMul = 1;
    } else {
      heal(c, a, dt);
      if (t >= ai.roamAt) {
        const ang = c.rnd() * Math.PI * 2, r = c.rnd() * B.guardRadius;
        ai.wx = ai.hx + Math.sin(ang) * r; ai.wz = ai.hz + Math.cos(ang) * r;
        ai.moving = true; ai.speedMul = B.roamSpeed;
        ai.roamAt = t + between(c.rnd, B.roamEvery);
      } else if (ai.moving && (ai.wx - a.pos.x) ** 2 + (ai.wz - a.pos.z) ** 2 < 1) ai.moving = false;
      if (ai.nearSoldier2 > B.farRange * B.farRange) interval = B.thinkFar;
    }
    ai.thinkAt = t + interval;
    return;
  }

  // Leash: dragged too far from home (raiders without a nest guard where they arrived: leash is from there).
  if (def.leash > 0 && !ai.march && hd2 > def.leash * def.leash) {
    ai.tp = null; ai.ts = null; ai.state = 'return';
    steer(c, a, ai.hx, ai.hz, null); ai.moving = true; ai.speedMul = 1; ai.face = null;
    ai.thinkAt = t + interval;
    return;
  }

  ai.state = 'chase';
  targetBody(ai, tb);
  const dx = tb[0] - a.pos.x, dz = tb[1] - a.pos.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  const edge = d - a.radius - tb[2];
  ai.face = Math.atan2(-dx, -dz);
  const sp = def.spit;
  if (!sp) {
    // Melee: close in, strike when in reach (pressing against a structure counts as in reach).
    const reach = def.melee.range + (ai.ts ? (ai.blocked ? 6 : 1) : 0.3);
    if (edge <= reach) { ai.moving = false; ai.want = true; }
    else { steer(c, a, tb[0], tb[1], ai.ts); ai.moving = true; ai.speedMul = 1; }
  } else {
    const from = c.eye(a), to = ai.tp ? [ai.tp.pos.x, ai.tp.pos.y + 1, ai.tp.pos.z] : [ai.ts.x, ai.ts.y + 2, ai.ts.z];
    const los = edge <= sp.range && m.los(from, to, ai.ts ? ai.ts.id : null);
    if (edge < sp.keepMin && ai.tp) {
      // Too close: back off straight away from it.
      const l = d || 1;
      ai.wx = a.pos.x - dx / l * 12; ai.wz = a.pos.z - dz / l * 12; ai.moving = true; ai.speedMul = 1;
      ai.want = los;
    } else if (edge > sp.keepMax || !los) {
      steer(c, a, tb[0], tb[1], ai.ts); ai.moving = true; ai.speedMul = 1;
    } else {
      // In the sweet spot: strafe, then stand still for the settle time before each spit (ranged rule, DESIGN §17.2).
      if (t >= ai.strafeAt) { ai.strafe = c.rnd() < 0.5 ? -1 : 1; ai.strafeAt = t + between(c.rnd, B.strafeEvery); }
      const l = d || 1;
      ai.wx = a.pos.x + (-dz / l) * ai.strafe * 8; ai.wz = a.pos.z + (dx / l) * ai.strafe * 8;
      ai.moving = t < ai.atkAt - (sp.settle ?? 0) - B.settleLead; ai.speedMul = 0.5;
      ai.want = true;
    }
  }
  ai.thinkAt = t + interval;
}

/** Moves the alien one tick towards its waypoint and turns it. */
export function move(c, a, dt) {
  const m = c.match, ai = a.ai, def = a.def, vel = a.vel, pos = a.pos;
  let wx = 0, wz = 0;
  if (ai.moving) {
    const dx = ai.wx - pos.x, dz = ai.wz - pos.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d > 0.6) { wx = dx / d; wz = dz / d; }
  }
  const sp = def.speed * ai.speedMul;
  const k = 1 - Math.exp(-B.accel * dt);
  vel.x += (wx * sp - vel.x) * k;
  vel.z += (wz * sp - vel.z) * k;
  const v2 = vel.x * vel.x + vel.z * vel.z;
  if (v2 > 0.0025) {
    const px = pos.x, pz = pos.z;
    pos.x += vel.x * dt; pos.z += vel.z * dt;
    const max = m.map.radius - B.arenaMargin, r2 = pos.x * pos.x + pos.z * pos.z;
    if (r2 > max * max) { const s = max / Math.sqrt(r2); pos.x *= s; pos.z *= s; }
    pos.y = m.terrain.heightAt(pos.x, pos.z);
    if (m.colliders.resolve(pos, a.body, px, pz)) pos.y = m.terrain.heightAt(pos.x, pos.z);
  }
  // Turn: towards the target when attacking or chasing close, else the way it walks.
  let want = null;
  if (ai.face !== null && (ai.want || !ai.moving)) want = ai.face;
  else if (v2 > 1) want = Math.atan2(-vel.x, -vel.z);
  else if (ai.face !== null) want = ai.face;
  if (want !== null) a.yaw += angleDiff(a.yaw, want) * Math.min(1, B.turn * dt);
}
