// The authored blade moves (client/src/blade-moves.js): on time, edge first, alternating, and back to the stance.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BladeLayer, bladeSet } from '../client/src/blade-moves.js';
import { BLADE_SETS, BLADE_MOTION } from '../client/src/blade-moves-data.js';
import { UNIT_TIERS } from '../shared/game/units-data.js';

const DT = 1 / 60, SIDES = ['body', 'view'];
const run = (L, s) => { for (let t = 0; t < s - 1e-9; t += DT) L.update(DT); return L.out; };
const points = (o) => new THREE.Vector3(0, 0, -1).applyQuaternion(o.q);
const ahead = (side) => new THREE.Vector3(0, 0, side === 'body' ? 1 : -1);

test('every set has every swing of the rules in both views, and the blade points at the target when the blow falls', () => {
  for (const [name, S] of Object.entries(BLADE_SETS)) for (const side of SIDES) {
    const kinds = Object.keys(UNIT_TIERS[0].swings).flatMap((k) => (k === 'light' ? S.chain : [k]));
    for (const id of kinds) {
      const keys = S[side].moves[id];
      assert.ok(keys, `${name}/${side}/${id}`);
      assert.deepEqual(keys.map((k) => k.t), [...keys.map((k) => k.t)].sort((a, b) => a - b));
      assert.ok(bladeSet(name, side).moves[id].some((k) => k.t === 1), `${name}/${side}/${id} has the pose of the blow`);
    }
  }
});

test('a swing reaches its impact pose at the end of the windup, however long that is, and returns to the stance', () => {
  for (const U of UNIT_TIERS) for (const side of SIDES) for (const [kind, K] of Object.entries(U.swings)) {
    const L = new BladeLayer(U.look, side); run(L, 0.2);
    const id = L.swing(kind, K.windup);
    run(L, K.windup * 0.7);
    assert.equal(L.cutting, false, 'no trail while it is raised');
    assert.ok(points(L.out).dot(ahead(side)) < (kind === 'lunge' ? 1.01 : 0.8), `${side}/${id} is drawn back first`);
    run(L, K.windup * 0.3);
    assert.ok(points(L.out).dot(ahead(side)) > 0.8, `${side}/${id}`);
    assert.equal(L.cutting, true);
    run(L, 1.4);
    assert.equal(L.state, 'ready');
    const rest = new BladeLayer(U.look, side); run(rest, 0.1);
    assert.ok(L.out.q.angleTo(rest.out.q) < 0.06 && L.out.pos.distanceTo(rest.out.pos) < 0.02, `${side}/${id} comes home`);
  }
});

test('quick swings alternate while they follow each other, and start over after a pause', () => {
  const L = new BladeLayer(), next = (wait) => { run(L, wait); return L.swing('light', 0.5); };
  assert.deepEqual([next(0.1), next(1.35), next(1.35), next(3)], ['cutA', 'cutB', 'cutA', 'cutA']);
});

test('nothing jumps: between two frames the grip stays under 14 m/s and the blade turns less than a radian', () => {
  for (const { look } of UNIT_TIERS) for (const side of SIDES) {
    const L = new BladeLayer(look, side), p = L.out.pos.clone(), q = L.out.q.clone(), acts = { 10: () => L.swing('light', 0.5), 90: () => L.guard(true), 110: () => L.guard(false), 112: () => L.swing('heavy', 0.8), 140: () => L.halt(), 150: () => L.swing('lunge', 0.5), 180: () => L.stagger(0.9) };
    for (let i = 0; i < 300; i++) {
      acts[i]?.(); L.update(DT);
      assert.ok(p.distanceTo(L.out.pos) < 14 * DT && q.angleTo(L.out.q) < 1, `${look}/${side} frame ${i}: ${p.distanceTo(L.out.pos).toFixed(2)} m, ${q.angleTo(L.out.q).toFixed(2)} rad`);
      p.copy(L.out.pos); q.copy(L.out.q);
    }
  }
});

test('guard, stagger, a standstill and a blow that lands early', () => {
  const L = new BladeLayer(); L.guard(true); run(L, 0.3);
  assert.equal(L.out.brace, 1);
  L.hit(0.1); run(L, 0.03); assert.ok(Math.abs(L.knock.x) > 0.01); run(L, 1); assert.ok(Math.abs(L.knock.x) < 1e-3);
  L.stagger(0.9); L.guard(false); run(L, 0.5); assert.equal(L.state, 'stagger'); run(L, 0.6); assert.equal(L.state, 'ready');
  L.swing('heavy', 0.8); run(L, 0.7); L.land(); assert.equal(L.phase, 1);
  const q = L.out.q.clone(); L.freeze(0.1); run(L, 0.08); assert.ok(q.angleTo(L.out.q) < 1e-4);
  run(L, 0.1); assert.ok(q.angleTo(L.out.q) > 0.05);
});

test('no stop on the way: once a swing has begun its hand keeps moving until the blow has passed', () => {
  for (const U of UNIT_TIERS) for (const side of SIDES) {
    const L = new BladeLayer(U.look, side), K = U.swings.light, p = L.out.pos.clone(), speeds = []; L.swing('light', K.windup);
    for (let t = DT; t < K.windup + 0.05; t += DT) { L.update(DT); speeds.push({ u: t / K.windup, v: p.distanceTo(L.out.pos) / DT }); p.copy(L.out.pos); }
    // the only slow moment is the turn at the top of the windup
    const stops = speeds.filter((s, i) => i > 0 && i < speeds.length - 1 && s.v < 0.05 && s.v <= speeds[i - 1].v && s.v < speeds[i + 1].v);
    assert.ok(stops.length <= 1 && stops.every((s) => s.u > 0.45 && s.u < 0.85), `${U.look}/${side} stands still at ${stops.map((s) => s.u.toFixed(2))}`);
  }
});

test('the body leads and the wrist follows: hips are ahead of the hand on the way down, all of them are on time at the blow', () => {
  const L = new BladeLayer('light', 'body'), hit = L.set.moves.cutA.find((k) => k.t === 1).p; L.swing('light', 0.4); run(L, 0.34);
  const S = [...L.shift]; assert.ok(S[0] > S[1] && S[1] > 0 && S[3] < 0, S.join());
  L.land(); L.sample(L.now); for (let i = 0; i < 17; i++)   // the numbers of body and right arm; the free hand is late on purpose
    assert.ok(Math.abs(L.now[i] - hit[i]) < 1e-6);
  assert.ok(BLADE_MOTION.chain.hips > BLADE_MOTION.chain.chest);
});
