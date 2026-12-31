// The Hive Tyrant (P2.6): the boss of the centre lair. A per-type brain the aliens system dispatches to
// (see BRAINS in systems/aliens.js): `init` when it spawns, `update` instead of the generic per-tick
// step, `onDeath` when it dies. All numbers are in aliens-data.js (TYRANT).
//
//   Dormant: until match.threat >= TYRANT.wakeThreat it does not move, think, or take damage (and is not
//     targetable, so turrets leave it alone). Waking sets its hp and damage from the threat at that
//     moment, sends an alert and makes it targetable.
//   Awake: the generic brain picks the nearest threat and chases it (melee). On top: a ground slam
//     (telegraphed wind-up, then match.blast around the Tyrant with knock-back; `alienatk` 'slam'),
//     Skitters summoned now and then while it fights (`alienatk` 'summon'), and an enrage at low hp
//     (faster, quicker attacks, harder hits, bigger summons).
//   Death: an alert and one guaranteed Tier 4 item crate at the body (match.inventory), on top of the
//     normal onAlienKilled hook (XP). A Tyrant regrown by the lair after that is removed again, so the
//     boss and its loot happen once per match.

import { mulberry32 } from '../terrain.js';
import { ALIEN_TEAM, TYRANT as T } from './aliens-data.js';
import { rollItem } from './items.js';
import { deployedBody, structReach } from './alien-brain.js';

const SOLDIER_RADIUS = 0.45;
const db = [0, 0, 0];

/** Per-match boss state, kept on the match (so a second Tyrant knows the first one died). */
const stateOf = (match) => (match.tyrantState ??= { slain: false });

function init(a, env) {
  const { match } = env;
  if (stateOf(match).slain) { env.despawn(a); return; }
  a.dormant = true;
  a.targetable = false;
  a.kids = new Set();
  a.tyrant = { slamAt: -1, slamReady: 0, summonAt: 0, enraged: false };
}

function wake(a, env) {
  const { match } = env;
  const th = Math.max(T.wakeThreat, match.threat ?? 1);
  const scale = 1 + T.threatScale * (th - 1);
  a.dormant = false;
  a.targetable = true;
  a.threat = th;
  a.scale = scale;
  a.maxHp = a.def.hp * scale;
  a.hp = a.maxHp;
  a.tyrant.summonAt = match.time + T.summon.every * 0.5;
  a.tyrant.slamReady = match.time + 2;
  a.ai.thinkAt = match.time;
  match.broadcast({ t: 'alienwake', id: a.id });
  match.broadcast({ t: 'alert', m: T.wakeMsg, x: Math.round(a.pos.x), z: Math.round(a.pos.z) });
}

function enrage(a) {
  const e = T.enrage, m = a.def.melee;
  a.tyrant.enraged = true;
  a.def = { ...a.def, speed: a.def.speed * e.speedMul, melee: { ...m, cooldown: m.cooldown * e.cooldownMul } };
  a.scale *= e.damageMul;
}

/** Edge distance to the Tyrant's current target, or null when it has none. */
function targetEdge(a) {
  const ai = a.ai;
  if (ai.tp?.alive) return Math.hypot(ai.tp.pos.x - a.pos.x, ai.tp.pos.z - a.pos.z) - a.radius - SOLDIER_RADIUS;
  if (ai.ts && ai.ts.hp > 0) return Math.hypot(ai.ts.x - a.pos.x, ai.ts.z - a.pos.z) - a.radius - structReach(ai.ts.type);
  if (ai.te?.alive) { deployedBody(ai.te, a.pos.x, a.pos.z, db); return Math.hypot(db[0] - a.pos.x, db[1] - a.pos.z) - a.radius - db[2]; }
  return null;
}

function slam(a, env) {
  const { match } = env, s = T.slam;
  const k = a.tyrant.enraged ? T.enrage.cooldownMul : 1;
  a.tyrant.slamAt = -1;
  a.tyrant.slamReady = match.time + s.cooldown * k;
  env.atkEvent(a, 'slam', a.pos.x, a.pos.y, a.pos.z);
  match.blast([a.pos.x, a.pos.y + 0.3, a.pos.z], { dmg: s.dmg * a.scale, splash: s.splash, structMul: s.structMul }, { team: ALIEN_TEAM, owner: null, weapon: 'alien' });
}

function summon(a, env) {
  const { match, rnd } = env, s = T.summon, t = match.time;
  const k = a.tyrant.enraged ? T.enrage.summonMul : 1;
  a.tyrant.summonAt = t + s.every * k;
  const n = Math.min(s.count + (a.tyrant.enraged ? 1 : 0), s.cap - a.kids.size);
  if (n <= 0) return;
  for (let i = 0; i < n; i++) {
    const ang = rnd() * Math.PI * 2, r = a.radius + 1 + rnd() * s.spread;
    const kid = env.spawn(s.child, a.pos.x + Math.sin(ang) * r, a.pos.z + Math.cos(ang) * r, { nest: a.nest, threat: a.threat });
    kid.parent = a;
    kid.ai.hx = a.ai.hx; kid.ai.hz = a.ai.hz;
    a.kids.add(kid);
    if (kid.alive && kid.pack) kid.pack.members.add(kid);
    if (a.ai.tp) { kid.ai.tp = a.ai.tp; kid.ai.thinkAt = t + 0.1; kid.ai.rescanAt = t + 3; }
  }
  env.atkEvent(a, 'summon', a.pos.x, a.pos.y, a.pos.z);
}

/** One tick. `step(a, dt, frozen)` is the generic think/move/strike; frozen = stand still (move only). */
function update(a, dt, env, step) {
  const { match } = env, t = match.time, ts = a.tyrant;
  if (a.dormant) {
    if ((match.threat ?? 1) < T.wakeThreat) return;
    wake(a, env);
  }
  if (!ts.enraged && a.hp < a.maxHp * T.enrage.hpFrac) enrage(a);
  if (ts.slamAt >= 0) {            // winding up: stands still, then lands the slam
    a.ai.moving = false; a.ai.want = false;
    step(a, dt, true);
    if (t >= ts.slamAt) slam(a, env);
    return;
  }
  step(a, dt, false);
  const edge = targetEdge(a);
  if (edge === null) return;
  if (t >= ts.summonAt) summon(a, env);
  if (t >= ts.slamReady && edge <= T.slam.trigger) {
    ts.slamAt = t + T.slam.windup;
    a.attackUntil = ts.slamAt;     // the 'attack' animation shows during the wind-up
    a.ai.moving = false; a.ai.want = false;
  }
}

function onDeath(a, env) {
  const { match } = env;
  stateOf(match).slain = true;
  match.broadcast({ t: 'alert', m: T.deathMsg, x: Math.round(a.pos.x), z: Math.round(a.pos.z) });
  const inv = match.inventory;
  if (!inv) return;
  const rng = mulberry32((match.seed ^ T.loot.seedXor) >>> 0);
  const item = inv.newItem(rollItem(rng, { tier: T.loot.tier }));
  inv.spawnCrate({ x: a.pos.x, z: a.pos.z, items: [item], kind: 'crate', ttl: T.loot.ttl });
}

export default { init, update, onDeath };
