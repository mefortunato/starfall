// M.3c: arms and carry. The free arm swings from behind the hip to in front of the chest (hand travel 0.45-0.6 m at a
// jog), keeps swinging while strafing, the right hand carries the weapon (it stays in the hand, whatever the arm does,
// and points along the aim pitch) and the head and torso follow the aim pitch. Pure math (locomotion.js) plus the
// Character weapon API on the built-in rig, which needs no model file.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { Locomotion } from '../client/src/locomotion.js';
import { Character } from '../client/src/character.js';
import { gunModel } from '../client/src/viewmodel.js';
import { LOCO, REF_LEG } from '../client/src/anim-data.js';
import { JOG_SPEED, SPRINT_SPEED } from '../shared/constants.js';
import { RACES } from '../shared/races.js';

const DIMS = JSON.parse(fs.readFileSync(new URL('./fixtures/gait-dims.json', import.meta.url), 'utf8'));
const RACE_IDS = Object.keys(DIMS);
const DT = 1 / 120;
const UPPER = 0.3, FORE = 0.27;
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/** Hand fore-aft (m, + in front of the shoulder) of an arm with shoulder swing s (+ back) and elbow bend e, torso leaning by `lean`. */
const handFwd = (s, e, lean, k) => k * (-UPPER * Math.sin(s + lean) + FORE * Math.sin(e - s - lean));

/** Runs `v` m/s in direction `dir` relative to the aim for 6 s; returns the poses of the last 3 s. */
function run(race, v, { dir = 0, carry = false, pitch = 0 } = {}) {
  const loco = new Locomotion(DIMS[race], race), rows = [];
  loco.carry = carry;
  let x = 0, z = 0, sp = 0;
  for (let f = 0; f < 120 * 6; f++) {
    const t = f * DT;
    sp += (v - sp) * (1 - Math.exp(-DT * 12));
    x += Math.sin(dir) * sp * DT; z += Math.cos(dir) * sp * DT;
    const p = loco.update(DT, { x, y: 0, z, aim: 0, airborne: false, pitch });
    if (t > 3) rows.push({ sh: p.arms.map((a) => a.shoulder), el: p.arms.map((a) => a.elbow), lean: p.lean, head: p.headPitch });
  }
  return { loco, rows };
}

test('the free arm swings from behind the hip to in front of the chest: hand travel well beyond the old 0.23-0.43 m (planar model; the bone-measured 0.45-0.6 m is in the capture tool)', () => {
  for (const race of RACE_IDS) {
    const k = (DIMS[race].thigh + DIMS[race].shin) / REF_LEG, kr = RACES[race].speed;
    for (const v of [JOG_SPEED * kr, SPRINT_SPEED * kr]) {
      const { rows } = run(race, v);
      const h = rows.map((r) => handFwd(r.sh[0], r.el[0], r.lean, k));
      const travel = Math.max(...h) - Math.min(...h);
      assert.ok(travel >= 0.5 * k && travel <= 0.9 * k, `${race} ${v.toFixed(1)} m/s: hand travel ${travel.toFixed(2)} m`);
      assert.ok(Math.min(...h) < -0.03 * k, `${race} ${v.toFixed(1)} m/s: the hand never passes behind the shoulder line (${Math.min(...h).toFixed(2)} m)`);
    }
  }
});

test('the arms keep swinging while strafing and backpedalling', () => {
  for (const race of RACE_IDS) {
    const k = (DIMS[race].thigh + DIMS[race].shin) / REF_LEG, v = JOG_SPEED * RACES[race].speed;
    const travel = (dir) => { const h = run(race, v, { dir }).rows.map((r) => handFwd(r.sh[0], r.el[0], r.lean, k)); return Math.max(...h) - Math.min(...h); };
    const fwd = travel(0);
    assert.ok(travel(Math.PI / 2) >= 0.6 * fwd, `${race}: strafing hand travel ${travel(Math.PI / 2).toFixed(2)} of ${fwd.toFixed(2)} m`);
    assert.ok(travel(Math.PI) >= 0.35 * fwd, `${race}: backpedalling hand travel ${travel(Math.PI).toFixed(2)} of ${fwd.toFixed(2)} m`);
    const back = run(race, v, { dir: Math.PI }).rows;
    assert.ok(Math.max(...back.map((r) => -r.sh[0])) < 0.8 + 1e-6, `${race}: backpedalling arms fly up in front`);
  }
});

