// In-page half of tools/motion-capture.mjs (M.2 step 1, second diagnosis). Loaded through the Vite dev server as /@fs/...
// Nothing here changes game code: it builds each race's real game Character (GLB + client/src/locomotion.js), moves it
// with the real shared physics (shared/game/physics.js moveBody) on a fixed 60 Hz clock from scripted inputs, and draws
// it the way client/src/game.js does:
//   - 'local': my own third-person body (game.updateMyBody: real position, aim, vy) seen through the real chase camera
//     (client/src/camera-rig.js) and from a side camera that tracks the body;
//   - 'others': the same inputs run on the server's 20 Hz tick, sent as rounded snapshots that arrive with seeded jitter,
//     played back through client/src/interp.js SnapshotBuffer at 60 Hz and animated like game.updateBodies (speed 0,
//     airborne from the anim flag, no vy), seen from the side camera.
// Melee swing, recoil, hit and death call the same Character API as game.js (M.3d: swing, recoil, flinch, die; the ActorLook
// hit flash and the dissolve from the dying timer are replayed as before). Scenario `events` are { t, kind, ... }.
// Every frame it samples bone world positions for the numeric dump; on chosen frames it renders tiles for contact sheets.

import * as THREE from 'three';
import { Character } from '/src/character.js';
import { loadRaceModel } from '/src/humanmodel.js';
import { QCharacter, loadQ } from '/src/q-character.js';   // --qchar (Q.1 spike)
import { CameraRig } from '/src/camera-rig.js';
import { SnapshotBuffer, ServerClock } from '/src/interp.js';
import { gunModel } from '/src/viewmodel.js';
import { moveBody, raceBody } from '../shared/game/physics.js';
import { RACES } from '../shared/races.js';

const DT = 1 / 60;
const TW = 200, TH = 240;               // one tile
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(TW, TH, false);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#20242c');
scene.add(new THREE.HemisphereLight('#d8d0ff', '#6a4a30', 2.0));
const key = new THREE.DirectionalLight('#ffe2c8', 2.6);
key.position.set(3, 5, 4);
scene.add(key);
const grid = new THREE.GridHelper(60, 120, '#7a8296', '#3a404c');   // 0.5 m lines: foot slide and stride are readable
scene.add(grid);
const sideCam = new THREE.PerspectiveCamera(30, TW / TH, 0.05, 200);
// The game's camera: FOV 75 on a 16:9 screen (game.js). Tiles show the middle 450 x 540 of a 1920 x 1080 frame, so the
// character keeps the size it has on screen in the game.
const chaseCam = new THREE.PerspectiveCamera(75, 1920 / 1080, 0.08, 3000);
chaseCam.setViewOffset(1920, 1080, 735, 380, 450, 540);

const BONES = ['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
  'Spine2', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];

