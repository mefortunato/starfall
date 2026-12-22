// In-page half of tools/soldier-view.mjs: real soldiers under studio light, as one contact sheet.
import * as THREE from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { QCharacter } from '/src/q-character.js';
import { gunModel } from '/src/viewmodel.js';
import { fullSetWorn } from '/src/gear-data.js';
import { ViewModel } from '/src/viewmodel.js';
import { pickLook } from '/src/q-race-data.js';
import { GRIP, WRAP } from '/src/arsenal-data.js';
import { startArsenal } from '/src/arsenal.js';
await startArsenal();

const canvas = document.createElement('canvas'); document.body.append(canvas);
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: true, preserveDrawingBuffer: true });
await renderer.init();
renderer.setPixelRatio(1); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene(); scene.background = new THREE.Color('#39414b');
const pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.45;
const key = new THREE.DirectionalLight('#ffe2bd', 3.6); key.position.set(-2.6, 4.2, 3.4); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0004; key.shadow.normalBias = 0.012;
Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.6, bottom: -1.2, near: 0.5, far: 14 }); scene.add(key, key.target);
const rim = new THREE.DirectionalLight('#9fcaff', 2.6); rim.position.set(3, 3, -4); scene.add(rim, rim.target);
const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#59616b', roughness: 0.95 })); floor.receiveShadow = true; scene.add(floor);
const grid = new THREE.GridHelper(80, 80, '#7a8494', '#6a7482'); grid.position.y = 0.002; scene.add(grid);
const cam = new THREE.PerspectiveCamera(26, 1, 0.05, 100), COLORS = { aurex: '#ffcf5a', unbound: '#ff6a2a' }, DT = 1 / 60;

const made = new Map();
async function soldier(s) {
  const k = JSON.stringify([s.race, s.sex, s.faction, s.worn, s.helm, s.weapon, s.seed]);
  if (!made.has(k)) {
    const f = s.faction || 'aurex', worn = typeof s.worn === 'string' ? fullSetWorn(s.worn, s.tier || 1) : Object.fromEntries(Object.entries(s.worn || {}).map(([p, x]) => [p, { f: x, t: s.tier || 1 }]));
    const c = new QCharacter(s.race || 'terran', COLORS[f], null, { faction: f, seed: s.seed ?? 'view', prefs: { body: s.sex || 'male', helm: s.helm || 'closed' }, worn });
    for (let i = 0; i < 600 && !c.q; i++) await new Promise((r) => setTimeout(r, 20));
    if (!c.q) throw new Error('soldier did not load');
    await c.dressed;
    if (s.weapon !== 'none') c.setWeapon(gunModel(s.weapon || 'carbine', f === 'aurex' ? 0 : 1));
    made.set(k, c);
  }
  return made.get(k);
}
/** shots: [{ race, sex, faction, worn, weapon, v: [forward, left], t, yaw, pitch, air, events, az, el, at, dist, label }] -> sheet data URL */
window.SHEET = async (shots, { w = 360, h = 560, cols = 4 } = {}) => {
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  const rows = Math.ceil(shots.length / cols), out = document.createElement('canvas'); out.width = w * cols; out.height = h * rows; const g = out.getContext('2d');
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i], c = await soldier(s), v = s.v || [0, 0], T = s.t ?? 0.8;
    scene.add(c.group); c.group.position.set(0, 0, 0); c.group.rotation.y = 0; c.relocate(); c.revive?.();
    let x = 0, z = 0;
    for (let t = 0; t < T; t += DT) {
      const sp = s.speed ? s.speed.reduce((a, [at, f, l]) => (t >= at ? [f, l] : a), [0, 0]) : v, yaw = s.turn ? s.turn * t : 0;
      z += (sp[0] * Math.cos(yaw) - sp[1] * Math.sin(yaw)) * DT; x += (sp[0] * Math.sin(yaw) + sp[1] * Math.cos(yaw)) * DT; c.group.position.set(x, s.air ? 0.8 : 0, z); c.group.rotation.y = yaw;
      if (s.fire !== undefined && Math.abs(t - s.fire) < DT / 2) c.recoil?.('carbine');
      if (s.swing !== undefined && Math.abs(t - s.swing) < DT / 2) c.swing?.(s.weapon);
      c.animate(DT, 0, !!s.air, { real: true, pitch: s.pitch || 0, groundAt: s.slope ? (gx, gz) => (gz - z) * s.slope : () => 0 });
    }
    if (s.rest) { const b = c.q.asset.body; c.q.skeleton.bones.forEach((o) => o.quaternion.identity()); c.q.hips.position.set(...b.joints[b.names.indexOf('pelvis')].map((x, i) => x - (b.joints[0][i] ?? 0) * (b.names[0] === 'pelvis' ? 0 : 1))); }
    const p = c.group.position, H = c.height, az = (s.az ?? 0.5) + c.group.rotation.y, el = s.el ?? 0.08, d = s.dist ?? 4.6, at = s.at ?? 0.5;
    cam.position.set(p.x + Math.sin(az) * Math.cos(el) * d, p.y + H * at + Math.sin(el) * d, p.z + Math.cos(az) * Math.cos(el) * d); cam.lookAt(p.x, p.y + H * at, p.z);
    key.position.set(p.x - 2.6, 4.2, p.z + 3.4); key.target.position.copy(p); rim.position.set(p.x + 3, 3, p.z - 4); rim.target.position.copy(p);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // a skeleton is uploaded once per animation frame
    renderer.render(scene, cam);
    g.drawImage(canvas, (i % cols) * w, Math.floor(i / cols) * h);
    if (s.label) { g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label, (i % cols) * w + 8, Math.floor(i / cols) * h + 20); }
    scene.remove(c.group);
  }
  return out.toDataURL('image/png');
};
window.STATS = async (s) => { const c = await soldier(s), o = []; c.q.scene.children.forEach((m) => { if (m.isSkinnedMesh && m.visible) o.push([m.name, m.geometry.index.count / 3]); }); return o; };
window.PROBE = async (s, fn) => { const c = await soldier(s); return new Function('c', 'THREE', fn)(c, THREE); };

