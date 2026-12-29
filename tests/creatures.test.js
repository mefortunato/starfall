// Q.7: creature models. Pure logic (state -> clip, time scales, mixer rate), the data (every creature and pet maps to a model
// or the procedural fallback, clips exist in the built glb, sizes match the hit boxes) and the rig's state machine on synthetic clips.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { CREATURE_MODELS, CREATURE_VIEW, CLIP_STATES, KIT_MODELS, OWN_MODELS, UNIT_LOOKS } from '../client/src/creature-models-data.js';
import { creatureSpec, clipFor, fitTimeScale, locomotion, attackPlan, mixerRate, checkSpecs, procCreaturesRequested, repaint } from '../client/src/creature-models-logic.js';
import { CreatureRig } from '../client/src/creatures.js';
import { ALIEN_TYPES, ALIENS } from '../shared/game/aliens-data.js';
import { PET_KINDS, PETS } from '../shared/game/pets-data.js';
import { WORKER_KINDS, WORKERS } from '../shared/game/workers-data.js';

const KINDS = [...ALIEN_TYPES, ...PET_KINDS, ...WORKER_KINDS, ...Object.values(UNIT_LOOKS).flat().filter(Boolean)];

test('every alien type, pet kind and hired worker and war machine has an entry: a model, or null for the procedural fallback', () => {
  for (const k of KINDS) assert.ok(k in CREATURE_MODELS, `${k} has no entry in CREATURE_MODELS`);
  assert.deepEqual(checkSpecs(CREATURE_MODELS, KINDS.filter((k) => CREATURE_MODELS[k])), []);
  for (const k of Object.keys(CREATURE_MODELS)) assert.ok(KINDS.includes(k), `${k} is not a creature kind`);
});

test('every model entry names a model of the build list and maps every state to a clip or a defined fallback', () => {
  const names = new Set([...KIT_MODELS, ...OWN_MODELS].map((m) => m.name));
  for (const k of KINDS) {
    const s = creatureSpec(k);
    if (!s) continue;
    assert.ok(names.has(s.model), `${k}: ${s.model} is in neither KIT_MODELS nor OWN_MODELS`);
    for (const st of CLIP_STATES) {
      const c = clipFor(s, st);
      if (st === 'idle' || st === 'walk' || st === 'run' || st === 'attack') assert.ok(c, `${k}: ${st} has no clip`);   // walk/run fall back to idle
      else assert.ok(c === null || typeof c === 'string');   // hit and death: a clip, or null = the flash / the shrink
    }
    assert.ok(clipFor(s, 'attack', 'spit'), `${k}: attack kind fallback`);
    assert.ok(/^#[0-9a-f]{6}$/i.test(s.flash));
    assert.ok(s.shadow > 0 && s.barY > 0);
  }
});

test('the models are sized to the hit boxes (presentation never drifts far from what the sim hits)', () => {
  for (const k of ALIEN_TYPES) {
    const s = CREATURE_MODELS[k], d = ALIENS[k];
    assert.ok(s.height >= d.height * 0.6 && s.height <= d.height * 1.6, `${k}: model height ${s.height} vs hit box ${d.height}`);
  }
  for (const k of [...PET_KINDS, ...WORKER_KINDS]) {
    const s = CREATURE_MODELS[k], d = PETS[k] ?? WORKERS[k];
    assert.ok(s.height >= d.height * 0.6 && s.height <= d.height * 1.6, `${k}: model height ${s.height} vs hit box ${d.height}`);
  }
});

test('the clips the data maps exist in the built files, and the files are small', () => {
  const clips = new Set(), nodes = new Set();
  for (const [url, max] of [['/models/creatures.glb', 3072], ...OWN_MODELS.map((m) => [m.url, 640])]) {
    const b = fs.readFileSync(new URL(`../client/public${url}`, import.meta.url));
    assert.ok(b.length < max * 1024, `${url} is ${b.length} bytes`);
    const j = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString());
    for (const a of j.animations) clips.add(a.name);
    for (const n of j.scenes[j.scene ?? 0].nodes) nodes.add(j.nodes[n].name);
  }
  for (const k of KINDS) {
    const s = CREATURE_MODELS[k];
    if (!s) continue;
    assert.ok(nodes.has(s.model), `${s.model} is not in the glb`);
    for (const c of [...Object.values(s.clips), ...Object.values(s.attackBy ?? {})]) assert.ok(clips.has(`${s.model}|${c}`), `${s.model}|${c} missing`);
  }
});

test('fitTimeScale: a clip is stretched or squeezed to the wanted duration, never to nothing or infinity', () => {
  assert.equal(fitTimeScale(0.5, 0.5), 1);
  assert.equal(fitTimeScale(1, 0.5), 2);
  assert.equal(fitTimeScale(0.4, 0.8), 0.5);
  assert.equal(fitTimeScale(0, 1), 1);
  assert.equal(fitTimeScale(1, 0), 1);
  assert.equal(fitTimeScale(1, 1e-9), 6);
  assert.equal(fitTimeScale(1e-9, 100), 0.2);
});