/** Seeded RNG (mulberry32), so snapshot jitter is the same on every run. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Mixamo-style names used by the numeric dump, on the Quaternius base-character rig (Q.1b).
const Q_NAMES = { Hips: 'pelvis', LeftUpLeg: 'thigh_l', LeftLeg: 'calf_l', LeftFoot: 'foot_l', LeftToeBase: 'ball_l', RightUpLeg: 'thigh_r', RightLeg: 'calf_r', RightFoot: 'foot_r', RightToeBase: 'ball_r',
  Spine2: 'spine_02', Head: 'Head', LeftArm: 'upperarm_l', LeftForeArm: 'lowerarm_l', LeftHand: 'hand_l', RightArm: 'upperarm_r', RightForeArm: 'lowerarm_r', RightHand: 'hand_r' };

async function make(race) {
  const useQ = !!window.__QCHAR && race === 'terran';
  if (useQ) {
    await loadQ('terran');
    const c = new QCharacter(race, '#38f2ff', null);
    for (let i = 0; i < 200 && !c.q; i++) await new Promise((r) => setTimeout(r, 20));
    scene.add(c.group);
    const bones = {};
    if (c.q) for (const [n, q] of Object.entries(Q_NAMES)) bones[n] = c.q.bones.get(q);
    return { c, bones };
  }
  await loadRaceModel(race);
  const c = new Character(race, '#38f2ff', null);
  for (let i = 0; i < 100 && !c.model; i++) await new Promise((r) => setTimeout(r, 20));
  scene.add(c.group);
  const bones = {};
  if (c.model) c.model.scene.traverse((o) => { if (o.isBone) { const n = o.name.replace(/^mixamorig:?/, ''); if (BONES.includes(n)) bones[n] = o; } });
  return { c, bones };
}

const v = new THREE.Vector3();
function bonesWorld(bones) {
  const P = {};
  for (const [n, b] of Object.entries(bones)) { b.getWorldPosition(v); P[n] = [v.x, v.y, v.z]; }
  return P;
}

/** Rest-pose proportions of a race model (metres, world): for the per-race proportion table. */
export async function proportions(race) {
  const { c, bones } = await make(race);
  c.group.updateMatrixWorld(true);
  const P = bonesWorld(bones);
  const d = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1], P[a][2] - P[b][2]);
  const out = {
    race, model: !!c.model, height: +c.height.toFixed(3), hitbox: RACES[race].height,
    hipY: +P.LeftUpLeg[1].toFixed(3), thigh: +d('LeftUpLeg', 'LeftLeg').toFixed(3), shin: +d('LeftLeg', 'LeftFoot').toFixed(3),
    upperArm: +d('LeftArm', 'LeftForeArm').toFixed(3), foreArm: +d('LeftForeArm', 'LeftHand').toFixed(3),
    shoulderW: +d('LeftArm', 'RightArm').toFixed(3), hipW: +d('LeftUpLeg', 'RightUpLeg').toFixed(3),
    headY: +P.Head[1].toFixed(3), dims: c.loco.d,
  };
  scene.remove(c.group); c.dispose();
  return out;
}

