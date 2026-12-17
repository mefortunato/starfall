// In-page half of tools/q2-sheet.mjs (Q.2): contact sheets of the old MakeHuman soldier (top row of each pair) against the Quaternius
// soldier (bottom row) doing idle, run, strafe, backpedal, turn in place, melee swing, firing recoil, a hit and death, for both factions,
// and the foot-slide measurement that tunes Q_MOTION.nominal. Drives the real QCharacter / Character the way game.js does (the group is
// moved in the world and the character reads its own speed from that).
import * as THREE from 'three';
import { Character } from '/src/character.js';
import { QCharacter, loadQ } from '/src/q-character.js';
import { loadRaceModel } from '/src/humanmodel.js';
import { gunModel } from '/src/viewmodel.js';
import { Q_MOTION } from '/src/q-character-data.js';
import { GEAR_FAMILIES, fullSetWorn } from '/src/gear-data.js';
import { getRace } from '../shared/races.js';

let TW = 190, TH = 250;
const DT = 1 / 60;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(TW, TH, false); renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#262b35');
scene.add(new THREE.HemisphereLight('#d8e4ff', '#6a5a40', 1.7));
const key = new THREE.DirectionalLight('#fff0dc', 3.0); key.position.set(3, 5, 4); scene.add(key);
const rim = new THREE.DirectionalLight('#9fc4ff', 1.4); rim.position.set(-4, 3, -4); scene.add(rim);
const grid = new THREE.GridHelper(40, 80, '#7a8296', '#3a404c'); scene.add(grid);
const cam = new THREE.PerspectiveCamera(30, TW / TH, 0.05, 100);
export const COLORS = { aurex: '#ffcf5a', unbound: '#ff6a2a' };
const TEAM = { aurex: 0, unbound: 1 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function build(kind, faction, race = 'terran', weapon = 'carbine', opts = {}) {
  let c;
  if (kind === 'q') { c = new QCharacter(race, COLORS[faction], null, { faction, ...opts }); for (let i = 0; i < 300 && !c.q; i++) await sleep(20); }
  else { await loadRaceModel(race); c = new Character(race, COLORS[faction], null, { faction }); for (let i = 0; i < 200 && !c.model; i++) await sleep(20); }
  c.setWeapon(gunModel(weapon, TEAM[faction]));
  c.kind = kind; c.team = TEAM[faction];
  scene.add(c.group);
  c.group.position.set(0, 0, 0);
  return c;
}
export function drop(c) { scene.remove(c.group); c.dispose(); }

/** Scenario scripts: per frame (t seconds) set the group's position / aim and fire the events. `v` = [forward, left] velocity. */
const SCEN = {
  idle: { dur: 1.2, tiles: [0.1, 0.4, 0.7, 1.0] },
  run: { dur: 1.4, tiles: [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3], v: () => [8.5, 0] },
  sprint: { dur: 1.4, tiles: [0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.2, 1.3], v: () => [13, 0] },
  strafe: { dur: 1.6, tiles: [0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5], v: () => [0, 8.5] },
  backpedal: { dur: 1.6, tiles: [0.8, 0.9, 1.0, 1.1, 1.2, 1.3, 1.4, 1.5], v: () => [-6, 0] },
  turn: { dur: 1.6, tiles: [0.2, 0.5, 0.7, 0.9, 1.1, 1.3, 1.5], aim: (t) => (t < 0.3 ? 0 : Math.min(2.2, (t - 0.3) * 3.2)) },
  melee: { dur: 1.0, tiles: [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.7, 0.9], weapon: 'blade', events: [[0.1, (c) => c.swing('blade')]] },
  hammer: { dur: 1.2, tiles: [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 1.0, 1.15], weapon: 'breaker', events: [[0.1, (c) => c.swing('breaker')]] },
  meleerun: { dur: 1.6, tiles: [0.5, 0.65, 0.8, 0.95, 1.1, 1.25, 1.4, 1.55], weapon: 'blade', v: () => [8.5, 0], events: [[0.7, (c) => c.swing('blade')]] },
  recoil: { dur: 0.5, tiles: [0.08, 0.12, 0.16, 0.2, 0.26, 0.34, 0.44], events: [[0.1, (c) => c.recoil('carbine')]] },
  hit: { dur: 0.8, tiles: [0.08, 0.12, 0.16, 0.22, 0.3, 0.4, 0.5, 0.7], events: [[0.1, (c) => c.flinch(0.35, [0, 6])]] },
  death: { dur: 2.2, tiles: [0.1, 0.3, 0.5, 0.7, 0.9, 1.2, 1.6, 2.1], events: [[0.1, (c) => c.die([0, 6])]] },
};
export const SCENARIOS = Object.keys(SCEN);

const label = (g, text, x, y) => { g.fillStyle = '#fff'; g.font = 'bold 13px sans-serif'; g.fillText(text, x, y); };

/** Play a scenario on character `c`; returns its tile canvases (frames at the scenario's times, camera on the body from 3/4 front). */
export function play(c, name, az = 0.9) {
  const S = SCEN[name], tiles = [];
  if (S.weapon && c.setWeapon) c.setWeapon(gunModel(S.weapon, c.team));
  c.group.position.set(0, 0, 0); c.group.rotation.y = 0; c.relocate(); c.revive?.();
  const ev = (S.events || []).map(([t, f]) => ({ t, f, done: false }));
  let z = 0, x = 0, yaw = 0, pitch = 0;
  const v = S.v ? S.v() : [0, 0], n = Math.round(S.dur / DT);
  // warm up: the velocity filter and the legs need a moment on the very first frames
  for (let i = 0; i <= n; i++) {
    const t = i * DT;
    yaw = S.aim ? S.aim(t) : 0;
    x += v[1] * DT; z += v[0] * DT;
    c.group.position.set(x, 0, z); c.group.rotation.y = yaw;
    for (const e of ev) if (!e.done && t >= e.t) { e.done = true; e.f(c); }
    c.animate(DT, 0, false, { real: true, pitch });
    const k = S.tiles.findIndex((tt) => Math.abs(tt - t) < DT / 2);
    if (k >= 0) tiles.push(snap(c, az, `${name} ${t.toFixed(2)}s`));
  }
  if (S.weapon && c.setWeapon) c.setWeapon(gunModel('carbine', c.team));
  return tiles;
}

function snap(c, az, text) {
  const p = c.group.position;
  const h = Math.max(c.height || 1.9, 1.9);
  cam.position.set(p.x + Math.sin(az) * h * 2.2, h * 0.62, p.z + Math.cos(az) * h * 2.2);
  cam.lookAt(p.x, h * 0.5, p.z);
  renderer.render(scene, cam);
  const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
  const g = cv.getContext('2d'); g.drawImage(renderer.domElement, 0, 0);
  label(g, text, 6, 14);
  return cv;
}

/** A sheet for one scenario and faction: row 1 old model, row 2 Quaternius soldier. Returns a PNG data URL. */
export async function sheet(name, faction, race = 'terran', az = 0.9) {
  const rows = [];
  for (const kind of ['old', 'q']) {
    const c = await build(kind, faction, race);
    const tiles = play(c, name, az);
    drop(c);
    rows.push({ kind, tiles });
  }
  const cols = Math.max(...rows.map((r) => r.tiles.length));
  const cv = document.createElement('canvas'); cv.width = cols * TW; cv.height = rows.length * TH + 22;
  const g = cv.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, cv.width, cv.height);
  label(g, `${name}, ${faction}, ${race}: old model (top) and Quaternius soldier (bottom)`, 6, 15);
  rows.forEach((r, ri) => r.tiles.forEach((t, ci) => g.drawImage(t, ci * TW, 22 + ri * TH)));
  return cv.toDataURL('image/png');
}