test('locomotion: idle below the threshold, walk time scale follows speed over stride, run when the model has one and it is fast', () => {
  const s = { clips: { idle: 'I', walk: 'W', run: 'R' }, stride: 2, runSpeed: 8, runStride: 4 };
  const durs = { W: 1, R: 0.5 };
  assert.equal(locomotion(s, 0, durs).state, 'idle');
  assert.equal(locomotion(s, CREATURE_VIEW.moveThreshold, durs).state, 'idle');
  const w = locomotion(s, 3, durs);
  assert.equal(w.state, 'walk');
  assert.equal(w.scale, 1.5);                         // 3 m/s over 2 m per cycle = 1.5 cycles/s of a 1 s clip
  const r = locomotion(s, 12, durs);
  assert.equal(r.state, 'run');
  assert.equal(r.scale, 1.5);                         // 12 / 4 = 3 cycles/s of a 0.5 s clip
  assert.equal(locomotion({ ...s, clips: { idle: 'I', walk: 'W' } }, 12, durs).state, 'walk');   // no run clip: walk, faster
  assert.equal(locomotion(s, 100, durs).state, 'run');
  assert.equal(locomotion({ clips: { idle: 'I', walk: 'W' }, stride: 1 }, 100, { W: 1 }).scale, CREATURE_VIEW.walkScaleMax);
});

test('attackPlan: the whole clip fits the attack time; a held wind-up reaches the strike pose in the wind-up time', () => {
  const s = { strike: 0.5 };
  const plain = attackPlan(s, 0.8, 0.4);
  assert.equal(plain.tell, null);
  assert.equal(plain.strike.scale, 2);
  assert.equal(plain.strike.from, 0);
  const t = attackPlan(s, 1, 0.9, 1.3);
  assert.equal(t.tell.from, 0);
  assert.equal(t.tell.to, 0.5);
  assert.ok(Math.abs(0.5 / t.tell.scale - 1.3) < 1e-9, 'the clip reaches its strike pose exactly when the wind-up ends');
  assert.equal(t.strike.from, 0.5);
  assert.ok(Math.abs(0.5 / t.strike.scale - 0.9) < 1e-9, 'and finishes in the attack time');
});

test('mixerRate: full near, slow in the middle, frozen far', () => {
  const v = CREATURE_VIEW;
  assert.equal(mixerRate(0), 'full');
  assert.equal(mixerRate((v.mixerFullRange - 1) ** 2), 'full');
  assert.equal(mixerRate((v.mixerFullRange + 1) ** 2), 'slow');
  assert.equal(mixerRate((v.mixerSlowRange + 1) ** 2), 'frozen');
});

test('procCreaturesRequested reads the switch', () => {
  assert.ok(procCreaturesRequested('?solo&proccreatures'));
  assert.ok(procCreaturesRequested('?proccreatures'));
  assert.ok(!procCreaturesRequested('?solo'));
  assert.ok(!procCreaturesRequested('?proccreaturesx'));
  assert.ok(!procCreaturesRequested(undefined));
});

// ---- the rig, on synthetic clips (a position track per clip, so the pose shows which clip drives the model)
function fakeRig(extra = {}) {
  const track = (name, dur, axis) => new THREE.AnimationClip(name, dur, [new THREE.NumberKeyframeTrack(`part.position[${axis}]`, [0, dur], [0, dur])]);
  const clips = new Map([['Idle', track('Idle', 2, 'x')], ['Walk', track('Walk', 1, 'y')], ['Punch', track('Punch', 0.8, 'z')], ['Hit', track('Hit', 0.3, 'x')], ['Death', track('Death', 0.6, 'y')]]);
  const root = new THREE.Group();
  const part = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial());
  part.name = 'part';
  root.add(part);
  const spec = { model: 'x', height: 4, tint: '#808080', glow: ['#102030', 1], clips: { idle: 'Idle', walk: 'Walk', attack: 'Punch', hit: 'Hit', death: 'Death' }, stride: 2, strike: 0.5, flash: '#ff0000', ...extra };
  return new CreatureRig(spec, { root, clips, dims: new THREE.Vector3(1, 2, 1), floor: -1 });
}

test('rig: a job loops until it moves on, also after a hit', () => {
  const r = fakeRig(), z = () => r.body.children[0].position.z;
  r.spec.clips.dig = 'Punch';
  for (let i = 0; i < 30; i++) { r.setLoop('dig'); r.update(0.1); }          // 3 s of a 0.8 s clip: still going
  const a = z(); r.setLoop('dig'); r.update(0.1);
  assert.notEqual(z(), a);
  r.hit();
  for (let i = 0; i < 12; i++) { r.setLoop('dig'); r.update(0.1); }
  assert.equal(r.cur, r.action('Punch'), 'back at work after the hit');
  r.setLocomotion(2);
  assert.equal(r.cur, r.action('Walk'));
});

