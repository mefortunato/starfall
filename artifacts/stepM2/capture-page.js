// In-page half of artifacts/stepM2/capture.mjs (loaded through the Vite dev server as /@fs/...). Builds the real game
// Character (client/src/character.js: GLB model + locomotion.js), drives it on a fixed 60 Hz clock and
//   - samples every frame: bone world positions of hips, legs, feet, arms, hands; the solver's planted flags
//   - renders a contact sheet: side and front views at N evenly spaced phases of one gait cycle, per speed.
// Nothing here changes game code; the character runs on the spot (Character.locomote's treadmill mode, the same path
// the race picker uses) or, with `real`, actually moves through the world as in the game.

import * as THREE from 'three';
import { Character } from '/src/character.js';
import { loadRaceModel } from '/src/humanmodel.js';

const W = 260, H = 300;                 // one tile
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#20242c');
scene.add(new THREE.HemisphereLight('#d8d0ff', '#6a4a30', 2.0));
const key = new THREE.DirectionalLight('#ffe2c8', 2.6);
key.position.set(3, 5, 4);
scene.add(key);
// Ground with 0.25 m lines, so foot contact and height are readable.
const grid = new THREE.GridHelper(40, 160, '#596070', '#3a404c');
scene.add(grid);
const cam = new THREE.PerspectiveCamera(28, W / H, 0.05, 100);

const BONES = ['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
  'Spine2', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];

async function make(race) {
  await loadRaceModel(race);
  const c = new Character(race, '#38f2ff', null);
  for (let i = 0; i < 50 && !c.model; i++) await new Promise((r) => setTimeout(r, 20));
  scene.add(c.group);
  const bones = {};
  if (c.model) c.model.scene.traverse((o) => { if (o.isBone) { const n = o.name.replace(/^mixamorig:?/, ''); if (BONES.includes(n)) bones[n] = o; } });
  return { c, bones };
}

const v = new THREE.Vector3();
function sample(c, bones, t) {
  const P = {};
  for (const [n, b] of Object.entries(bones)) { b.getWorldPosition(v); P[n] = [v.x - c.group.position.x, v.y - c.group.position.y, v.z - c.group.position.z]; }
  const lo = c.loco;
  return { t, P, pl: lo.legs.map((l) => l.planted), pose: JSON.parse(JSON.stringify({ legs: lo.pose.legs, arms: lo.pose.arms, lean: lo.pose.lean, pelvisY: lo.pose.pelvisY })) };
}

/** Render the character from 'side' (its left, looking across the travel direction) or 'front'. */
function shoot(c, view, ctx, x, y, label) {
  const h = c.height, g = c.group.position;
  const d = h * 2.1 + 1.2;
  if (view === 'side') cam.position.set(g.x + d, g.y + h * 0.5, g.z);
  else cam.position.set(g.x, g.y + h * 0.5, g.z + d);
  cam.lookAt(g.x, g.y + h * 0.47, g.z);
  grid.position.set(Math.round(g.x * 4) / 4, 0.001, Math.round(g.z * 4) / 4);
  renderer.render(scene, cam);
  ctx.drawImage(renderer.domElement, x, y);
  ctx.fillStyle = '#fff'; ctx.font = '12px monospace';
  ctx.fillText(label, x + 4, y + 14);
}

/**
 * Run one race at each speed: warm up, find one gait cycle (left foot lift-off to lift-off), sample every frame of
 * two cycles and render `phases` frames of one cycle from the side and the front. Returns { sheet (PNG data URL),
 * runs: [{ speed, frames }] }.
 */
export async function captureRace(race, speeds, { phases = 8, warm = 3, real = false } = {}) {
  const { c, bones } = await make(race);
  const dt = 1 / 60;
  const cols = phases, rows = speeds.length * 2;
  const sheet = document.createElement('canvas');
  sheet.width = cols * W; sheet.height = rows * H + 24;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, sheet.width, sheet.height);
  const runs = [];
  let t = 0;
  const step = (speed) => {
    t += dt;
    if (real) c.group.position.z += speed * dt;             // move through the world, as in the game
    c.animate(dt, speed, false, real ? { real: true } : null);
    c.group.updateMatrixWorld(true);
  };
  for (let si = 0; si < speeds.length; si++) {
    const { speed, label } = speeds[si];
    c.relocate();
    for (let i = 0; i < warm * 60; i++) step(speed);
    // wait for a left lift-off, then record two cycles
    let prev = c.loco.legs[0].planted, guard = 0;
    while (guard++ < 600) { step(speed); const p = c.loco.legs[0].planted; if (prev && !p) break; prev = p; }
    const frames = [sample(c, bones, t)];
    const lifts = [0];
    prev = false;
    while (lifts.length < 3 && frames.length < 600) {
      step(speed);
      const p = c.loco.legs[0].planted;
      if (prev && !p) lifts.push(frames.length);
      prev = p;
      frames.push(sample(c, bones, t));
    }
    runs.push({ race, speed, label, frames, lifts });
    // contact sheet: replay the first cycle (deterministic) and render `phases` evenly spaced frames
    const cycleFrames = (lifts[1] || frames.length) - lifts[0];
    const want = new Set(Array.from({ length: phases }, (_, k) => Math.round((k * cycleFrames) / phases)));
    // rewind: re-run from a fresh plant to the same point (the solver is deterministic for a constant speed)
    c.relocate(); t = 0;
    for (let i = 0; i < warm * 60; i++) step(speed);
    prev = c.loco.legs[0].planted; guard = 0;
    while (guard++ < 600) { step(speed); const p = c.loco.legs[0].planted; if (prev && !p) break; prev = p; }
    let k = 0;
    for (let f = 0; f <= cycleFrames; f++) {
      if (f > 0) step(speed);
      if (!want.has(f)) continue;
      const pl = c.loco.legs.map((l) => (l.planted ? 'P' : 's')).join('');
      const ph = Math.round((f / cycleFrames) * 360);
      shoot(c, 'side', ctx, k * W, si * 2 * H, `${label} ${speed.toFixed(1)}m/s ${ph}deg L${pl[0]} R${pl[1]}`);
      shoot(c, 'front', ctx, k * W, (si * 2 + 1) * H, `front ${ph}deg`);
      k++;
    }
  }
  ctx.fillStyle = '#ccc'; ctx.font = '14px monospace';
  ctx.fillText(`${race}: one gait cycle (left lift-off to left lift-off) per row pair, side (character's left) and front; P planted, s swinging`, 6, sheet.height - 8);
  const dims = { ...c.loco.d };
  scene.remove(c.group);
  c.dispose();
  return { sheet: sheet.toDataURL('image/png'), runs, dims, model: !!c.model };
}

/** Compose PNG data URLs (e.g. screenshots) into a grid sheet. */
export async function compose(urls, cols, tileW, tileH, labels = []) {
  const rows = Math.ceil(urls.length / cols);
  const sheet = document.createElement('canvas');
  sheet.width = cols * tileW; sheet.height = rows * tileH;
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, sheet.width, sheet.height);
  for (let i = 0; i < urls.length; i++) {
    const img = new Image(); img.src = urls[i]; await img.decode();
    const x = (i % cols) * tileW, y = Math.floor(i / cols) * tileH;
    ctx.drawImage(img, x, y, tileW, tileH);
    if (labels[i]) { ctx.fillStyle = '#fff'; ctx.font = '13px monospace'; ctx.fillText(labels[i], x + 4, y + 15); }
  }
  return sheet.toDataURL('image/png');
}