// ------------------------------------------------------------------ scenarios (inputs on a 60 Hz clock)
// Each input(t) returns { f: forward wish, l: left wish (in the aim frame), sprint, jump, aimDelta (rad, added to the
// aim this frame) }. rows: sheet rows { name, view, from, to, every } (seconds; every: render every n-th frame).
const fwd = (t) => ({ f: 1, l: 0 });
export const SCENARIOS = {
  idle: { dur: 2.4, input: () => ({}), rows: [{ name: 'idle 0-2.4s', view: 'side', from: 0, to: 2.4, every: 12 }] },
  jog: {
    dur: 4.0, input: (t) => (t >= 0.3 && t < 3.0 ? fwd(t) : {}),
    rows: [
      { name: 'jog start (side)', view: 'side', from: 0.25, to: 0.98, every: 4 },
      { name: 'jog steady 60fps (side)', view: 'side', from: 2.0, to: 2.2, every: 1 },
      { name: 'jog stop (side)', view: 'side', from: 2.95, to: 3.68, every: 4 },
      { name: 'jog chase cam', view: 'chase', from: 1.8, to: 2.53, every: 4 },
      { name: 'jog others (side)', view: 'others', from: 2.0, to: 2.73, every: 4 },
    ],
  },
  sprint: {
    dur: 4.0, input: (t) => (t >= 0.3 && t < 3.0 ? { ...fwd(t), sprint: true } : {}),
    rows: [
      { name: 'sprint steady (side)', view: 'side', from: 2.0, to: 2.73, every: 4 },
      { name: 'sprint 60fps (side)', view: 'side', from: 2.0, to: 2.2, every: 1 },
      { name: 'sprint chase cam', view: 'chase', from: 2.0, to: 2.73, every: 4 },
      { name: 'sprint stop (side)', view: 'side', from: 2.95, to: 3.68, every: 4 },
    ],
  },
  strafe: {
    dur: 3.0, input: (t) => (t >= 0.3 && t < 2.5 ? { f: 0, l: 1 } : {}),
    rows: [{ name: 'strafe left (front)', view: 'front', from: 1.4, to: 2.13, every: 4 }, { name: 'strafe chase cam', view: 'chase', from: 1.4, to: 2.13, every: 4 }],
  },
  strafer: {
    dur: 3.0, input: (t) => (t >= 0.3 && t < 2.5 ? { f: 0, l: -1 } : {}),
    rows: [{ name: 'strafe right (front)', view: 'front', from: 1.4, to: 2.13, every: 4 }, { name: 'strafe right chase cam', view: 'chase', from: 1.4, to: 2.13, every: 4 }],
  },
  flick: {   // Q.1b: the direction flips every 0.5 s: forward, left, back, right, back-left, forward-right (no spinning)
    dur: 4.0, input: (t) => { const k = Math.floor(Math.max(0, t - 0.3) / 0.5); const d = [[1, 0], [0, 1], [-1, 0], [0, -1], [-1, 1], [1, -1], [-1, -1], [1, 1]][k % 8]; return t >= 0.3 && t < 3.8 ? { f: d[0], l: d[1] } : {}; },
    rows: [{ name: 'direction flicks (front 3/4)', view: 'front3q', from: 0.3, to: 3.8, every: 14 }, { name: 'direction flicks (chase cam)', view: 'chase', from: 0.3, to: 3.8, every: 14 }],
  },
  backpedal: {
    dur: 3.0, input: (t) => (t >= 0.3 && t < 2.5 ? { f: -1, l: 0 } : {}),
    rows: [{ name: 'backpedal (side)', view: 'side', from: 1.4, to: 2.13, every: 4 }, { name: 'backpedal chase cam', view: 'chase', from: 1.4, to: 2.13, every: 4 }],
  },
  turn: {   // standing mouse flick 90 deg, then a 180 deg turn the other way
    dur: 2.6, input: (t) => ({ aimDelta: t >= 0.3 && t < 0.55 ? (Math.PI / 2) * DT / 0.25 : t >= 1.3 && t < 1.8 ? -Math.PI * DT / 0.5 : 0 }),
    rows: [{ name: 'turn in place (front-fixed)', view: 'fixed', from: 0.25, to: 2.45, every: 11 }],
  },
  runturn: {   // jogging while the aim sweeps 180 deg in 1.2 s (wish forward follows the aim)
    dur: 3.2, input: (t) => (t >= 0.3 && t < 3.0 ? { ...fwd(t), aimDelta: t >= 1.2 && t < 2.4 ? Math.PI * DT / 1.2 : 0 } : {}),
    rows: [{ name: 'running turn (fixed cam)', view: 'fixedFar', from: 1.0, to: 2.65, every: 8 }],
  },
  jump: {
    dur: 2.0, input: (t) => ({ jump: t >= 0.3 && t < 0.32 }),
    rows: [{ name: 'standing jump + land (side)', view: 'side', from: 0.25, to: 1.4, every: 6 }],
  },
  land: {   // a running jump and the landing back into the jog
    dur: 3.0, input: (t) => (t >= 0.3 && t < 2.8 ? { ...fwd(t), jump: t >= 1.3 && t < 1.32 } : {}),
    rows: [{ name: 'running jump (side)', view: 'side', from: 1.25, to: 2.35, every: 6 }, { name: 'running jump others', view: 'others', from: 1.25, to: 2.35, every: 6 }],
  },
  melee: {   // blade slash standing and while jogging (M.3d: wind-up, strike, recover on the weapon arm)
    dur: 2.8, weapon: 'blade', input: (t) => (t >= 1.5 && t < 2.8 ? fwd(t) : {}), events: [{ t: 0.3, kind: 'swing' }, { t: 1.9, kind: 'swing' }],
    rows: [{ name: 'blade slash standing (front 3/4)', view: 'front3q', from: 0.25, to: 0.85, every: 3 }, { name: 'blade slash standing (side)', view: 'side', from: 0.25, to: 0.85, every: 3 }, { name: 'blade slash jogging (side)', view: 'side', from: 1.85, to: 2.45, every: 3 }],
  },
  heavy: {   // Breaker: the slow overhead blow
    dur: 2.0, weapon: 'breaker', input: () => ({}), events: [{ t: 0.3, kind: 'swing' }],
    rows: [{ name: 'breaker heavy blow (front 3/4)', view: 'front3q', from: 0.25, to: 1.25, every: 5 }, { name: 'breaker heavy blow (side)', view: 'side', from: 0.25, to: 1.25, every: 5 }],
  },
  lunge: {   // melee.dash: a quick thrust
    dur: 1.6, weapon: 'blade', input: () => ({}), events: [{ t: 0.3, kind: 'swing', special: 'melee.dash' }],
    rows: [{ name: 'lunge thrust (front 3/4)', view: 'front3q', from: 0.25, to: 0.85, every: 3 }, { name: 'lunge thrust (side)', view: 'side', from: 0.25, to: 0.85, every: 3 }],
  },
  stagger: {   // melee.stagger: a crushing blow
    dur: 2.0, weapon: 'arcblade', input: () => ({}), events: [{ t: 0.3, kind: 'swing', special: 'melee.stagger' }],
    rows: [{ name: 'stagger blow (front 3/4)', view: 'front3q', from: 0.25, to: 1.05, every: 4 }, { name: 'stagger blow (side)', view: 'side', from: 0.25, to: 1.05, every: 4 }],
  },
  ranged: {   // jog, release (ranged settle), fire 3 carbine shots at 6 shots/s, then a pistol
    dur: 2.8, weapon: 'carbine', input: (t) => (t >= 0.3 && t < 1.3 ? fwd(t) : {}), aimPitch: -0.35,
    events: [1.5, 1.667, 1.833].map((t) => ({ t, kind: 'recoil' })),
    rows: [{ name: 'carbine recoil, 3 shots (side)', view: 'side', from: 1.45, to: 2.2, every: 3 }, { name: 'carbine recoil (front 3/4)', view: 'front3q', from: 1.45, to: 2.2, every: 3 }],
  },
  recoilheavy: {   // one rail shot
    dur: 2.0, weapon: 'rail', input: () => ({}), events: [{ t: 0.5, kind: 'recoil' }],
    rows: [{ name: 'rail recoil (side)', view: 'side', from: 0.45, to: 1.05, every: 3 }],
  },
  aim: {   // standing, the aim sweeps up 50 deg and down 50 deg: the weapon arm, head and torso follow the pitch
    dur: 2.4, weapon: 'carbine', input: () => ({}), pitchAt: (t) => (t < 0.4 ? 0 : t < 1.0 ? ((t - 0.4) / 0.6) * 0.9 : t < 1.8 ? 0.9 - ((t - 1.0) / 0.8) * 1.8 : -0.9),
    rows: [{ name: 'aim pitch up then down (side)', view: 'side', from: 0.3, to: 2.3, every: 10 }, { name: 'aim pitch (front 3/4)', view: 'front3q', from: 0.3, to: 2.3, every: 10 }],
  },
  hit: {   // standing, a light hit from the front (attacker at +z) and a heavy hit from the left while jogging
    dur: 2.0, input: (t) => (t >= 1.0 ? fwd(t) : {}), hits: [0.3, 1.5],
    events: [{ t: 0.3, kind: 'flinch', frac: 0.07, from: [0, 5] }, { t: 1.5, kind: 'flinch', frac: 0.3, from: [4, 0] }],
    rows: [{ name: 'light hit from the front, standing (side)', view: 'side', from: 0.25, to: 0.85, every: 3 }, { name: 'heavy hit from the left, jogging (front 3/4)', view: 'front3q', from: 1.45, to: 2.0, every: 3 }, { name: 'heavy hit from the left, jogging (fixed far)', view: 'fixedFar', from: 1.45, to: 2.0, every: 3 }],
  },
  death: {   // jog, then die from a hit from the front: falls onto its back
    dur: 3.0, input: (t) => (t < 0.8 ? fwd(t) : {}), dieAt: 0.8, dieFrom: [0, 6],
    rows: [{ name: 'death from the front (side)', view: 'side', from: 0.75, to: 2.2, every: 6 }, { name: 'death from the front (front 3/4)', view: 'front3q', from: 0.75, to: 2.2, every: 6 }],
  },
  deathback: {   // shot in the back while standing: falls forward
    dur: 3.0, input: () => ({}), dieAt: 0.5, dieFrom: [0, -6],
    rows: [{ name: 'death from behind (side)', view: 'side', from: 0.45, to: 1.9, every: 6 }],
  },
  deathside: {   // hit from the left while jogging
    dur: 3.0, input: (t) => (t < 0.8 ? fwd(t) : {}), dieAt: 0.8, dieFrom: [5, 0],
    rows: [{ name: 'death from the left (front 3/4)', view: 'front3q', from: 0.75, to: 2.2, every: 6 }, { name: 'death from the left (fixed far)', view: 'fixedFar', from: 0.75, to: 2.2, every: 6 }],
  },
};

