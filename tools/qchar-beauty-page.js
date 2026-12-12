// In-page half of tools/qchar-beauty.mjs (Q.1 spike): studio renders of the old Terran and the Quaternius soldier.
import * as THREE from 'three';
import { Character } from '/src/character.js';
import { QCharacter, loadQ } from '/src/q-character.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as armour from '/src/q-armour.js';
import { loadRaceModel } from '/src/humanmodel.js';
import { gunModel } from '/src/viewmodel.js';

const W = 1280, H = 720;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H, false);
renderer.setPixelRatio(1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#2a2f3a');
scene.add(new THREE.HemisphereLight('#d8e4ff', '#6a5a40', 1.6));
const key = new THREE.DirectionalLight('#fff0dc', 3.0); key.position.set(3, 5, 4); scene.add(key);
const rim = new THREE.DirectionalLight('#9fc4ff', 1.6); rim.position.set(-4, 3, -4); scene.add(rim);
const floor = new THREE.Mesh(new THREE.CircleGeometry(4, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3c4350', roughness: 0.9 }));
scene.add(floor);
const cam = new THREE.PerspectiveCamera(28, W / H, 0.05, 100);
export const COLORS = { aurex: '#ffcf5a', unbound: '#ff6a2a' };

export async function build(kind, faction, { armed = true } = {}) {
  const color = COLORS[faction];
  let c;
  if (kind === 'q') { await loadQ('terran'); c = new QCharacter('terran', color, null, { faction }); for (let i = 0; i < 200 && !c.q; i++) await new Promise((r) => setTimeout(r, 20)); }
  else { await loadRaceModel('terran'); c = new Character('terran', color, null, { faction }); for (let i = 0; i < 200 && !c.model; i++) await new Promise((r) => setTimeout(r, 20)); }
  if (armed) c.setWeapon(gunModel('carbine', faction === 'aurex' ? 0 : 1));
  return c;
}

/** Render one frame: characters [{c, x}] seen from azimuth (0 = from the front), at a framing distance. */
export function frame(items, { az = 0.5, elev = 0.08, dist = 5.2, target = 0.95, label = null } = {}) {
  for (const o of [...scene.children]) if (o.userData.char) scene.remove(o);
  for (const { c, x } of items) { c.group.position.set(x, 0, 0); c.group.userData.char = true; scene.add(c.group); c.group.updateMatrixWorld(true); }
  const cx = items.reduce((s, i) => s + i.x, 0) / items.length;
  cam.position.set(cx + Math.sin(az) * dist, target + dist * Math.sin(elev), Math.cos(az) * dist);
  cam.lookAt(cx, target, 0);
  renderer.render(scene, cam);
  const ctx2 = document.createElement('canvas'); ctx2.width = W; ctx2.height = H;
  const g = ctx2.getContext('2d'); g.drawImage(renderer.domElement, 0, 0);
  if (label) { g.fillStyle = '#fff'; g.font = 'bold 20px sans-serif'; g.fillText(label, 16, 30); }
  for (const { c } of items) scene.remove(c.group);
  return ctx2.toDataURL('image/png');
}

/** Step a character through `t` seconds of walking in place (treadmill) at `speed`. */
export function run(c, t, speed, { air = false, pitch = 0 } = {}) {
  const dt = 1 / 60;
  for (let i = 0; i < Math.round(t / dt); i++) c.animate(dt, speed, air, { pitch });
}

export async function stats() {
  const a = await loadQ();
  const names = [], tris = { v: 0 };
  a.scene.traverse((o) => { if (o.isSkinnedMesh) { tris.v += o.geometry.index.count / 3; names.push(o.name + ':' + (o.material?.name || '')); } });
  const bones = [];
  a.scene.traverse((o) => { if (o.isBone) bones.push(o.name); });
  const box = new THREE.Box3().setFromObject(a.scene);
  return { tris: tris.v, meshes: names, bones, height: box.max.y - box.min.y, clips: a.names };
}
/** Hide the armour (fitting checks): body only. */
export function strip(c, hideArmour = true) { c.q.scene.traverse((o) => { if (o.name.startsWith('armour-')) o.visible = !hideArmour; }); }
window.QB = { strip, armour, loadQ, GLTFLoader, MeshoptDecoder, build, frame, run, stats, THREE, scene };
