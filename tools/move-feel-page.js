// In-page half of tools/move-feel.mjs: real soldiers moved by the real physics through scripted inputs, measured frame by frame and drawn as strips.
import * as THREE from 'three/webgpu';
import { QCharacter } from '/src/q-character.js';
import { gunModel } from '/src/viewmodel.js';
import { startArsenal } from '/src/arsenal.js';
import { CONTROLS as C } from '/src/controls-data.js';
import { moveBody, raceBody } from '/@fs/__ROOT__/shared/game/physics.js';
import { getRace } from '/@fs/__ROOT__/shared/races.js';
await startArsenal();

const canvas = document.createElement('canvas'); document.body.append(canvas);
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL: true, preserveDrawingBuffer: true });
await renderer.init(); renderer.setPixelRatio(1);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#8d99a6');
scene.add(new THREE.HemisphereLight('#ffffff', '#6a7078', 2.4)); const key = new THREE.DirectionalLight('#ffffff', 2.2); key.position.set(-3, 5, 4); scene.add(key, key.target);
const floor = new THREE.GridHelper(400, 400, '#5c6773', '#77838f'); scene.add(floor);
const cam = new THREE.PerspectiveCamera(28, 1, 0.05, 200), DT = 1 / 60, flat = { heightAt: () => 0 };

const made = new Map();
async function soldier(race, weapon, fight) {
  const k = `${race}/${weapon}`;
  if (!made.has(k)) {
    const c = new QCharacter(race, '#ffcf5a', null, { faction: 'aurex', seed: 'view', prefs: { body: 'male', helm: 'closed' } });
    for (let i = 0; i < 900 && !c.q; i++) await new Promise((r) => setTimeout(r, 20));
    if (!c.q) throw new Error('soldier did not load');
    await c.dressed; c.setWeapon(gunModel(weapon, 0)); if (fight) c.setFight(fight); made.set(k, c);
  }
  return made.get(k);
}

/**
 * Runs one scenario: { race, weapon, secs, keys: [[t, { f, l, sprint, jump, turn (rad/s) }], ...], from (s, measured from here) }.
 * `each(i, t, c)` is called after every frame. Returns the measurements: `slide`, how far the feet moved while on the ground (cm per second of contact, and
 * as a share of the ground covered), and `snap`, the hardest change of a foot's speed against the body in one frame (m/s).
 */
async function run(s, each) {
  const c = await soldier(s.race || 'terran', s.weapon || 'carbine', s.fight), race = getRace(s.race || 'terran'), Q = c.q, body = raceBody(race);
  const b = { pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, onGround: true }; let yaw = 0;
  scene.add(c.group); c.group.position.set(0, 0, 0); c.group.rotation.y = 0; c.revive(); c.relocate(); c.phase = s.phase ?? 0;
  const balls = ['l', 'r'].map((x) => Q.bones.get(`ball_${x}`)), feet = ['l', 'r'].map((x) => Q.bones.get(`foot_${x}`)), P = balls.map(() => null), V = balls.map(() => null), v = new THREE.Vector3();
  for (let i = 0; i < 60; i++) c.animate(DT, 0, false, { real: true, vy: 0, pitch: 0, groundAt: () => 0 });
  if (s.lead !== undefined) c.phase = s.lead;
  const rest = balls.map((o) => o.getWorldPosition(v).y), snaps = [], rows = []; let slid = 0, held = 0, went = 0, worst = 0;
  for (let i = 0, n = Math.round(s.secs / DT); i < n; i++) {
    const t = i * DT, k = s.keys.reduce((a, [at, o]) => (t >= at - 1e-6 ? o : a), {}), f0 = k.f || 0, f = f0 >= 0 ? f0 : f0 * C.backScale, l = (k.l || 0) * C.strafeScale;
    yaw += (k.turn || 0) * DT;
    let wx = Math.sin(yaw) * f + Math.cos(yaw) * l, wz = Math.cos(yaw) * f - Math.sin(yaw) * l; const len = Math.hypot(wx, wz); if (len > 1) { wx /= len; wz /= len; }
    const x0 = b.pos.x, z0 = b.pos.z;
    moveBody(b, wx, wz, !!k.sprint, !!k.jump, DT, race, flat, null, body);
    c.group.position.set(b.pos.x, b.pos.y, b.pos.z); c.group.rotation.y = yaw;
    c.animate(DT, 0, !b.onGround, { real: true, vy: b.vel.y, pitch: 0, groundAt: () => 0 });
    c.group.updateMatrixWorld(true);
    const go = t >= (s.from || 0); if (go) went += Math.hypot(b.pos.x - x0, b.pos.z - z0);
    balls.forEach((o, j) => {
      const p = o.getWorldPosition(new THREE.Vector3()), low = p.y - rest[j] < 0.03, was = P[j], a = feet[j].getWorldPosition(new THREE.Vector3()).sub(c.group.position);
      if (was && go) {
        if (low && was.low) { const d = Math.hypot(p.x - was.p.x, p.z - was.p.z); slid += d; held += DT; worst = Math.max(worst, d / DT); }
        const vel = a.clone().sub(was.a).divideScalar(DT); if (V[j]) snaps.push(vel.distanceTo(V[j])); V[j] = vel;
      }
      P[j] = { p, low, a };
    });
    rows.push([+t.toFixed(3), +Math.hypot(b.vel.x, b.vel.z).toFixed(2), +b.pos.y.toFixed(2), ...P.flatMap((x) => [x.p.x, x.p.y, x.p.z].map((q) => +q.toFixed(3)))]);
    if (each) await each(i, t, c, b);
  }
  scene.remove(c.group); snaps.sort((a, d) => a - d);
  return { name: s.name, slide: +(100 * slid / Math.max(held, 0.01)).toFixed(1), share: +(100 * slid / Math.max(went, 0.01)).toFixed(1), worst: +(100 * worst).toFixed(0), contact: +(held / 2 / Math.max(DT, s.secs - (s.from || 0))).toFixed(2), snap: +(snaps.at(-1) || 0).toFixed(2), snap99: +(snaps[Math.floor(snaps.length * 0.99)] || 0).toFixed(2), rows };
}
window.MEASURE = async (list) => { const out = []; for (const s of list) out.push(await run(s)); return out; };
/** One row of pictures per scenario: `shots` frames from `s.show[0]` to `s.show[1]` seconds, the camera beside the soldier. */
window.STRIP = async (list, { w = 200, h = 300, shots = 10 } = {}) => {
  renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
  const out = document.createElement('canvas'), g = out.getContext('2d'); out.width = w * shots; out.height = h * list.length;
  for (let r = 0; r < list.length; r++) {
    const s = list[r], [t0, t1] = s.show || [0, s.secs]; let k = 0;
    await run(s, async (i, t, c, b) => {
      if (k >= shots || t < t0 + (t1 - t0) * k / (shots - 1) - 1e-6) return;
      const p = c.group.position, az = s.az ?? Math.PI / 2, d = 5; cam.position.set(p.x + Math.sin(az) * d, p.y + 1.3, p.z + Math.cos(az) * d); cam.lookAt(p.x, p.y + 0.95, p.z); key.target.position.copy(p); key.position.set(p.x - 3, 5, p.z + 4);
      await new Promise((f) => requestAnimationFrame(f)); renderer.render(scene, cam);
      g.drawImage(canvas, k * w, r * h); g.fillStyle = '#10161c'; g.font = 'bold 13px sans-serif'; g.fillText(`${k ? '' : `${s.name}  `}${t.toFixed(2)}s`, k * w + 6, r * h + 16); k++;
    });
  }
  return out.toDataURL('image/png');
};
window.READY = true;
