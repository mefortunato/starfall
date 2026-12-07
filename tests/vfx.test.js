// Combat VFX (V.5): the pooled instanced effects of client/src/vfx.js, their data and the preset fields that bound them.
// No GPU here: the pools are plain typed arrays, so we check allocation, delays, determinism and that nothing goes NaN.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PRESETS, QUALITY_NAMES } from '../client/src/quality.js';
import { Vfx, rgb } from '../client/src/vfx.js';
import { SHADER_SOURCES } from '../client/src/vfx-materials.js';
import { TEAM_FX, FIRE, IMPACT, ACTION_FX, ACTION_SKIP } from '../client/src/vfx-data.js';
import { WEAPONS } from '../shared/game/data.js';

const FIELDS = ['vfxDensity', 'vfxTrails', 'maxParticles', 'vfxSmoke', 'vfxStreaks', 'vfxDecals', 'vfxRings', 'vfxStructureSmoke'];
const make = (name = 'medium') => new Vfx(new THREE.Scene(), PRESETS[name]);

test('every preset has the VFX cost fields and they grow from low to high', () => {
  const [l, m, h] = QUALITY_NAMES.map((n) => PRESETS[n]);
  for (const f of FIELDS) {
    for (const p of [l, m, h]) assert.equal(typeof p[f], 'number', `${p.name}.${f}`);
    assert.ok(l[f] <= m[f] && m[f] <= h[f], f);
  }
  for (const p of [l, m, h]) assert.ok(p.vfxDensity > 0 && p.vfxDensity <= 1);
  assert.equal(l.vfxTrails, 0, 'Low draws no trails');
  assert.ok(l.maxParticles <= 400, 'Low stays small');
});

test('the pools are five instanced meshes: five draw calls at most, whatever is on screen', () => {
  for (const name of QUALITY_NAMES) {
    const v = make(name);
    for (let i = 0; i < 40; i++) v.explosion([i, 1, 0], 4, '#ffb050', 0);
    const meshes = v.pools.filter((p) => p.mesh);
    assert.ok(meshes.length <= 5);
    assert.equal(v.root.children.length, meshes.length);
    for (const p of meshes) assert.ok(p.mesh.geometry.instanceCount <= p.cap);
  }
});

test('a muzzle flash starts with an inward glint, then the flash comes after the charge delay', () => {
  const v = make();
  v.muzzle([0, 1, 0], 'rail', 0);
  const A = v.glow.data.aA, B = v.glow.data.aB, D = v.glow.data.aD;
  assert.ok(v.glow.used >= 3);
  assert.equal(A[3], 0, 'the glint starts at once');
  assert.ok(D[1] < D[0], 'and shrinks (anticipation: it is sucked into the barrel)');
  assert.ok(A[7] > 0.05, 'the flash starts later (the rail charges longest)');
  assert.ok(B[7] > 0);
});

test('bolts are team coloured: Aurex and Unbound tracers differ, and both pull the weapon colour toward the team', () => {
  const a = make(), b = make();
  a.tracer([0, 1, 0], [30, 1, 0], 'carbine', 0);
  b.tracer([0, 1, 0], [30, 1, 0], 'carbine', 1);
  const ca = a.streak.data.aC, cb = b.streak.data.aC;
  assert.notDeepEqual([ca[0], ca[1], ca[2]], [cb[0], cb[1], cb[2]]);
  assert.ok(ca[2] > ca[0], 'Aurex reads cyan (more blue than red)');
  assert.ok(cb[0] > cb[2], 'Unbound reads amber (more red than blue)');
  assert.notEqual(TEAM_FX[0].core, TEAM_FX[1].core);
});

test('the rail keeps a lingering beam, scatter throws several pellets, launchers draw no bolt', () => {
  const v = make();
  v.tracer([0, 1, 0], [40, 1, 0], 'rail', 0);
  assert.equal(v.streak.used, 1);
  assert.equal(v.streak.data.aD[1], 0, 'speed 0 = a static beam');
  assert.ok(v.streak.data.aB[3] >= 0.5);
  const s = make();
  s.tracer([0, 1, 0], [20, 1, 0], 'scatter', 1);
  assert.equal(s.streak.used, FIRE.scatter.bolt.pellets);
  const l = make();
  l.tracer([0, 1, 0], [20, 1, 0], 'launcher', 0);
  assert.equal(l.streak.used, 0);
});