// ------------------------------------------------------------------ foot slide

const _a = new THREE.Vector3();
/**
 * Walk a Quaternius soldier on the spot (treadmill) at ground speed `sp` for `secs`, and measure the stance foot (the lower foot):
 * `footV` is its mean speed against the body (m/s, should equal `sp` when nothing slides), `slide` the mean |footV(t) - sp| over stance
 * frames, `lift` how often both feet are off the ground (fraction), `ts` the clip speed used.
 */
export async function slide(race, sp, secs = 4) {
  const c = await build('q', 'aurex', race, 'carbine');
  c.group.position.set(0, 0, 0);
  const feet = ['foot_l', 'foot_r', 'ball_l', 'ball_r'].map((nme) => c.q.bones.get(nme));
  const rec = [];
  for (let i = 0; i < Math.round((secs + 1) / DT); i++) {
    c.animate(DT, sp, false);
    if (i * DT < 1) continue;
    c.group.updateMatrixWorld(true);
    rec.push(feet.map((f) => { f.getWorldPosition(_a); return [_a.x, _a.y, _a.z]; }));   // ankle l, ankle r, ball l, ball r
  }
  // a foot is planted when its ankle or its toe is on its own lowest height (heel strike, flat, toe off): the Gaussian weight (2 cm) of
  // the lower of the two heights over their minima; the planted foot's travel along z per second is the speed the clip covers.
  const gnd = [0, 1, 2, 3].map((k) => Math.min(...rec.map((r) => r[k][1])));
  const hgt = (r, k) => Math.min(r[k][1] - gnd[k], r[k + 2][1] - gnd[k + 2]);
  let W = 0, V = 0, E = 0, both = 0;
  for (const r of rec) if (hgt(r, 0) > 0.05 && hgt(r, 1) > 0.05) both++;
  for (let i = 1; i < rec.length; i++) for (let k = 0; k < 2; k++) {
    const h = Math.max(hgt(rec[i], k), hgt(rec[i - 1], k)), w = Math.exp(-((h / 0.02) ** 2));
    const v = -(rec[i][k][2] - rec[i - 1][k][2]) / DT;
    W += w; V += w * v; E += w * (v - sp) ** 2;
  }
  const med = W > 0 ? V / W : null;
  const slideM = W > 0 ? Math.sqrt(E / W) : null;
  const vs = { length: Math.round(W) };
  const clip = sp <= Q_MOTION.speedAt.walk ? 'walk' : sp <= Q_MOTION.speedAt.jog * c.race.speed ? 'jog' : 'sprint', ts = c.q.acts.lower[clip].getEffectiveTimeScale();
  const out = { race, sp, clip, ts: +ts.toFixed(2), clipV: med && +(med / ts).toFixed(2), footV: med && +med.toFixed(3), slide: slideM && +slideM.toFixed(3), slidePct: slideM && +(100 * slideM / sp).toFixed(1), flight: +(both / rec.length).toFixed(2), n: vs.length };
  drop(c);
  return out;
}

