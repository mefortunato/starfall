// Soldiers at work: who is told (shared/game/systems/work.js), the work layer (client/src/work-moves.js) and the hands on the tool, on real bodies.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { GATHER_ID } from '../shared/game/economy-data.js';
import { BUILD_ID } from '../shared/game/construction-data.js';
import { WORK } from '../shared/game/work-data.js';
import { body, view } from './helpers/soldier-rig.js';
import { WorkLayer, sampleKeys } from '../client/src/work-moves.js';
import { WORK_MOVES, WORK_SWAP } from '../client/src/work-look-data.js';
import { workTool } from '../client/src/work-tools.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };
const put = (m, p, x, z) => { p.pos.x = x; p.pos.z = z; p.pos.y = m.terrain.heightAt(x, z); p.vel.x = p.vel.z = 0; };

/** Two people and no bots: a soldier of team 0 and one of team 1; `rows` = the last snapshot's work of each. */
function setup(settings) {
  const m = new Match({ seed: 5, soldiers: 0, settings: { workers: false, vision: false, ...settings } });
  const got = [[], []], c = [0, 1].map((team) => {
    const q = m.addClient((msg) => { if (msg.t === 'snap') got[team].push(msg); });
    m.message(q, { t: 'join', deploy: true, name: `P${team}`, team, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
    return q;
  });
  run(m, MATCH.firstSpawnTime + 0.5);
  return { m, p: c.map((q) => q.player), rows: (team) => got[team].at(-1).sys?.work };
}

test('a miner is in the snapshot of both teams while the pick is at work, and in no snapshot before or after', () => {
  const { m, p: [p], rows } = setup(), seam = m.gathering.seams.find((s) => s.side === 0 && s.kind === 'safe');
  put(m, p, seam.x + 2, seam.z); run(m, 0.2);
  assert.equal(rows(0), undefined, 'standing at a seam is not work');
  assert.ok(!m.actions.use(p, GATHER_ID)); run(m, 0.2);
  for (const team of [0, 1]) {
    const [row, ...more] = rows(team);
    assert.equal(more.length, 0);
    assert.deepEqual(row.slice(0, 2), [p.id, WORK.mine]);
    assert.ok(Math.abs(row[2] - seam.x) < 0.06 && Math.abs(row[3] - seam.z) < 0.06, 'at the seam');
  }
  run(m, 4.5);
  assert.equal(rows(0), undefined, 'the load is in the pack');
});

test('a builder is in the snapshot with the middle of the site', () => {
  const { m, p: [p], rows } = setup();
  m.teams[0].flux = 5000;
  const home = m.teams[0].stronghold;
  let s = null;
  for (let r = 14; r < 60 && !s; r += 3) for (let a = 0; a < 6.3 && !s; a += 0.3) { const q = m.build(0, 'sentry', home.x + Math.cos(a) * r, home.z + Math.sin(a) * r, 0); if (typeof q === 'object') s = q; }
  assert.ok(s, 'a site');
  put(m, p, s.x + 4.5, s.z); run(m, 0.1);
  assert.ok(!m.actions.use(p, BUILD_ID)); run(m, 0.3);
  const row = rows(0)[0];
  assert.deepEqual(row.slice(0, 2), [p.id, WORK.build]);
  assert.ok(Math.hypot(row[2] - s.x, row[3] - s.z) < 0.1);
});

test('fog: an enemy who works out of sight is not given away', () => {
  const { m, p: [p], rows } = setup({ vision: true }), seam = m.gathering.seams.find((s) => s.side === 0 && s.kind === 'safe');
  put(m, p, seam.x + 2, seam.z); run(m, 0.3);
  assert.ok(!m.actions.use(p, GATHER_ID)); run(m, 0.3);
  assert.equal(m.vision.canSee(1, p), false, 'the other team is far away');
  assert.equal(rows(0).length, 1); assert.equal(rows(1), undefined);
});

test('bots are seen working', () => {
  const m = new Match({ seed: 3, soldiers: 4 }), kinds = new Set();
  const c = m.addObserver((msg) => { if (msg.t === 'snap') for (const [id, k] of msg.sys?.work ?? []) if (m.players.get(id)?.bot) kinds.add(k); });
  assert.ok(c);
  for (let i = 0; i < 20 * 240 && !kinds.has(WORK.mine); i++) m.tick(0.05);
  assert.ok(kinds.has(WORK.mine), 'a bot mined within four minutes');
});

test('moves: every key list is in order, closes its cycle without a jump, and the blow is where its key is', () => {
  for (const [kind, M] of Object.entries(WORK_MOVES)) for (const side of ['body', 'view']) {
    const K = M[side];
    assert.ok(K.every((k, i) => !i || k.t > K[i - 1].t) && K.at(-1).t < M.cycle, `${kind} ${side}: times`);
    for (let t = 0, was = sampleKeys(K, M.cycle, -0.005); t <= M.cycle; t += 0.005) {
      const now = sampleKeys(K, M.cycle, t);
      assert.ok(Math.hypot(...now.pos.map((v, i) => v - was.pos[i])) < 0.09, `${kind} ${side}: a jump at ${t.toFixed(2)}`);
      was = now;
    }
    if (M.blow !== undefined) assert.ok(K.some((k) => k.t === M.blow && k.ease === 'in'), `${kind} ${side}: the blow lands on a key`);
  }
});

test('layer: weapon away, tool up, one blow a cycle, and the weapon again', () => {
  const L = new WorkLayer('body'), go = (s) => { for (let i = 0; i < Math.round(s * 60); i++) L.update(1 / 60); };
  assert.equal(L.active, false);
  L.set('mine'); go(0.1); assert.equal(L.tooled, false, 'the weapon goes away first'); assert.equal(L.blows, 0);
  go(WORK_SWAP.time - 0.1 + 0.05); assert.equal(L.tooled, true);
  go(3); assert.equal(L.blows, 3, 'three blows in three seconds');
  L.set(null); go(WORK_SWAP.back + 0.05); assert.equal(L.active, false); assert.equal(L.blows, 3, 'none while the tool is put away');
  L.set('build'); go(WORK_SWAP.time + 0.3); assert.equal(L.arcing, true);
  go(0.8); assert.equal(L.arcing, false, 'the arc rests between two seams');
});

/** Plays a kind of work and measures: how far each palm is from where it was when the tool came up (in the tool's own axes), and the working point at the blow. */
function slip(who, kind, side, frame, handsOf, rigOf, step) {
  const L = new WorkLayer(side), M = WORK_MOVES[kind], T = M.tool && workTool(M.tool, 0), at = { r: [], l: [] }, tips = [];
  who.setWork(L, T); L.set(kind);
  for (let i = 0; i < 60 * (WORK_SWAP.time + M.cycle) + 4; i++) {
    const n = L.blows; step(1 / 60); frame.updateMatrixWorld(true);
    if (L.p < 1) continue;
    const rig = rigOf();
    for (const k of ['r', 'l']) at[k].push(rig.worldToLocal(handsOf()[k].bones[2].getWorldPosition(new THREE.Vector3())));
    if (L.blows > n) tips.push(frame.worldToLocal(rig.localToWorld(rig.userData.muzzle.clone())));
  }
  L.set(null); for (let i = 0; i < 30; i++) step(1 / 60);
  const out = { tips, r: 0, l: 0, shown: who.weaponRig?.visible ?? who.current.visible };
  for (const k of ['r', 'l']) for (const p of at[k]) out[k] = Math.max(out[k], p.distanceTo(at[k][0]));
  who.setWork(null);
  return out;
}
const BODIES = ['terran', 'graven', 'lumen', 'kestrel'].flatMap((r) => [[r, 'male'], [r, 'female']]);

test('others: on small, tall, slim and broad bodies both hands stay on the tool and the pick goes into the ground ahead', async () => {
  for (const [race, sex] of BODIES) for (const kind of ['mine', 'build', 'mend']) {
    const c = await body(kind === 'mend' ? 'mender' : 'carbine', { race, sex });
    c.shown = true;   // (nothing is drawn here, so the armour is never waited for)
    const s = slip(c, kind, 'body', c.group, () => c.q.hands, () => (c.workRig ?? c.weaponRig).children[0], (dt) => c.animate(dt, 0, false, { real: true, pitch: 0, groundAt: () => 0 }));
    for (const k of ['r', 'l']) assert.ok(s[k] < 0.03, `${race} ${sex} ${kind}: the ${k} hand slips ${(s[k] * 100).toFixed(1)} cm`);
    assert.equal(s.shown, true, 'the weapon is back');
    if (kind === 'mine') for (const t of s.tips) assert.ok(t.y > -0.25 && t.y < 0.3 && t.z > 0.5, `${race} ${sex}: the point strikes at ${t.toArray().map((v) => v.toFixed(2))}`);
  }
});

test('own hands: both stay on the tool in first person', async () => {
  for (const [race, sex] of BODIES) for (const kind of ['mine', 'build', 'mend']) {
    const vm = await view(kind === 'mend' ? 'mender' : 'carbine', { race, sex });
    const s = slip(vm, kind, 'view', vm.camera, () => vm.arms.hands(), () => vm.tool ?? vm.current, (dt) => vm.update(dt, 0, true));
    for (const k of ['r', 'l']) assert.ok(s[k] < 0.03, `${race} ${sex} ${kind}: the ${k} hand slips ${(s[k] * 100).toFixed(1)} cm`);
    assert.equal(s.shown, true, 'the weapon is back');
    vm.dispose();
  }
});
