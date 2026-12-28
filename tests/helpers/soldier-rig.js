// Real soldiers without a browser: the game's own files (bodies, clips, weapons) are read from client/public and the real QCharacter and ViewModel are
// posed with them, so tests and tools measure the joints a player sees. Nothing is drawn; textures stay empty.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/public');
const real = globalThis.fetch, urlOf = (r) => String(r?.url ?? r);
globalThis.Request = class { constructor(url) { this.url = String(url); } };
globalThis.ProgressEvent ||= class extends Event {};
globalThis.fetch = async (r, o) => { const u = urlOf(r); return u.startsWith('/') ? new Response(fs.readFileSync(path.join(pub, u))) : real(r, o); };
THREE.TextureLoader.prototype.loadAsync = async () => new THREE.Texture();

const { QCharacter } = await import('../../client/src/q-character.js');
const { ViewModel, gunModel } = await import('../../client/src/viewmodel.js');
const { startArsenal } = await import('../../client/src/arsenal.js');
const { armAngles } = await import('../../client/src/arm-pose.js');
const { pickLook } = await import('../../client/src/q-race-data.js');
await startArsenal();

const wait = async (ok) => { for (let i = 0; i < 1500 && !ok(); i++) await new Promise((r) => setTimeout(r, 4)); if (!ok()) throw new Error('soldier did not load'); };
const made = new Map();
/** A soldier seen from outside, standing at the origin, `weapon` in hand. One per race and sex, reused. */
export async function body(weapon, { race = 'terran', sex = 'male' } = {}) {
  const k = `${race}-${sex}`;
  if (!made.has(k)) { const c = new QCharacter(race, '#fff', null, { faction: 'aurex', seed: 'test', prefs: { body: sex, helm: 'closed' }, worn: {} }); await wait(() => c.q); made.set(k, c); }
  const c = made.get(k); c.setFight(null); c.setWeapon(gunModel(weapon, 0)); c.group.position.set(0, 0, 0); c.relocate(); c.revive();
  return c;
}
/** The first-person weapon and arms. */
export async function view(weapon, { race = 'terran', sex = 'male' } = {}) {
  const vm = new ViewModel(new THREE.Object3D(), 0); vm.setArms('aurex', pickLook(race, 'test', { body: sex }), null); vm.set(weapon); await vm.arms.ready;
  return vm;
}

const DEG = 180 / Math.PI, DT = 1 / 60, at = (o, f, p = new THREE.Vector3()) => f.worldToLocal(o.localToWorld(p));
/**
 * Plays `shot` ({ set, moves: [[time, call, ...args]], t, v: [forward, left] }) on a body or a view at 60 Hz. Returns a row per step:
 * `shot.each(row, who)` may measure more while the soldier stands so. { t, r, l: { flex, radial, roll, skin, elbow (deg), hand, elbowAt, shoulder (m) }, grip, tip }.
 */
export function play(who, shot, dt = DT) {
  const c = who.q ? who : null, frame = c ? c.group : who.camera, out = [];
  who.setFight(shot.set || null);
  const L = who.fight, steps = Math.round(shot.t / dt), v = shot.v || [0, 0];
  for (let i = 0; i <= steps; i++) {
    for (const [when, f, ...a] of shot.moves || []) if (Math.round(when / dt) === i) (L || who)[f](...a);
    if (c) { c.group.position.z += v[0] * dt; c.group.position.x += v[1] * dt; c.animate(dt, 0, false, { real: true, pitch: shot.pitch || 0, groundAt: () => 0 }); } else who.update(dt, Math.hypot(...v), true);
    frame.updateMatrixWorld(true);
    const row = { t: i * dt }, H = c ? c.q.hands : who.arms.hands(), gun = c ? c.weaponRig : who.current;
    for (const [k, X] of Object.entries(H)) {
      const a = armAngles(X); row[k] = {};
      for (const n of Object.keys(a)) row[k][n] = a[n] * DEG;
      row[k].shoulder = at(X.bones[0], frame).toArray(); row[k].elbowAt = at(X.bones[1], frame).toArray(); row[k].hand = at(X.bones[2], frame).toArray();
    }
    row.grip = at(gun, frame).toArray(); row.tip = at(gun, frame, new THREE.Vector3(0, 0, -0.8)).toArray();
    shot.each?.(row, who); out.push(row);
  }
  return out;
}