const flat = { heightAt: () => 0 };

/**
 * When each 20 Hz snapshot reaches the page (ms), for tick times ts (ms). Since M.3a game.js stamps a snapshot with the
 * server's msg.time mapped onto the local clock (ServerClock), so arrival jitter only sizes the interpolation delay;
 * before that it stamped with performance.now() on arrival and the jitter became motion.
 *  - 'ideal':  evenly spaced.
 *  - 'online': 40 ms latency, |N| about 6 ms of jitter, 1 in 12 late by 40-90 ms (in order: one socket).
 *  - 'solo':   net.js runs the in-page Match from setInterval(25 ms) with an accumulator; timers only fire between
 *              frames, the page renders a frame every 16.7 ms that keeps the main thread busy for 9-14 ms, and one frame
 *              in 40 hitches (45-90 ms). Ticks that pile up are caught up two at a
 *              time (net.js planSoloTicks).
 */
const SOLO_CATCH_UP = 2;   // INTERP.soloCatchUp
export function arrivalTimes(ts, model, seed) {
  const rand = rng(seed);
  if (model === 'ideal') return ts.map((t) => t + 40);
  if (model === 'online') {
    const a = ts.map((t) => { const g = (rand() + rand() + rand() - 1.5) * 10; return t + 40 + Math.abs(g) + (rand() < 1 / 12 ? 40 + rand() * 50 : 0); });
    for (let i = 1; i < a.length; i++) a[i] = Math.max(a[i], a[i - 1] + 1);
    return a;
  }
  // solo: simulate the main thread (frames busy for part of every 16.7 ms; timers fire only when it is free)
  const busy = [];
  for (let ft = ts[0] - 100; ft < ts[ts.length - 1] + 1000; ft += 1000 / 60) busy.push([ft, ft + 9 + rand() * 5 + (rand() < 1 / 40 ? 45 + rand() * 45 : 0)]);
  let bi = 0;
  const free = (t) => { while (bi < busy.length && busy[bi][1] <= t) bi++; return bi < busy.length && t >= busy[bi][0] ? busy[bi][1] : t; };
  const out = [];
  let sched = ts[0], last = ts[0], acc = 0;
  while (out.length < ts.length) {
    sched += 25;
    const fire = Math.max(free(sched), last);
    acc = Math.min(acc + (fire - last), 500); last = fire;
    for (let n = 0; acc >= 50 && (n < SOLO_CATCH_UP || acc >= 150) && out.length < ts.length; n++) { acc -= 50; out.push(fire); }   // net.js planSoloTicks: a few at a time
    if (fire > sched) sched = fire - ((fire - sched) % 25);                     // setInterval does not repeat missed calls
  }
  return out;
}

