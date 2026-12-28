// What a fight looks like on the real skeletons: every melee move on every body, seen from outside and in first person, keeps to the joints a real arm has.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { body, view, play } from './helpers/soldier-rig.js';
import { SOLVED_FROM } from '../client/src/blade-arms-data.js';
import { poseHash } from '../client/src/blade-pose.js';
import { HANDLE, KIND_OF, WEAPON_SIZE } from '../client/src/arsenal-data.js';
import { RANGE, summary } from '../tools/swing-metrics.mjs';
import { UNIT_TIERS } from '../shared/game/units-data.js';

const T0 = 0.5, BODIES = ['terran', 'graven', 'lumen', 'kestrel'].flatMap((race) => ['male', 'female'].map((sex) => ({ race, sex })));
const V = (...a) => new THREE.Vector3(...a), at = (o) => o.getWorldPosition(V());
const chain = (U, n = 3) => Array.from({ length: n }, (_, i) => [T0 + U.swings.light.interval * i, 'swing', 'light', U.swings.light.windup]);
/** [name, calls, seconds] of everything a soldier of this unit does with the weapon. */
const shots = (U) => [
  ['chain', chain(U), T0 + U.swings.light.interval * 2 + 0.9],
  ...['heavy', 'lunge'].map((k) => [k, [[T0, 'swing', k, U.swings[k].windup]], T0 + U.swings[k].windup + 0.9]),
  ['cast', [[T0, 'swing', 'x', 0.6]], 2], ['guard', [[T0, 'guard', true], [0.8, 'hit', 0.12], [1.2, 'guard', false]], 1.9], ['stagger', [[T0, 'stagger', 0.9]], 1.9],
];

test('the joints were worked out from the poses as they are now', () => {
  assert.equal(SOLVED_FROM, poseHash(), 'poses changed: run `node tools/blade-solve.mjs`');
});

test('no body bends a wrist or rolls a forearm further than an arm can, or flips it from one frame to the next', async () => {
  for (const who of BODIES) for (const U of UNIT_TIERS) for (const side of ['body', 'fp']) {
    const c = await (side === 'body' ? body : view)(U.weapon, who);
    for (const [id, moves, t] of shots(U)) {
      const name = `${who.race} ${who.sex} ${U.look} ${id} ${side}`, log = play(c, { set: U.look, moves, t });
      for (const row of summary(name, log)) assert.equal(row.over, 0, `${row.id}: ${JSON.stringify(row)} leaves ${JSON.stringify(RANGE)}`);
      for (const k of ['r', 'l']) log.forEach((r, i) => {
        const a = r[k], b = log[i - 1]?.[k]; if (!a || !b || r.t < T0) return;
        for (const n of ['flex', 'radial', 'roll']) assert.ok(Math.abs(a[n] - b[n]) < 32, `${name} ${k} at ${r.t.toFixed(2)} s: ${n} jumps from ${b[n].toFixed(0)} to ${a[n].toFixed(0)}`);
        if (side === 'body' && k === 'r') assert.ok(Math.abs(a.skin) < 12, `${name}: the sleeve is wrung ${a.skin.toFixed(0)} degrees`);
      });
    }
  }
});

test('the blade is near its fastest when the blow falls, on every swing seen from outside', async () => {
  for (const U of UNIT_TIERS) for (const kind of ['light', 'second', 'heavy']) {
    const c = await body(U.weapon), S = U.swings, K = S[kind] || S.light, from = kind === 'second' ? T0 + S.light.interval : T0, blow = from + K.windup, dt = 1 / 240;
    const log = play(c, { set: U.look, moves: kind === 'heavy' ? [[T0, 'swing', 'heavy', K.windup]] : chain(U, 2), t: blow + 0.15 }, dt);
    const speed = log.slice(1).map((r, i) => ({ t: r.t - blow, v: Math.hypot(...r.tip.map((x, k) => x - log[i].tip[k])) / dt })).filter((x) => x.t > -K.windup * 0.5);
    const top = Math.max(...speed.map((x) => x.v)), then = speed.reduce((a, b) => (Math.abs(b.t) < Math.abs(a.t) ? b : a)).v;
    assert.ok(then > 0.74 * top, `${U.look} ${kind}: ${then.toFixed(1)} of ${top.toFixed(1)} m/s`);
    assert.ok(top > 8 && top < 34, `${U.look} ${kind}: ${top.toFixed(1)} m/s`);
  }
});

