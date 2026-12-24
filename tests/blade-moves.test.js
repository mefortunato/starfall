// The authored blade moves (client/src/blade-moves.js): on time, edge first, alternating, and back to the stance.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { BladeLayer, bladeSet } from '../client/src/blade-moves.js';
import { swordGrip, flatGrip } from '../client/src/hands.js';
import { BLADE_SETS, OFF_HOLDS, OFF_CURL, SWORD_GRIP } from '../client/src/blade-moves-data.js';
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
      const hit = bladeSet(name, side).moves[id].find((k) => k.t === 1);
      assert.ok(points(hit.p).dot(ahead(side)) > 0.9, `${name}/${side}/${id} points ahead at the blow`);
    }
    for (const k of Object.keys(OFF_HOLDS)) assert.ok(OFF_CURL[k]);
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
    run(L, 1);
    assert.equal(L.state, 'ready');
    assert.ok(L.out.q.angleTo(L.set.ready.q) < 0.02);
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
  const q = L.out.q.clone(); L.freeze(0.1); run(L, 0.08); assert.ok(q.angleTo(L.out.q) < 1e-6);
  run(L, 0.1); assert.ok(q.angleTo(L.out.q) > 0.05);
});

// a plain right hand: fingers along +X, palm down, 8 cm from wrist to palm
const hand = () => ({ along: new THREE.Vector3(1, 0, 0), palm: new THREE.Vector3(0, -1, 0), center: new THREE.Vector3(0.08, -0.03, 0), a: 0.28, b: 0.26 });
const HOLD = { p: [0, 0, 0.05], along: [0, -1, 0], palm: [-1, 0, 0] };

test('the wrist stays nearly straight: in no first-person pose does it bend more than a real one can', () => {
  for (const [name, S] of Object.entries(BLADE_SETS)) {
    const D = bladeSet(name, 'view'), H = hand(), all = [['ready', D.ready], ['guard', D.guard], ['stagger', D.stagger], ...Object.entries(D.moves).flatMap(([id, ks]) => ks.map((k) => [`${id} ${k.t}`, k.p]))];
    assert.ok(S.view);
    for (const [id, p] of all) {
      const fore = p.fore.clone().normalize(), g = swordGrip(H, HOLD, p.pos, p.q, 1, fore, null, SWORD_GRIP), bend = H.along.clone().applyQuaternion(g.q).angleTo(fore) * 180 / Math.PI;
      assert.ok(bend < 50, `${name} ${id}: ${bend.toFixed(0)} degrees`);
      const d = new THREE.Vector3(0, 0, -1);
      assert.ok(d.clone().applyQuaternion(g.quat).angleTo(d.applyQuaternion(p.q)) < 1e-4, 'the blade still points where the move says');
    }
  }
});

test('a flat palm stays on the blade while the hand turns in line with the forearm', () => {
  const H = hand(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), g = flatGrip(H, OFF_HOLDS.brace, pos, q, 1, new THREE.Vector3(0.6, 0, -0.8), null);
  assert.ok(H.center.clone().applyQuaternion(g.q).add(g.wrist).distanceTo(new THREE.Vector3(...OFF_HOLDS.brace.p)) < 1e-6);
  assert.ok(H.along.clone().applyQuaternion(g.q).angleTo(new THREE.Vector3(0.6, 0, -0.8)) < 0.2);
});
