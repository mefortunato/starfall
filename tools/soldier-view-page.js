// In-page half of tools/soldier-view.mjs: real soldiers under studio light, as one contact sheet.
import { makeArms } from '/src/q-arms.js';
import * as THREE from 'three/webgpu';
import { wristBend, rigAxes, rigTurn } from '/src/hands.js';
import { armAngles } from '/src/arm-pose.js';
window.fq = (q) => q.toArray().map((x) => x.toFixed(4)).join(',');
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { QCharacter } from '/src/q-character.js';
import { gunModel } from '/src/viewmodel.js';
import { fullSetWorn } from '/src/gear-data.js';
import { ViewModel } from '/src/viewmodel.js';
import { pickLook } from '/src/q-race-data.js';
import { GRIP, WRAP } from '/src/arsenal-data.js';
import { startArsenal } from '/src/arsenal.js';
import { WorkLayer } from '/src/work-moves.js';
import { workTool } from '/src/work-tools.js';
import { WORK_MOVES, WORK_VIEW_SCALE } from '/src/work-look-data.js';
await startArsenal();

const canvas = document.createElement('canvas'); document.body.append(canvas);
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: !new URLSearchParams(location.search).has('webgpu'), preserveDrawingBuffer: true });
await renderer.init();
renderer.backend.device?.addEventListener?.('uncapturederror', (e) => console.error('GPU', e.error.message));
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
  const k = JSON.stringify([s.race, s.sex, s.faction, s.worn, s.helm, s.weapon, s.seed, s.prof, s.tier, s.cos]);
  if (!made.has(k)) {
    const f = s.faction || 'aurex', worn = typeof s.worn === 'string' ? fullSetWorn(s.worn, s.tier || 1) : Object.fromEntries(Object.entries(s.worn || {}).map(([p, x]) => [p, { f: x, t: s.tier || 1 }]));
    const c = new QCharacter(s.race || 'terran', COLORS[f], null, { faction: f, seed: s.seed ?? 'view', prefs: { body: s.sex || 'male', helm: s.helm || 'closed' }, worn, prof: s.prof, cosmetics: s.cos });
    for (let i = 0; i < 600 && !c.q; i++) await new Promise((r) => setTimeout(r, 20));
    if (!c.q) throw new Error('soldier did not load');
    await c.dressed;
    if (s.weapon !== 'none') c.setWeapon(gunModel(s.weapon || 'carbine', f === 'aurex' ? 0 : 1));
    made.set(k, c);
  }
  return made.get(k);
}
const GPU = new URLSearchParams(location.search).has('webgpu');
/** One frame as something to draw. A headless WebGPU canvas can't be read back, so there it is a render target (no tone mapping). */
async function picture(scene, cam) {
  if (!GPU) { renderer.render(scene, cam); return canvas; }
  const w = canvas.width, h = canvas.height, rt = new THREE.RenderTarget(w, h, { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, samples: 1 });
  renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
  const px = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h), row = Math.ceil(w * 4 / 256) * 256, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = w; c.height = h;
  const im = x.createImageData(w, h); for (let y = 0; y < h; y++) im.data.set(px.subarray(y * (px.length > w * h * 4 || px.length >= row * (h - 1) + w * 4 ? row : w * 4)).subarray(0, w * 4), y * w * 4);
  x.putImageData(im, 0, 0); rt.dispose(); return c;
}

/** ?menu=webgpu|webgl: like the game's menu, another renderer draws a soldier of the same faction first (materials and geometry are cached and shared), then goes. */
async function menuFirst(s) {
  const kind = new URLSearchParams(location.search).get('menu'); if (!kind) return;
  const r = new THREE.WebGPURenderer({ antialias: true, alpha: true, forceWebGL: kind === 'webgl' }), sc = new THREE.Scene(), c = await soldier({ ...s, seed: 'menu' }); await r.init(); r.setSize(300, 400, false);
  console.error('menu renderer', r.backend.isWebGPUBackend ? 'webgpu' : 'webgl', 'then', renderer.backend.isWebGPUBackend ? 'webgpu' : 'webgl');
  const pm2 = new THREE.PMREMGenerator(r); sc.environment = pm2.fromScene(new RoomEnvironment(), 0.03).texture; sc.add(new THREE.HemisphereLight(), c.group); r.setRenderTarget(new THREE.RenderTarget(300, 400));   // drawing to a WebGPU canvas kills headless Chromium's GPU process
  for (let i = 0; i < 4; i++) { r.render(sc, cam); await new Promise((f) => setTimeout(f, 60)); }
  sc.remove(c.group); c.dispose(); r.dispose();
}