/** weapons: [{ weapon, faction, tier, az, el, dist }] -> sheet data URL */
window.ARMS = async (list, { w = 640, h = 360, cols = 3 } = {}) => {
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); key.target.position.set(0, 0, 0); key.position.set(-2, 3, 2.4); rim.position.set(3, 2, -3); rim.target.position.set(0, 0, 0); floor.visible = grid.visible = false;
  const out = document.createElement('canvas'); out.width = w * cols; out.height = h * Math.ceil(list.length / cols); const g = out.getContext('2d');
  for (let i = 0; i < list.length; i++) {
    const s = list[i], o = gunModel(s.weapon, s.faction === 'unbound' ? 1 : 0, s.tier || 1), b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length();
    scene.add(o); const az = s.az ?? -1.15, el = s.el ?? 0.22, d = (s.dist ?? 1.25) * r;
    cam.position.set(c.x + Math.sin(az) * Math.cos(el) * d, c.y + Math.sin(el) * d, c.z + Math.cos(az) * Math.cos(el) * d); cam.lookAt(c); renderer.render(scene, cam);
    g.drawImage(canvas, (i % cols) * w, Math.floor(i / cols) * h); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(`${s.weapon} T${s.tier || 1}`, (i % cols) * w + 8, Math.floor(i / cols) * h + 20); scene.remove(o);
  }
  floor.visible = grid.visible = true;
  return out.toDataURL('image/png');
};
/** What the player sees: [{ fp: weapon, race, sex, faction, tier, hands, t, fire, swing, speed }] -> sheet data URL */
window.FIRST = async (list, { w = 640, h = 360, cols = 3 } = {}) => {
  renderer.setSize(w, h, false); const eye = new THREE.PerspectiveCamera(75, w / h, 0.05, 200); eye.position.set(0, 1.65, 0); scene.add(eye); floor.visible = grid.visible = false;
  key.position.set(-2.6, 4.2, 1); key.target.position.set(0, 1.2, -1); rim.position.set(3, 3, -4); rim.target.position.set(0, 1, 0);
  const out = document.createElement('canvas'); out.width = w * cols; out.height = h * Math.ceil(list.length / cols); const g = out.getContext('2d');
  for (let i = 0; i < list.length; i++) {
    const s = list[i], f = s.faction || 'aurex', vm = new ViewModel(eye, f === 'aurex' ? 0 : 1);
    vm.setArms(f, pickLook(s.race || 'terran', 'view', { body: s.sex || 'male' }), s.hands === undefined ? undefined : s.hands && { f: s.hands, t: s.tier || 1 }); vm.tier = s.tier || 1; vm.set(s.fp); if (s.holds) vm.current.userData.holds = { ...vm.current.userData.holds, ...s.holds };
    if (s.fit) for (const k of ['right', 'left']) vm.current.userData.holds = { ...vm.current.userData.holds, [k]: { ...vm.current.userData.holds[k], fit: Object.fromEntries(Object.entries(s.fit).map(([b, f]) => [b, f[k]])) } };
    if (s.grip) Object.assign(GRIP, s.grip); if (s.wrap) Object.assign(WRAP, s.wrap);
    const [ex, ey, ez] = s.eye || [0, 0, 0]; await vm.arms.ready;
    for (let t = 0; t < (s.t ?? 0.8); t += DT) { if (s.fire !== undefined && Math.abs(t - s.fire) < DT / 2) vm.fire(); if (s.swing !== undefined && Math.abs(t - s.swing) < DT / 2) vm.swing(!!s.heavy); vm.update(DT, s.speed || 0, true); }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const shot = eye.clone(false); eye.updateMatrixWorld(true); shot.fov = s.fov || 75; shot.updateProjectionMatrix(); shot.position.add(new THREE.Vector3(ex, ey, ez)); if (s.look) shot.lookAt(new THREE.Vector3(...s.look).add(eye.position)); shot.updateMatrixWorld(true);
    renderer.render(scene, shot); g.drawImage(canvas, (i % cols) * w, Math.floor(i / cols) * h); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label || s.fp, (i % cols) * w + 8, Math.floor(i / cols) * h + 20); vm.dispose();
  }
  return out.toDataURL('image/png');
};
window.READY = true;