test('rig: scale to the height, stand on the ground, face -Z, own materials', () => {
  const r = fakeRig();
  assert.equal(r.scale, 2);
  assert.equal(r.body.scale.x, 2);
  assert.equal(r.body.position.y, 2);        // floor -1 at scale 2
  assert.ok(Math.abs(r.body.rotation.y - Math.PI) < 1e-9);
  assert.equal(r.materials.length, 1);
  r.setFlash(1);
  assert.ok(r.materials[0].emissive.r > 0.5);
  r.setFlash(0);
  assert.ok(r.materials[0].emissive.r < 0.1);
});

test('rig: locomotion follows speed, an attack is fitted to our attack time and hands back to locomotion', () => {
  const r = fakeRig();
  r.setLocomotion(4);
  assert.equal(r.cur.getClip().name, 'Walk');
  assert.ok(Math.abs(r.cur.timeScale - 2) < 1e-9);       // 4 m/s over 2 m per cycle, 1 s clip
  r.attack('melee', 0.4);
  assert.equal(r.cur.getClip().name, 'Punch');
  assert.ok(Math.abs(r.cur.timeScale - 2) < 1e-9);       // 0.8 s clip in 0.4 s
  r.update(0.2);
  assert.ok(r.one, 'still attacking at half time');
  r.update(0.25);
  assert.equal(r.one, null, 'the attack ended with our attack time');
  r.setLocomotion(0);
  assert.equal(r.cur.getClip().name, 'Idle');
});

test('rig: a wind-up is held at the strike pose until the attack message, then the rest plays in the attack time', () => {
  const r = fakeRig();
  r.tell(1.0);
  assert.equal(r.cur.getClip().name, 'Punch');
  for (let i = 0; i < 30; i++) r.update(0.1);           // the game holds the pose for 3 s
  assert.ok(Math.abs(r.cur.time - 0.4) < 1e-6, 'held at strike * duration (0.5 * 0.8)');
  assert.ok(r.cur.paused);
  r.attack('slam', 0.4);
  assert.ok(!r.cur.paused);
  assert.ok(Math.abs(r.cur.timeScale - 1) < 1e-9, 'the remaining 0.4 s of clip in 0.4 s');
  r.update(0.5);
  assert.equal(r.one, null);
  // a tell the game drops (a summon, not a slam) lets go of the pose
  r.tell(1.0); r.cancelTell();
  assert.equal(r.one, null);
  r.setLocomotion(0);
  assert.equal(r.cur.getClip().name, 'Idle');
});

test('rig: death plays the clip fitted to the corpse time and holds its last pose; no death clip reports false', () => {
  const r = fakeRig();
  assert.equal(r.die(0.3), true);
  assert.ok(Math.abs(r.cur.timeScale - 2) < 1e-9);
  r.setLocomotion(5);                                   // a dead creature does not walk
  assert.equal(r.cur.getClip().name, 'Death');
  for (let i = 0; i < 10; i++) r.update(0.1);
  assert.ok(r.cur.time >= 0.59, 'clamped at the end');
  const nd = fakeRig({ clips: { idle: 'Idle', walk: 'Walk', attack: 'Punch' } });
  assert.equal(nd.die(0.3), false);
});

test('rig: a frozen mixer does not move, a slow one catches up', () => {
  const r = fakeRig();
  r.setLocomotion(2);
  const t0 = r.cur.time;
  r.update(0.5, 'frozen');
  assert.equal(r.cur.time, t0);
  let moved = false;
  for (let i = 0; i < CREATURE_VIEW.slowEvery; i++) { r.update(0.1, 'slow'); moved ||= r.cur.time !== t0; }
  assert.ok(moved);
});

test('repaint: blue parts take the owner colour with their shading, everything else stays', () => {
  const rule = CREATURE_MODELS.beast.paint, hi = Math.round(rule.bright * 255);
  const px = Uint8Array.from([20, 100, hi, 255, 10, 50, hi / 2, 255, 150, 80, 50, 255, 90, 80, 75, 255, 20, 25, 30, 255]);
  assert.equal(repaint(px, [250, 130, 40], rule), 2);
  assert.ok(Math.abs(px[0] - 250) <= 2 && Math.abs(px[1] - 130) <= 2 && Math.abs(px[2] - 40) <= 2, 'a plate of the usual brightness: the colour itself');
  assert.ok(Math.abs(px[4] - 125) <= 2 && Math.abs(px[5] - 65) <= 2, 'half as bright: half the colour');
  assert.deepEqual([...px.slice(8)], [150, 80, 50, 255, 90, 80, 75, 255, 20, 25, 30, 255], 'fur, stone and shadow untouched');
});