test('impacts are distinct per surface: sparks on structures, ichor on Vey, a scorch only on ground and structures', () => {
  assert.notEqual(IMPACT.ground.puffColor, IMPACT.structure.puffColor);
  assert.notEqual(IMPACT.flesh.sparkColor, IMPACT.alien.sparkColor);
  assert.ok(IMPACT.structure.spark > IMPACT.ground.spark);
  assert.equal(IMPACT.flesh.decal, 0);
  assert.equal(IMPACT.alien.decal, 0);
  const v = make('high');
  for (let i = 0; i < 40; i++) v.impact([i, 0, 0], 'alien', [0, 1, -10]);
  assert.equal(v.decal.used, 0, 'no scorch on a body');
  for (let i = 0; i < 80; i++) v.impact([i, 0, 0], 'structure', [0, 1, -10]);
  assert.ok(v.decal.used > 0);
});

test('an explosion layers flash, fire, debris, smoke, a ground ring and a scorch', () => {
  const v = make('high');
  v.explosion([0, 1, 0], 4, '#ffb050', 0);
  assert.ok(v.glow.used >= 20, 'flash + fire + debris');
  assert.ok(v.smoke.used >= 4);
  assert.ok(v.ring.used >= 1);
  assert.ok(v.decal.used >= 1);
  assert.ok(v.glow.live(0.2) > 0);
  assert.equal(v.glow.live(10) + v.smoke.live(10) + v.ring.live(10), 0, 'everything has died out by 10 s');
  assert.ok(v.decal.live(10) > 0, 'the scorch stays');
});

test('delayed effects are born in the future and skipped until then', () => {
  const v = make();
  v.explosion([0, 1, 0], 4, '#ff8a3a', 0, 0.5);
  assert.equal(v.glow.live(0.1), 0);
  assert.ok(v.glow.live(0.55) > 0);
});

test('the telegraph is a disc that lasts exactly the wind-up and fills over it', () => {
  const v = make();
  v.telegraph(10, 0, 10, 11, 1.3, '#ffb35c');
  const i = v.ring.used - 1;
  assert.ok(Math.abs(v.ring.data.aB[i * 4 + 3] - 1.3) < 1e-5);
  assert.equal(v.ring.data.aD[i * 4 + 2], 1, 'shape 1 = telegraph disc');
  assert.equal(v.ring.data.aD[i * 4], 11);
  assert.ok(v.glow.used > 0, 'inward glints');
});

test('pools reuse the oldest slot when full and never grow past the preset', () => {
  const v = make('low');
  const cap = PRESETS.low.maxParticles;
  for (let i = 0; i < cap * 3; i++) v.flare([i, 1, 0], '#ffffff', 1, 0.2);
  assert.equal(v.glow.used, cap);
  assert.equal(v.glow.data.aA.length, cap * 4);
  assert.equal(v.glow.geo.instanceCount, cap);
});

test('a lower density spawns fewer particles for the same blast', () => {
  const lo = make('low'), hi = make('high');
  lo.explosion([0, 1, 0], 4, '#ffb050', 0);
  hi.explosion([0, 1, 0], 4, '#ffb050', 0);
  assert.ok(lo.glow.used < hi.glow.used);
});

test('the same sequence of effects writes the same buffers (seeded, no Math.random)', () => {
  const a = make(), b = make();
  for (const v of [a, b]) {
    v.muzzle([1, 2, 3], 'carbine', 0); v.tracer([1, 2, 3], [20, 1, 5], 'carbine', 0);
    v.impact([20, 1, 5], 'ground', [1, 2, 3]); v.explosion([5, 1, 5], 3.5, '#ffb050', 0);
  }
  assert.deepEqual(a.glow.data.aB, b.glow.data.aB);
  assert.deepEqual(a.smoke.data.aD, b.smoke.data.aD);
});