/** Debug: foot (ankle) z and y over a jog cycle on the treadmill. */
export async function feetTrace(sp, n = 40) {
  const c = await build('q', 'aurex', 'terran', 'carbine');
  const feet = ['foot_l', 'foot_r'].map((nme) => c.q.bones.get(nme)), out = [];
  for (let i = 0; i < 120 + n; i++) { c.animate(DT, sp, false); if (i >= 120) { c.group.updateMatrixWorld(true); out.push(feet.flatMap((f) => { f.getWorldPosition(_a); return [+_a.z.toFixed(3), +_a.y.toFixed(3)]; })); } }
  const hp = c.q.hips.getWorldPosition(new THREE.Vector3());
  const r = { hips: hp.toArray().map((v) => +v.toFixed(3)), scale: c.hbody.scale.toArray(), out };
  drop(c); return r;
}
import { Q_WEAPON } from '/src/q-character-data.js';
/** Debug: the sword stance for a list of extra hand turns, side by side (one PNG). */
export async function meleeTurns(list, az = 0.9) {
  const c = await build('q', 'aurex', 'terran', 'carbine');
  c.setWeapon(gunModel('blade', 0));
  const tiles = [];
  for (const t of list) { Q_WEAPON.meleeTurn = t; for (let i = 0; i < 40; i++) c.animate(DT, 0, false, { real: true }); tiles.push(snap(c, az, JSON.stringify(t))); }
  drop(c);
  const cv = document.createElement('canvas'); cv.width = tiles.length * TW; cv.height = TH;
  const g = cv.getContext('2d'); tiles.forEach((t, i) => g.drawImage(t, i * TW, 0));
  return cv.toDataURL('image/png');
}

// ------------------------------------------------------------------ Q.4: the four races in both factions