/** How far a bone is from the line of the weapon's handle, in the rig's own metres (a graven is drawn larger, his weapon with him). */
const fromHandle = (gun, bone) => { const p = gun.worldToLocal(at(bone)); return Math.hypot(p.x, p.y) / bone.getWorldScale(V()).x; };

test('the fingers close round the handle, however it lies in the fist', async () => {
  // on a handle that slants far across the palm the outer two reach for its ends
  for (const who of BODIES) for (const U of UNIT_TIERS) {
    const c = await body(U.weapon, who), near = HANDLE[KIND_OF[U.weapon]] * WEAPON_SIZE + 0.018;
    for (const [id, moves, t] of shots(U)) play(c, { set: U.look, moves, t, each: (r) => {
      if (r.t < T0) return;
      for (const f of ['index', 'middle', 'ring', 'pinky']) { const d = fromHandle(c.weaponRig, c.q.bones.get(`${f}_03_r`)); assert.ok(d < near + (f === 'pinky' ? 0.016 : f === 'index' ? 0.006 : 0), `${who.race} ${U.look} ${id} at ${r.t.toFixed(2)} s: the ${f} finger stands ${(d * 100).toFixed(1)} cm off`); }
    } });
  }
});

test('a maul stays in both hands and out of the thighs', async () => {
  const U = UNIT_TIERS.find((u) => u.look === 'heavy'), leg = (c, s) => new THREE.Line3(at(c.q.bones.get(`thigh_${s}`)), at(c.q.bones.get(`calf_${s}`)));
  for (const who of BODIES) {
    const c = await body(U.weapon, who), size = c.q.bones.get('hand_r').getWorldScale(V()).x;
    for (const [id, moves, t] of shots(U)) play(c, { set: U.look, moves, t, each: (r) => {
      if (r.t < T0) return;
      const where = `${who.race} ${who.sex} ${id} at ${r.t.toFixed(2)} s`;
      if (id !== 'guard') { const d = fromHandle(c.weaponRig, c.q.bones.get('middle_03_l')); assert.ok(d < 0.047, `${where}: the left hand is ${(d * 100).toFixed(1)} cm off the haft`); }
      for (const s of ['l', 'r']) for (let z = -0.8; z <= 0.2; z += 0.05) {
        const p = c.weaponRig.localToWorld(V(0, 0, z * size)), d = leg(c, s).closestPointToPoint(p, true, V()).distanceTo(p) / size;
        assert.ok(d > 0.15, `${where}: the haft is ${(d * 100).toFixed(1)} cm from the middle of the ${s} thigh`);
      }
    } });
  }
});

test('in first person the arms stay on the weapon however the player runs, jumps and turns', async () => {
  // measured in the camera's own axes, where a moving soldier must look exactly like one who stands
  const guns = ['rifle', 'pistol'].map((weapon) => ({ weapon, look: null })), ways = [[0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]], step = 12 / 30;
  for (const who of BODIES) for (const U of [...UNIT_TIERS, ...guns]) {
    const vm = await view(U.weapon, who), eye = vm.camera; vm.setFight(U.look);
    const joints = () => { eye.updateMatrixWorld(true); return Object.values(vm.arms.hands()).flatMap((H) => H.bones.map((b) => eye.worldToLocal(at(b)))); };
    // no time passes between the pictures, so the weapon itself stands still and only the camera goes on
    for (let i = 0; i < 30; i++) vm.update(1 / 30, 0, true);
    vm.update(0, 0, true); const still = joints();
    for (const way of ways) for (const turn of [0, 0.3]) {
      eye.position.addScaledVector(V(...way), step); eye.rotation.y += turn; vm.update(0, 0, true);
      joints().forEach((p, i) => { const d = p.distanceTo(still[i]); assert.ok(d < 0.002, `${who.race} ${who.sex} ${U.weapon} moving ${way} turning ${turn}: joint ${i} is ${(d * 100).toFixed(1)} cm out of place`); });
    }
  }
});