test('every recipe writes finite numbers (a NaN would black out the bloom target)', () => {
  const v = make('high');
  v.muzzle([0, 1, 0], 'scatter', 1); v.muzzleSpray([0, 1, 0], [10, 1, 0], 'scatter', 1);
  v.tracer([0, 1, 0], [0, 1, 0.2], 'carbine', 0);      // a degenerate, very short shot
  v.tracer([0, 1, 0], [30, 2, 4], 'pistol', null);
  for (const k of ['ground', 'structure', 'flesh', 'alien', 'air']) v.impact([3, 1, 3], k, [0, 1, 0]);
  v.impact([3, 1, 3], 'structure', null);
  v.explosion([1, 1, 1], 5, '#9fe8ff', 0); v.slam(0, 0, 0, 11); v.heal([0, 1, 0], 0); v.stun([0, 1, 0]);
  v.slashHit([1, 1, 1], 0.5, true, '#8fe8ff'); v.slashTrail([1, 1, 1], 0.5, [1, 1, 1]); v.dash([0, 0, 0], [8, 0, 3], '#37e8ff');
  v.damage([0, 3, 0], true); v.exhaust([0, 1, 0], 0, 0, 0, '#ffb060'); v.beam([0, 1, 0], [0, 1, 0], '#7dffb0');
  v.telegraph(0, 0, 0, 11, 1.3);
  for (const p of v.pools) {
    if (!p.mesh) continue;
    for (const arr of Object.values(p.data)) for (let i = 0; i < p.used * 4; i++) assert.ok(Number.isFinite(arr[i]), `${arr[i]} at ${i}`);
  }
  v.update(0.016);
  assert.equal(v.uTime.value, v.time);
});

test('rebuilding for another preset resizes the pools and drops the live effects', () => {
  const v = make('high');
  v.explosion([0, 1, 0], 4, '#ffb050', 0);
  v.rebuild(PRESETS.low);
  assert.equal(v.glow.cap, PRESETS.low.maxParticles);
  assert.equal(v.glow.used, 0);
  assert.equal(v.root.children.length, v.pools.filter((p) => p.mesh).length);
});

test('shaders guard their fractional powers and divisions', () => {
  for (const [name, src] of Object.entries(SHADER_SOURCES)) {
    for (const m of src.matchAll(/pow\(\s*([^,]+),/g)) assert.match(m[1], /max\(/, `${name}: pow base ${m[1]}`);
    assert.ok(!/normalize\(\s*vec3\(0/.test(src), name);
  }
  assert.match(SHADER_SOURCES.STREAK_VS, /sl > 0\.0001/, 'the strip side vector survives a view along the beam');
});

test('data: weapons used by the game have a fire spec, colours parse, action table ids exist', () => {
  for (const id of ['pistol', 'carbine', 'scatter', 'rail', 'launcher']) assert.ok(FIRE[id], id);
  for (const w of Object.values(WEAPONS)) if (w.tracer) assert.equal(rgb(w.tracer).length, 3);
  for (const id of Object.keys(ACTION_FX)) assert.ok(!ACTION_SKIP.test(id), id);
  assert.ok(ACTION_SKIP.test('weapon.carbine') && ACTION_SKIP.test('melee.dash'));
});

test('F.1: a swing arc is only drawn between points a melee reach apart (no stray crescent from a stale position)', async () => {
  const { swingDrawable, SWING } = await import('../client/src/vfx-data.js');
  assert.equal(swingDrawable([0, 1, 0], [2, 1, 1]), true);
  assert.equal(swingDrawable([0, 1, 0], [SWING.maxDrawGap, 1, 0]), true);
  assert.equal(swingDrawable([0, 1, 0], [13, 1, 0]), false, 'the smoke case: 12.9 m between hand and target');
  assert.equal(swingDrawable([-150, 7.5, -288], [239, 13, 226]), false);
});