/** Puts the skeleton in a pose given as { bone: direction in model axes, or null to stand as modelled }; bones left out follow their parent. */
function strike(c, pose) {
  const { names, joints, tips } = c.q.asset.body, turned = new Map(), one = new THREE.Quaternion();
  c.q.skeleton.bones.forEach((o, i) => {
    const up = turned.get(o.parent) || one, aim = pose[names[i]];
    const q = aim === undefined ? up.clone() : aim === null ? new THREE.Quaternion() : new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...tips[i]).sub(new THREE.Vector3(...joints[i])).normalize(), new THREE.Vector3(...aim).normalize());
    turned.set(o, q); o.quaternion.copy(up).invert().multiply(q);
  });
}
const soft = new THREE.Group(); soft.add(new THREE.HemisphereLight('#ffffff', '#c4c8cc', 2.4));
for (const [x, z, k] of [[-2, 3, 1.1], [2.4, 3, 0.7], [0, -3, 0.9]]) { const l = new THREE.DirectionalLight('#ffffff', k); l.position.set(x, 2.6, z); soft.add(l); }
/** `plain` shots: no floor, shadow or perspective, even light, on one flat colour. `view` = metres from the bottom to the top of the picture; `black` draws the outline only. */
async function plainPicture(s, c, w, h) {
  const p = c.group.position, H = s.view ?? c.height * 1.12, az = s.az ?? 0, mid = s.at === undefined ? H / 2 - (s.foot ?? 0.05) * H : c.height * s.at, o = new THREE.OrthographicCamera(-H * w / h / 2, H * w / h / 2, H / 2, -H / 2, 0.05, 40);
  o.position.set(p.x + Math.sin(az) * 10, mid, p.z + Math.cos(az) * 10); o.lookAt(p.x, mid, p.z);
  const was = scene.background, off = [floor, grid, key, rim]; scene.background = null; for (const x of off) x.visible = false; scene.add(soft); soft.rotation.y = az;
  const out = document.createElement('canvas'), g = out.getContext('2d'); out.width = w; out.height = h; renderer.setClearColor('#000000', 0);
  g.drawImage(await picture(scene, o), 0, 0);
  if (s.black) { g.globalCompositeOperation = 'source-in'; g.fillStyle = '#15181c'; g.fillRect(0, 0, w, h); }
  g.globalCompositeOperation = 'destination-over'; g.fillStyle = s.plain === true ? '#d9d9d9' : s.plain; g.fillRect(0, 0, w, h);
  scene.background = was; for (const x of off) x.visible = true; scene.remove(soft);
  return out;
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
      if (s.moves) { const L = c.fight || c.setFight(s.set || 'light'); if (t === 0) { L.clear(); L.step = -1; L.chainAt = -9; } for (const [at, f, ...a] of s.moves) if (Math.abs(t - at) < DT / 2) L[f](...a); }
      c.animate(DT, 0, !!s.air, { real: true, pitch: s.pitch || 0, groundAt: s.slope ? (gx, gz) => (gz - z) * s.slope : () => 0 });
    }
    if (s.rest) { const b = c.q.asset.body; c.q.skeleton.bones.forEach((o) => o.quaternion.identity()); c.q.hips.position.set(...b.joints[b.names.indexOf('pelvis')]); }
    if (s.wrist) { const R = rigAxes(c.q.scene), f = (v) => v.toArray().map((x) => x.toFixed(2)).join(' '); console.warn('wrist', s.label, ['r', 'l'].map((k) => { const w = wristBend(c.q.hands[k], R); return `${k} ${Math.round(w.bend * 57.3)}deg twist ${Math.round(w.twist * 114.6)} q ${window.fq(rigTurn(R, c.q.hands[k].bones[1]))} fore ${f(w.fore)}`; }).join(' | ')); }
    if (s.pose) strike(c, s.pose);
    const hidden = s.bare ? c.q.scene.children.filter((m) => m.userData.qrole === 'armour' || /hair/i.test(m.name)) : []; for (const m of hidden) m.visible = false;
    const p = c.group.position, H = c.height, az = (s.az ?? 0.5) + c.group.rotation.y, el = s.el ?? 0.08, d = s.dist ?? 4.6, at = s.at ?? 0.5;
    cam.position.set(p.x + Math.sin(az) * Math.cos(el) * d, p.y + H * at + Math.sin(el) * d, p.z + Math.cos(az) * Math.cos(el) * d); cam.lookAt(p.x, p.y + H * at, p.z);
    key.position.set(p.x - 2.6, 4.2, p.z + 3.4); key.target.position.copy(p); rim.position.set(p.x + 3, 3, p.z - 4); rim.target.position.copy(p);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));   // a skeleton is uploaded once per animation frame
    if (s.lod !== undefined) c.setLod(s.lod);
    if (i === 0) await menuFirst(s);
    if (s.arms) {   // the first-person arms share the body's vertices: draw them, drop them, then draw the body
      if (s.arms === 'mid') { renderer.setRenderTarget(null); await picture(scene, cam); }
      const a = makeArms(s.faction || 'aurex', c.qlook, null); await a.ready; for (const x of Object.values(a.arms)) x.visible = true; scene.add(a.group); await picture(scene, cam); a.dispose(); scene.remove(a.group);
    }
    g.drawImage(s.plain ? await plainPicture(s, c, w, h) : await picture(scene, cam), (i % cols) * w, Math.floor(i / cols) * h); for (const m of hidden) m.visible = true;
    if (s.label) { g.fillStyle = s.plain ? '#222' : '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label, (i % cols) * w + 8, Math.floor(i / cols) * h + 20); }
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
    cam.position.set(c.x + Math.sin(az) * Math.cos(el) * d, c.y + Math.sin(el) * d, c.z + Math.cos(az) * Math.cos(el) * d); cam.lookAt(c); 
    g.drawImage(await picture(scene, cam), (i % cols) * w, Math.floor(i / cols) * h); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(`${s.weapon} T${s.tier || 1}`, (i % cols) * w + 8, Math.floor(i / cols) * h + 20); scene.remove(o);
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
    vm.setArms(f, pickLook(s.race || 'terran', 'view', { body: s.sex || 'male' }), s.hands === undefined ? undefined : s.hands && { f: s.hands, t: s.tier || 1 }, s.cos); vm.tier = s.tier || 1; vm.set(s.fp); if (s.holds) vm.current.userData.holds = { ...vm.current.userData.holds, ...s.holds };
    if (s.fit) for (const k of ['right', 'left']) vm.current.userData.holds = { ...vm.current.userData.holds, [k]: { ...vm.current.userData.holds[k], fit: Object.fromEntries(Object.entries(s.fit).map(([b, f]) => [b, f[k]])) } };
    if (s.grip) Object.assign(GRIP, s.grip); if (s.wrap) Object.assign(WRAP, s.wrap);
    const [ex, ey, ez] = s.eye || [0, 0, 0]; await vm.arms.ready;
    for (let t = 0; t < (s.t ?? 0.8); t += DT) { if (s.fire !== undefined && Math.abs(t - s.fire) < DT / 2) vm.fire(); if (s.swing !== undefined && Math.abs(t - s.swing) < DT / 2) vm.swing(!!s.heavy); if (s.moves) { const L = vm.fight || vm.setFight(s.set || 'light'); for (const [at, f, ...a] of s.moves) if (Math.abs(t - at) < DT / 2) L[f](...a); } vm.update(DT, s.speed || 0, true); }
    if (s.wrist) { const f = (v) => v.toArray().map((x) => x.toFixed(2)).join(' '), out = ['right', 'left'].filter((k) => vm.arms.arms[k].visible).map((k) => { const w = vm.arms.wrist(k); return `${k} ${Math.round(w.bend * 57.3)}deg twist ${Math.round(w.twist * 114.6)} q ${window.fq(vm.arms.wrist(k, true))} fore ${f(w.fore.set(-w.fore.x, w.fore.y, -w.fore.z))}`; }); console.warn('wrist', s.label, out.join(' | ')); }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const shot = eye.clone(false); eye.updateMatrixWorld(true); shot.fov = s.fov || 75; shot.updateProjectionMatrix(); shot.position.add(new THREE.Vector3(ex, ey, ez)); if (s.look) shot.lookAt(new THREE.Vector3(...s.look).add(eye.position)); shot.updateMatrixWorld(true);
    g.drawImage(await picture(scene, shot), (i % cols) * w, Math.floor(i / cols) * h); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(s.label || s.fp, (i % cols) * w + 8, Math.floor(i / cols) * h + 20); vm.dispose();
  }
  return out.toDataURL('image/png');
};
/**
 * One moving soldier, frame by frame (tools/swing-view.mjs): a shot as for SHEET or FIRST with `moves`, stepped at 60 Hz without starting over.
 * Returns { frames: JPEG data URLs at the times `at`, log: per step { t, r, l: joint angles (deg), hand, off, elbow, tip, grip: places in the body's axes (m) } }.
 */
