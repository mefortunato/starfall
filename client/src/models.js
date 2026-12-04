// Model viewer: all four races side by side, for checking and iterating on character assets.
// Open /models.html in the dev server. ?anim=idle|walk|run|jump picks the starting animation.

import * as THREE from 'three';
import { RACES, RACE_IDS } from '../../shared/races.js';
import { Character } from './character.js';
import { HORIZON } from './sky.js';

const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#2a1a3e');
scene.fog = new THREE.Fog(HORIZON, 30, 70);
scene.add(new THREE.HemisphereLight('#b49cf0', '#8a4a30', 1.7));
const sun = new THREE.DirectionalLight('#ffd2a8', 3.2);
sun.position.set(6, 10, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8 });
scene.add(sun);

const ground = new THREE.Mesh(
  new THREE.CircleGeometry(14, 48).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: '#4a3a5e', roughness: 0.95, flatShading: true }),
);
ground.receiveShadow = true;
scene.add(ground);

const COLORS = ['#38f2ff', '#ff5a5a', '#ff4fd8', '#a6ff4d'];
const chars = RACE_IDS.map((id, i) => {
  const c = new Character(id, COLORS[i], `${RACES[id].name}`);
  c.group.position.x = (i - (RACE_IDS.length - 1) / 2) * 2.6;
  c.group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(c.group);
  return c;
});

const ANIMS = { idle: [0, false], walk: [8, false], run: [16, false], jump: [0, true] };
let anim = new URLSearchParams(location.search).get('anim') || 'idle';
const btns = document.getElementById('anim-buttons');
for (const name of Object.keys(ANIMS)) {
  const b = document.createElement('button');
  b.textContent = name;
  b.onclick = () => { anim = name; update(); };
  btns.append(b);
}
function update() { for (const b of btns.children) b.classList.toggle('on', b.textContent === anim); }
update();

const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 200);
const params = new URLSearchParams(location.search);
const orbit = { yaw: Number(params.get('yaw') || 0.35), pitch: Number(params.get('pitch') || 0.18), dist: Number(params.get('dist') || 13) };
// ?focus=<race id> centres the camera on one model.
const focus = chars.find((c) => c.race.id === params.get('focus'));
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; });
window.addEventListener('pointerup', () => { drag = null; });
window.addEventListener('pointermove', (e) => {
  if (!drag) return;
  orbit.yaw -= (e.clientX - drag[0]) * 0.01;
  orbit.pitch = Math.min(1.3, Math.max(-0.1, orbit.pitch + (e.clientY - drag[1]) * 0.01));
  drag = [e.clientX, e.clientY];
});
window.addEventListener('wheel', (e) => { orbit.dist = Math.min(30, Math.max(3, orbit.dist + Math.sign(e.deltaY))); });
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let last = performance.now();
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const [speed, air] = ANIMS[anim];
  for (const c of chars) c.animate(dt, speed, air);
  const target = new THREE.Vector3(focus ? focus.group.position.x : 0, focus ? focus.height * Number(params.get('ty') || 0.55) : 1.2, 0);
  camera.position.set(
    target.x + Math.sin(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist,
    target.y + Math.sin(orbit.pitch) * orbit.dist,
    Math.cos(orbit.yaw) * Math.cos(orbit.pitch) * orbit.dist,
  );
  camera.lookAt(target);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