/** Render the character `c` from `view` into the sheet ctx at (x, y). */
function shoot(view, c, ctx, x, y, label, chase) {
  const h = c.height, g = c.group.position, aim = c.group.rotation.y;
  const d = h * 2.3 + 1.4;
  const fx = Math.sin(aim), fz = Math.cos(aim), lx = Math.cos(aim), lz = -Math.sin(aim);
  let cam = sideCam;
  const y0 = g.y;   // cameras follow the body up in a jump
  if (view === 'side' || view === 'others') { cam.position.set(g.x + lx * d, y0 + h * 0.5, g.z + lz * d); cam.lookAt(g.x, y0 + h * 0.45, g.z); }
  else if (view === 'front') { cam.position.set(g.x + fx * d, y0 + h * 0.5, g.z + fz * d); cam.lookAt(g.x, y0 + h * 0.45, g.z); }
  else if (view === 'front3q') { cam.position.set(g.x + (fx + lx) * 0.72 * d, y0 + h * 0.55, g.z + (fz + lz) * 0.72 * d); cam.lookAt(g.x, y0 + h * 0.45, g.z); }
  else if (view === 'fixed') { cam.position.set(g.x, h * 0.55, g.z + d); cam.lookAt(g.x, h * 0.45, g.z); }
  else if (view === 'fixedFar') { cam.position.set(g.x + d * 1.6, h * 0.9, g.z); cam.lookAt(g.x, h * 0.45, g.z); }
  else if (view === 'chase') cam = chase;
  grid.position.set(0, 0.002, 0);
  renderer.render(scene, cam);
  ctx.drawImage(renderer.domElement, x, y);
  ctx.fillStyle = '#fff'; ctx.font = '11px monospace';
  ctx.fillText(label, x + 3, y + 12);
}