window.MOTION = async (s, { w = 360, h = 480, at = [], log = true } = {}) => {
  renderer.setSize(w, h, false); const frames = [], out = [], T = s.t ?? 1.6, fp = !!s.fp, V3 = () => new THREE.Vector3();
  let vm = null, c = null, eye = null;
  if (fp) {
    eye = new THREE.PerspectiveCamera(s.fov || 75, w / h, 0.05, 200); eye.position.set(0, 1.65, 0); scene.add(eye); floor.visible = grid.visible = false;
    key.position.set(-2.6, 4.2, 1); key.target.position.set(0, 1.2, -1); rim.position.set(3, 3, -4); rim.target.position.set(0, 1, 0);
    vm = new ViewModel(eye, s.faction === 'unbound' ? 1 : 0); vm.setArms(s.faction || 'aurex', pickLook(s.race || 'terran', 'view', { body: s.sex || 'male' }), undefined); vm.set(s.fp); await vm.arms.ready;
  } else { cam.aspect = w / h; cam.updateProjectionMatrix(); c = await soldier(s); scene.add(c.group); c.group.position.set(0, 0, 0); c.group.rotation.y = 0; c.relocate(); c.revive?.(); }
  if (s.set !== null) (vm || c).setFight(s.set || 'light'); else (vm || c).setFight(null);
  if (s.work) {   // at work from the start: 'mine' | 'build' | 'mend' (tools/work-view.mjs)
    const W = new WorkLayer(fp ? 'view' : 'body'), id = WORK_MOVES[s.work].tool, tool = id && workTool(id, s.faction === 'unbound' ? 1 : 0);
    if (tool && fp) tool.scale.setScalar(WORK_VIEW_SCALE[id]);
    W.set(s.work); (vm || c).setWork(W, tool);
    (s.moves ||= []).push([s.stop ?? 1e9, 'stopWork']); (vm || c).stopWork = () => W.set(null);
  } else (vm || c).setWork(null);
  const L = (vm || c).fight, deg = (x) => +(x * 57.2958).toFixed(1), v3 = (v) => v.toArray().map((x) => +x.toFixed(4)), steps = Math.round(T / DT), shots = new Set(at.map((t) => Math.round(t / DT)));
  for (let i = 0; i <= steps; i++) {
    const t = i * DT;
    for (const [when, f, ...a] of s.moves || []) if (Math.round(when / DT) === i) (L ? L[f](...a) : fp ? vm[f](...a) : c[f](...a));
    const v = s.v || [0, 0];
    if (c) { c.group.position.z += v[0] * DT; c.group.position.x += v[1] * DT; c.animate(DT, 0, false, { real: true, pitch: s.pitch || 0, groundAt: () => 0 }); } else {   // the eye really travels: a view that only stands still hides whatever lags behind the camera
      eye.position.z -= v[0] * DT; eye.position.x += v[1] * DT; for (const l of [key, rim]) for (const o of [l, l.target]) { o.position.z -= v[0] * DT; o.position.x += v[1] * DT; }
      vm.update(DT, s.speed || 0, true);
    }
    if (log) {
      const row = { t: +t.toFixed(4) }, H = c ? c.q.hands : vm.arms.hands(), frame = c ? c.group : eye, gun = c ? c.weaponRig : vm.current; frame.updateMatrixWorld(true);
      const local = (p) => v3(frame.worldToLocal(p));
      if (H) for (const [k, X] of Object.entries(H)) { const a = armAngles(X); row[k] = Object.fromEntries(Object.entries(a).map(([n, x]) => [n, deg(x)])); row[k].hand = local(X.bones[2].getWorldPosition(V3())); row[k].elbowAt = local(X.bones[1].getWorldPosition(V3())); row[k].shoulder = local(X.bones[0].getWorldPosition(V3())); }
      row.grip = local(gun.getWorldPosition(V3())); row.tip = local(gun.localToWorld(V3().set(0, 0, -0.8))); if (c) row.chest = local(c.q.chest.getWorldPosition(V3()));
      out.push(row);
    }
    if (!shots.has(i)) continue;
    let look = cam;
    if (c) {
      const p = c.group.position, az = s.az ?? 0.5, el = s.el ?? 0.08, d = s.dist ?? 4.6, m = s.track ? c.q.bones.get(s.track).getWorldPosition(V3()) : V3().set(p.x, p.y + c.height * (s.at ?? 0.5), p.z);
      cam.position.set(m.x + Math.sin(az) * Math.cos(el) * d, m.y + Math.sin(el) * d, m.z + Math.cos(az) * Math.cos(el) * d); cam.lookAt(m);
      key.position.set(p.x - 2.6, 4.2, p.z + 3.4); key.target.position.copy(p); rim.position.set(p.x + 3, 3, p.z - 4); rim.target.position.copy(p);
    } else { eye.updateMatrixWorld(true); look = eye; }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await picture(scene, look); frames.push(canvas.toDataURL('image/jpeg', 0.92));
  }
  if (c) scene.remove(c.group); else { vm.dispose(); scene.remove(eye); floor.visible = grid.visible = true; }
  return { frames, log: out };
};
window.READY = true;