test('carrying a weapon: the right arm is held forward with the elbow bent and swings little, the left arm still swings', () => {
  for (const race of RACE_IDS) {
    const v = JOG_SPEED * RACES[race].speed;
    const { rows } = run(race, v, { carry: true });
    const R = rows.map((r) => r.sh[1]), L = rows.map((r) => r.sh[0]);
    const rng = (a) => Math.max(...a) - Math.min(...a);
    assert.ok(mean(R) < LOCO.carryShoulder * 0.7, `${race}: weapon shoulder ${mean(R).toFixed(2)} rad (not forward)`);
    assert.ok(mean(rows.map((r) => r.el[1])) > 1.0, `${race}: weapon elbow ${mean(rows.map((r) => r.el[1])).toFixed(2)} rad`);
    assert.ok(rng(R) < 0.35 * rng(L), `${race}: weapon arm swings ${rng(R).toFixed(2)} vs the free arm ${rng(L).toFixed(2)}`);
    assert.ok(rng(L) > 0.9, `${race}: the free arm swings only ${rng(L).toFixed(2)} rad`);
  }
});

test('aim pitch is visible: the weapon arm rises and falls with it, the head and torso follow', () => {
  for (const race of RACE_IDS) {
    const at = (pitch) => run(race, 0, { carry: true, pitch }).rows.slice(-1)[0];
    const up = at(0.7), mid = at(0), down = at(-0.7);
    assert.ok(mid.sh[1] - up.sh[1] > 0.4, `${race}: looking up lifts the weapon arm by ${(mid.sh[1] - up.sh[1]).toFixed(2)} rad`);
    assert.ok(down.sh[1] - mid.sh[1] > 0.4, `${race}: looking down lowers it by ${(down.sh[1] - mid.sh[1]).toFixed(2)} rad`);
    assert.ok(up.head < mid.head - 0.2 && down.head > mid.head + 0.2, `${race}: the head does not follow the pitch (${up.head.toFixed(2)} / ${mid.head.toFixed(2)} / ${down.head.toFixed(2)})`);
    assert.ok(up.lean < mid.lean && down.lean > mid.lean, `${race}: the torso does not follow the pitch`);
  }
});

test('Character.setWeapon puts the weapon in the right hand and points it along the aim pitch; null takes it away', () => {
  const c = new Character('terran', '#38f2ff', null);
  const gun = gunModel('carbine', 0);
  c.setWeapon(gun);
  assert.ok(c.weapon === gun && gun.parent === c.weaponRig && c.weaponRig.parent === c.group);
  for (let i = 0; i < 60; i++) c.animate(1 / 60, 0, false, { real: true, groundAt: () => 0, pitch: 0.5 });
  assert.ok(c.loco.carry, 'the locomotion carries');
  assert.ok(Math.abs(c.weaponRig.rotation.x - c.loco.aimPitch) < 1e-9 && c.loco.aimPitch > 0.4, 'the weapon points up with the aim');
  assert.ok(Math.abs(c.weaponRig.rotation.y - Math.PI) < 1e-9, 'barrel forward');
  c.setWeapon(null);
  assert.equal(c.weapon, null);
  assert.equal(c.group.children.includes(c.weaponRig), false);
  c.animate(1 / 60, 0, false, { real: true, groundAt: () => 0 });
  assert.ok(!c.loco.carry);
  c.dispose();
});