/**
 * Run every scenario for one race. Returns { sheets: { scenario: PNG data URL }, frames: { scenario: [row] }, cam }.
 * Each frame row: { t, view: 'local' | 'others', ... } with bone world positions and solver state.
 */
export async function captureRace(race, names = Object.keys(SCENARIOS), { seed = 7, arrival = 'solo' } = {}) {
  const local = await make(race), others = await make(race);
  const R = RACES[race], body = raceBody(R);
  const sheets = {}, frames = {};
  for (const name of names) {
    const S = SCENARIOS[name];
    const n = Math.round(S.dur / DT);
    // ---- server-side copy for the snapshot path: 20 Hz ticks, rounded like Match.snapshot (r2)
    const r2 = (x) => Math.round(x * 100) / 100;
    const snaps = [];
    {
      const b = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
      let aim = 0;
      for (let k = 0; k * 0.05 < S.dur + 0.3; k++) {
        const t = k * 0.05;
        // inputs are sampled at the tick (aimDelta integrated over the tick's 3 frames)
        let ad = 0; for (let j = 0; j < 3; j++) ad += S.input(t + j * DT).aimDelta || 0;
        const inp = S.input(t);
        aim += ad;
        const f = inp.f || 0, l = inp.l || 0, m = Math.hypot(f, l) || 1;
        const wx = (Math.sin(aim) * f + Math.cos(aim) * l) / m, wz = (Math.cos(aim) * f - Math.sin(aim) * l) / m;
        if (!(S.dieAt && t >= S.dieAt)) moveBody(b, wx, wz, !!inp.sprint, !!inp.jump, 0.05, R, flat, null, body);
        snaps.push({ t: k * 50, x: r2(b.pos.x), y: r2(b.pos.y), z: r2(b.pos.z), r: r2(aim), pi: r2(S.pitchAt ? S.pitchAt(t) : S.aimPitch !== undefined && t > 1.4 ? S.aimPitch : 0), a: b.onGround ? 2 : 3 });
      }
    }
    const arrivals = arrivalTimes(snaps.map((s) => s.t), arrival, seed + name.length * 31);
    const buf = new SnapshotBuffer(), clock = new ServerClock();
    let nextSnap = 0;
    // pre-roll the snapshot clock so the buffer has history (the body was standing for a while before t = 0)
    for (let k = -20; k < 0; k++) buf.push(clock.stamp(k * 50, k * 50 + 40), { ...snaps[0], t: k * 50 }, k * 50 + 40);

    // ---- local body
    const b = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true };
    let aim = 0, pitch = 0;
    for (const C of [local.c, others.c]) { C.group.position.set(0, 0, 0); C.group.rotation.set(0, 0, 0); C.group.visible = true; C.revive(); }
    if (local.c.look) { local.c.look.flashT = Infinity; local.c.look.update(0, 0); }
    const soldier = { pos: new THREE.Vector3(), yaw: Math.PI, pitch: 0 };
    const game = { trace: () => ({ t: 1e9 }), terrain: flat, race: R };
    const rig = new CameraRig(game, soldier);
    rig.dist = rig.zoomTarget = rig.actual = 6; rig.shoulder = 0;   // straight behind the body
    // the weapon in the right hand, as game.setGun does (Character.setWeapon); every scenario carries one (default carbine)
    const wid = S.weapon || 'carbine';
    const gun = gunModel(wid, 0);
    local.c.setWeapon(gun);
    others.c.setWeapon(gunModel(wid, 0));
    let dying = 0;
    const fire = (C, e) => {
      if (e.kind === 'swing') C.swing(wid, e.special || null);
      else if (e.kind === 'recoil') C.recoil(wid);
      else if (e.kind === 'flinch') C.flinch(e.frac, [C.group.position.x + e.from[0], C.group.position.z + e.from[1]]);
    };
    // sheet layout
    const rows = S.rows.map((r) => { const fs = []; for (let f = Math.round(r.from / DT); f <= Math.round(r.to / DT) && f < n; f += r.every) fs.push(f); return { ...r, fs }; });
    const cols = Math.max(...rows.map((r) => r.fs.length));
    const sheet = document.createElement('canvas');
    sheet.width = cols * TW; sheet.height = rows.length * TH + 20;
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, sheet.width, sheet.height);
    const want = new Map();
    rows.forEach((r, ri) => r.fs.forEach((f, ci) => { if (!want.has(f)) want.set(f, []); want.get(f).push({ ri, ci, view: r.view }); }));
    const out = [];
    let camScreen = null;
    for (let f = 0; f < n; f++) {
      const t = f * DT;
      const inp = S.input(t);
      aim += inp.aimDelta || 0;
      if (S.pitchAt) pitch = S.pitchAt(t);
      else if (S.aimPitch !== undefined && t > 1.4) pitch = S.aimPitch;
      const dead = S.dieAt && t >= S.dieAt;
      // ---- local: shared physics + game.updateMyBody
      const fw = inp.f || 0, lw = inp.l || 0, m = Math.hypot(fw, lw) || 1;
      const wx = (Math.sin(aim) * fw + Math.cos(aim) * lw) / m, wz = (Math.cos(aim) * fw - Math.sin(aim) * lw) / m;
      let speed = 0;
      if (!dead) speed = moveBody(b, wx, wz, !!inp.sprint, !!inp.jump, DT, R, flat, null, body);
      const lc = local.c;
      if (!dead) {
        lc.group.position.set(b.pos.x, b.pos.y, b.pos.z);
        lc.group.rotation.y = aim;
        lc.animate(DT, speed, !b.onGround, { real: true, vy: b.vel.y, groundAt: flat.heightAt, pitch });
      } else {
        // game.updateBodies for a dead body: Character.die once, then animate folds it down; dissolve from the dying timer
        if (!dying) lc.die([b.pos.x + S.dieFrom[0], b.pos.z + S.dieFrom[1]]);
        dying += DT;
        lc.animate(DT, 0, false);
      }
      for (const e of S.events || []) if (Math.abs(e.t - t) < DT / 2) { fire(lc, e); if (!dead) fire(others.c, e); }
      if (S.hits?.some((s) => Math.abs(s - t) < DT / 2)) lc.look?.hit();
      lc.look?.update(DT, dying);
      // the chase camera (soldier.yaw is the camera's; the body faces yaw + PI)
      soldier.pos.set(b.pos.x, b.pos.y, b.pos.z); soldier.yaw = aim - Math.PI;
      rig.update(DT, speed > 0.5);
      rig.place(chaseCam, DT);
      chaseCam.updateMatrixWorld(true);
      lc.group.updateMatrixWorld(true);
      // ---- others: snapshots that have arrived by now, sampled at render time
      const now = t * 1000;
      while (nextSnap < snaps.length && arrivals[nextSnap] <= now) { buf.push(clock.stamp(snaps[nextSnap].t, arrivals[nextSnap]), snaps[nextSnap], arrivals[nextSnap]); nextSnap++; }
      const oc = others.c;
      const s = buf.sample(now);
      if (s && !dead) {
        oc.group.position.set(s.x, s.y, s.z);
        oc.group.rotation.set(0, s.r, 0);
        oc.animate(DT, 0, s.a === 3, { real: true, groundAt: flat.heightAt, pitch: s.pi });
      } else if (dead) {
        if (!oc.act.dead) oc.die([oc.group.position.x + S.dieFrom[0], oc.group.position.z + S.dieFrom[1]]);
        oc.animate(DT, 0, false);
      }
      oc.group.updateMatrixWorld(true);
      // ---- sample
      const PL = bonesWorld(local.bones), PO = bonesWorld(others.bones);
      const hip = new THREE.Vector3(...(PL.Hips || [0, 1, 0])).project(chaseCam);
      camScreen = [hip.x * 225, hip.y * 270];   // pixels of the 1080p frame
      const lo = lc.loco, oo = oc.loco;
      out.push({
        t: +t.toFixed(4), aim, speed, vy: b.vel.y, ground: b.onGround, px: b.pos.x, py: b.pos.y, pz: b.pos.z,
        L: { P: PL, anc: lo.legs.map((g) => [g.ax, g.az, g.ox, g.oz, g.hx, g.hz]), pl: lo.legs.map((g) => g.planted), phi: lo.phi, clock: lo.clockOn, back: lo.backward, legWorld: lo.legWorld, lspeed: lo.speed, lean: lo.pose.lean, pelvisY: lo.pose.pelvisY, chestYaw: lo.pose.chestYaw, legYaw: lo.pose.legYaw },
        O: { P: PO, pl: oo.legs.map((g) => g.planted), phi: oo.phi, clock: oo.clockOn, back: oo.backward, lspeed: oo.speed, gx: oc.group.position.x, gz: oc.group.position.z, aim: oc.group.rotation.y, extrap: buf.out.extrapolated },
        gun: gun ? gun.getWorldPosition(v).toArray() : null, dying,
        cam: { px: chaseCam.position.x, py: chaseCam.position.y, pz: chaseCam.position.z, sx: camScreen[0], sy: camScreen[1] },
      });
      // ---- render requested tiles
      const jobs = want.get(f);
      if (jobs) for (const j of jobs) {
        const isO = j.view === 'others';
        local.c.group.visible = !isO; others.c.group.visible = isO;
        const C = isO ? oc : lc;
        const pl = C.loco.legs.map((g) => (g.planted ? 'P' : '-')).join('');
        shoot(j.view, C, ctx, j.ci * TW, j.ri * TH, `${t.toFixed(3)}s ${pl} ${(isO ? C.loco.speed : speed).toFixed(1)}m/s`, chaseCam);
        local.c.group.visible = true; others.c.group.visible = true;
        if (j.ci === 0) { ctx.fillStyle = '#ffd27a'; ctx.font = 'bold 11px monospace'; ctx.fillText(rows[j.ri].name, j.ci * TW + 3, j.ri * TH + TH - 6); }
      }
    }
    ctx.fillStyle = '#ccc'; ctx.font = '13px monospace';
    ctx.fillText(`${race} / ${name}: label = time, legs L R (P planted, - swinging), speed. Grid 0.5 m.`, 6, sheet.height - 6);
    sheets[name] = sheet.toDataURL('image/png');
    frames[name] = out;
    local.c.setWeapon(null); others.c.setWeapon(null);
    local.c.group.rotation.set(0, 0, 0);
  }
  for (const C of [local.c, others.c]) { scene.remove(C.group); C.dispose(); }
  return { sheets, frames, model: !!(local.c.model || local.c.q) };
}