const size = (w, h) => { TW = w; TH = h; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
const sheetCanvas = (cols, rows, title) => {
  const cv = document.createElement('canvas'); cv.width = cols * TW; cv.height = rows * TH + 22;
  const g = cv.getContext('2d'); g.fillStyle = '#111'; g.fillRect(0, 0, cv.width, cv.height); label(g, title, 6, 15);
  return { cv, g, put: (t, c, r) => g.drawImage(t, c * TW, 22 + r * TH) };
};
const settle = (c, n = 30) => { for (let i = 0; i < n; i++) c.animate(DT, 0, false, { real: true }); };
const RACES = ['terran', 'graven', 'lumen', 'kestrel'];

/** Rows: the four races; columns: front, 3/4, side, back, for one faction. The camera frames the race's own height. */
export async function races(faction, azs = [0, 0.9, Math.PI / 2, Math.PI], opts = {}) {
  size(260, 360);
  const S = sheetCanvas(azs.length, RACES.length, `${faction}: terran, graven, lumen, kestrel (rows) x front, 3/4, side, back`);
  for (const [r, id] of RACES.entries()) {
    const c = await build('q', faction, id, 'carbine', { seed: opts.seed ?? 'sheet', ...opts });
    settle(c);
    azs.forEach((az, k) => S.put(snap(c, az, `${id} ${c.qlook.body} ${c.qlook.helm}`), k, r));
    drop(c);
  }
  size(190, 250);
  return S.cv.toDataURL('image/png');
}

/** The same race with `n` seeds: body, skin, hair and helm vary. */
export async function variation(race, faction, n = 8, az = 0.5) {
  size(190, 270);
  const S = sheetCanvas(n, 1, `${race} ${faction}: ${n} seeds`);
  for (let i = 0; i < n; i++) {
    const c = await build('q', faction, race, 'carbine', { seed: 100 + i });
    settle(c);
    S.put(snap(c, az, `${c.qlook.body} ${c.qlook.skin} ${c.qlook.hair} ${c.qlook.helm}`), i, 0);
    drop(c);
  }
  size(190, 250);
  return S.cv.toDataURL('image/png');
}

/** Rows: the four races, columns: the tiles of a scenario (run, melee, death...) for one faction. Checks plates through the body. */
export async function poses(name, faction) {
  size(170, 260);
  const rows = [];
  for (const id of RACES) { const c = await build('q', faction, id, 'carbine', { seed: 'sheet' }); rows.push(play(c, name)); drop(c); }
  const S = sheetCanvas(Math.max(...rows.map((r) => r.length)), rows.length, `${name}, ${faction}: terran, graven, lumen, kestrel`);
  rows.forEach((r, ri) => r.forEach((t, ci) => S.put(t, ci, ri)));
  size(190, 250);
  return S.cv.toDataURL('image/png');
}

/** The first-person arms of each race, for both factions and a long gun and a blade: rows = races, columns = faction x weapon. */
export async function arms(weapons = ['carbine', 'pistol', 'blade']) {
  const { ViewModel } = await import('/src/viewmodel.js');
  const { pickLook } = await import('/src/q-race-data.js');
  size(640, 400);
  const fcam = new THREE.PerspectiveCamera(75, 640 / 400, 0.08, 50);
  scene.add(fcam);
  const TWo = 640, THo = 400;
  size(300, 240);   // the sheet's tiles; each is the lower right of a 640 x 400 first-person frame
  const S = sheetCanvas(2 * weapons.length, RACES.length, `first-person arms: terran, graven, lumen, kestrel (rows); aurex then unbound x ${weapons.join(', ')}`);
  scene.remove(grid);
  for (const [r, id] of RACES.entries()) for (const [f, faction] of ['aurex', 'unbound'].entries()) for (const [w, weapon] of weapons.entries()) {
    const vm = new ViewModel(fcam, TEAM[faction]);
    vm.setArms(faction, pickLook(id, 7));
    vm.set(weapon); vm.switchT = 0;
    for (let i = 0; i < 6; i++) vm.update(0.016, 0, true);
    fcam.updateMatrixWorld(true);
    renderer.setSize(TWo, THo, false);
    renderer.render(scene, fcam);
    const cv = document.createElement('canvas'); cv.width = TW; cv.height = TH;
    const g = cv.getContext('2d'); g.drawImage(renderer.domElement, 300, 140, 340, 260, 0, 0, TW, TH); label(g, `${id} ${faction} ${weapon}`, 6, 14);
    S.put(cv, f * weapons.length + w, r);
    vm.arms?.group.removeFromParent(); fcam.remove(vm.root);
  }
  scene.add(grid); scene.remove(fcam);
  size(190, 250);
  return S.cv.toDataURL('image/png');
}

/** Head height against the match's head-hit line (`race.height * 0.8`) and the width against the hitbox radius, per race. */
export async function headCheck() {
  const out = [];
  for (const id of RACES) {
    const c = await build('q', 'aurex', id, 'carbine', { seed: 'sheet' });
    settle(c, 5);
    const m = c.measureHead(), box = new THREE.Box3().setFromObject(c.hbody);
    const ua = c.q.bones.get('upperarm_l').getWorldPosition(new THREE.Vector3()), ub = c.q.bones.get('upperarm_r').getWorldPosition(new THREE.Vector3());
    out.push({ race: id, height: +c.race.height.toFixed(2), rendered: +(m.height * c.race.height).toFixed(3), chin: +m.chin.toFixed(3), crown: +m.crown.toFixed(3), neckBase: +m.neckBase.toFixed(3), headHitLine: 0.8, lineVsChin: +(0.8 - m.chin).toFixed(3), shoulderSpan: +Math.abs(ua.x - ub.x).toFixed(2), hitboxDiameter: +(2 * c.race.radius).toFixed(2) });
    void box;
    drop(c);
  }
  return out;
}

/** Triangle counts per mesh role of every race in both factions (the budget). */
export async function tris() {
  const out = {};
  for (const faction of ['aurex', 'unbound']) for (const id of RACES) for (const seed of [1, 2, 3]) {
    const c = await build('q', faction, id, 'carbine', { seed: `t${seed}` });
    const t = { total: 0 };
    c.group.traverse((o) => { if (!o.isMesh || !o.visible) return; const n = (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3, k = o.name.startsWith('armour-') ? o.name : o.userData.qrole || 'x'; t[k] = (t[k] || 0) + n; t.total += n; });
    out[`${faction}/${id}/${seed}`] = Object.assign(t, { look: `${c.qlook.body} ${c.qlook.helm}` });
    drop(c);
  }
  return out;
}

/** G.4: Rows: bodysuit + 8 armor families; columns: front, 3/4, side, back. */
export async function gearFamilies(faction = 'aurex', tier = 3, azs = [0, 0.9, Math.PI / 2, Math.PI]) {
  size(220, 300);
  const fams = [null, ...Object.keys(GEAR_FAMILIES)];
  const S = sheetCanvas(azs.length, fams.length, `G.4 families (${faction}, T${tier}): bodysuit + 8 families x front, 3/4, side, back`);
  for (const [r, fam] of fams.entries()) {
    const worn = fam ? fullSetWorn(fam, tier) : {};
    const c = await build('q', faction, 'terran', 'carbine', { seed: 'sheet', worn });
    settle(c);
    azs.forEach((az, k) => S.put(snap(c, az, fam ? `${fam} T${tier}` : 'bodysuit'), k, r));
    drop(c);
  }
  size(190, 250);
  return S.cv.toDataURL('image/png');
}

/** G.4: Rows: 4 families; columns: tiers 1..5 at 3/4 view. */
export async function gearTiers(faction = 'aurex', fams = ['weave', 'aegis', 'kestrel', 'lumen'], az = 0.55) {
  size(210, 290);
  const tiers = [1, 2, 3, 4, 5];
  const S = sheetCanvas(tiers.length, fams.length, `G.4 tiers (${faction}): ${fams.join(', ')} x T1..T5`);
  for (const [r, fam] of fams.entries()) {
    for (const [col, t] of tiers.entries()) {
      const c = await build('q', faction, 'terran', 'carbine', { seed: 'sheet', worn: fullSetWorn(fam, t) });
      settle(c);
      S.put(snap(c, az, `${fam} T${t}`), col, r);
      drop(c);
    }
  }
  size(190, 250);
  return S.cv.toDataURL('image/png');
}

window.Q2 = { races, variation, poses, arms, headCheck, tris, gearFamilies, gearTiers, meleeTurns, feetTrace, build, drop, play, sheet, slide, SCENARIOS, Q_MOTION, getRace };
