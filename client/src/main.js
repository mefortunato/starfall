import * as THREE from 'three';
import { Terrain } from '../../shared/terrain.js';
import {
  SEA_LEVEL, TICK_RATE, WALK_SPEED, SPRINT_SPEED, JUMP_VELOCITY, GRAVITY, ANIM,
} from '../../shared/constants.js';
import { World } from './world.js';
import { createSky, HORIZON, SUN_DIR } from './sky.js';
import { Character } from './character.js';
import { Cities } from './cities/index.js';
import { settleBody, bodyFromModel, PLAYER } from './collision.js';
import { cityAt } from '../../shared/cities.js';
import { getRace } from '../../shared/races.js';
import { createRacePicker } from './racepicker.js';

const INTERP_DELAY = 120; // ms: remote players are drawn slightly in the past, between two snapshots

// ------------------------------------------------------------------ DOM
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ui = {
  login: $('login'), form: $('login-form'), name: $('name'), status: $('login-status'),
  hud: $('hud'), who: $('who'), where: $('where'), nav: $('nav'), net: $('net'),
  chatLog: $('chat-log'), chatInput: $('chat-input'),
};
ui.name.value = localStorage.getItem('starfall.name') || '';
const picker = createRacePicker($('race-picker'), $('race-preview'), localStorage.getItem('starfall.race'));

// ------------------------------------------------------------------ Renderer & scene
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HORIZON, 110, 330);
const camera = new THREE.PerspectiveCamera(65, window.innerWidth / window.innerHeight, 0.1, 2600);

scene.add(new THREE.HemisphereLight('#b49cf0', '#8a4a30', 1.7));
const sun = new THREE.DirectionalLight('#ffd2a8', 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 300 });
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);
const sky = createSky(scene);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ------------------------------------------------------------------ Game state
let terrain, world, cities, myId = null, myName = '', myRace = getRace();
const me = {
  pos: new THREE.Vector3(), vel: new THREE.Vector3(), yaw: 0, onGround: true, anim: ANIM.IDLE,
  character: null,
};
// Start with the sun off to the side so characters are lit, not silhouetted.
const cam = { yaw: Math.atan2(SUN_DIR.x, SUN_DIR.z) + 1.3, pitch: 0.35, dist: 9 };
const remotes = new Map(); // id -> { character, name, buf: [{t,x,y,z,r,a}] }
const keys = new Set();
let ws, ping = 0, chatting = false;

// ------------------------------------------------------------------ Networking
function send(msg) { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); }

function connect(name) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ui.status.textContent = 'Establishing uplink…';
  // ?at=aurex-prime or ?at=cinderhold makes planetfall in a city instead of the wilds.
  const at = new URLSearchParams(location.search).get('at') || undefined;
  ws.onopen = () => send({ t: 'join', name, race: picker.race, at });
  ws.onerror = () => { ui.status.textContent = 'Could not reach the server.'; };
  ws.onclose = () => {
    if (myId !== null) addChat(null, 'Connection lost. Refresh to reconnect.', 'sys');
    else ui.status.textContent = 'Could not reach the server.';
  };
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    switch (msg.t) {
      case 'welcome': onWelcome(msg); break;
      case 'join': addRemote(msg); break;
      case 'leave': removeRemote(msg.id); break;
      case 'snap': onSnapshot(msg.ps); break;
      case 'correct': me.pos.fromArray(msg.p); me.vel.set(0, 0, 0); break;
      case 'chat': addChat(msg, msg.m); break;
      case 'sys': addChat(null, msg.m, 'sys'); break;
      case 'pong': ping = Math.round(performance.now() - msg.c); break;
    }
  };
}

function onWelcome(msg) {
  myId = msg.id;
  myName = msg.name;
  myRace = getRace(msg.race);
  picker.dispose();
  terrain = new Terrain(msg.seed);
  world = new World(scene, terrain);
  cities = new Cities(scene, terrain);
  me.pos.fromArray(msg.spawn);
  me.character = new Character(myRace.id, msg.color, null);
  scene.add(me.character.group);
  for (const p of msg.players) addRemote(p);
  world.warmUp(me.pos);
  cities.warmUp(me.pos);

  ui.who.innerHTML = '';
  const nameEl = document.createElement('span');
  nameEl.style.color = msg.color;
  nameEl.textContent = myName;
  ui.who.append(nameEl, ` · ${myRace.name} · world seed ${msg.seed}`);
  ui.login.hidden = true;
  ui.hud.hidden = false;
  addChat(null, `Planetfall confirmed. Welcome to K-7, ${myName}.`, 'sys');

  setInterval(sendState, 1000 / TICK_RATE);
  setInterval(() => send({ t: 'ping', c: performance.now() }), 2000);
  setInterval(updateHud, 250);
  last = performance.now();
  requestAnimationFrame(frame);
}

function addRemote(p) {
  if (p.id === myId || remotes.has(p.id)) return;
  const character = new Character(p.race, p.color, p.name);
  const [x, y, z] = p.pos || [0, 0, 0];
  character.group.position.set(x, y, z);
  scene.add(character.group);
  remotes.set(p.id, { character, name: p.name, buf: [{ t: performance.now(), x, y, z, r: p.yaw || 0, a: 0 }] });
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.character.group);
  r.character.dispose();
  remotes.delete(id);
}

function onSnapshot(ps) {
  const now = performance.now();
  for (const [id, x, y, z, r, a] of ps) {
    const remote = remotes.get(id);
    if (!remote) continue;
    remote.buf.push({ t: now, x, y, z, r, a });
    while (remote.buf.length > 2 && remote.buf[1].t < now - 1000) remote.buf.shift();
  }
}

function sendState() {
  const p = me.pos;
  send({ t: 's', p: [+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2)], r: +me.yaw.toFixed(2), a: me.anim });
}

// ------------------------------------------------------------------ Input
canvas.addEventListener('click', () => { if (!chatting) canvas.requestPointerLock(); });
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  cam.yaw -= e.movementX * 0.0025;
  cam.pitch = Math.min(1.25, Math.max(-0.25, cam.pitch + e.movementY * 0.0025));
});
window.addEventListener('wheel', (e) => {
  if (myId === null) return;
  cam.dist = Math.min(20, Math.max(3, cam.dist + Math.sign(e.deltaY) * 1.2));
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (myId === null) return;
  if (chatting) {
    if (e.key === 'Enter') {
      const m = ui.chatInput.value.trim();
      if (m) send({ t: 'chat', m });
      closeChat();
    } else if (e.key === 'Escape') closeChat();
    return;
  }
  if (e.key === 'Enter') { openChat(); e.preventDefault(); return; }
  keys.add(e.code);
  if (e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

function openChat() {
  chatting = true;
  keys.clear();
  document.exitPointerLock();
  ui.chatInput.hidden = false;
  ui.chatInput.value = '';
  ui.chatInput.focus();
  for (const el of ui.chatLog.children) el.classList.remove('faded');
}
function closeChat() {
  chatting = false;
  ui.chatInput.hidden = true;
  ui.chatInput.blur();
  canvas.requestPointerLock();
}

function addChat(from, text, cls) {
  const el = document.createElement('div');
  if (cls) el.className = cls;
  if (from) {
    const n = document.createElement('b');
    n.style.color = from.color;
    n.textContent = `${from.name}: `;
    el.append(n);
  }
  el.append(text);
  ui.chatLog.append(el);
  while (ui.chatLog.children.length > 40) ui.chatLog.firstChild.remove();
  setTimeout(() => { if (!chatting) el.classList.add('faded'); }, 12000);
}

ui.form.addEventListener('submit', (e) => {
  e.preventDefault();
  const name = ui.name.value.trim();
  localStorage.setItem('starfall.name', name);
  localStorage.setItem('starfall.race', picker.race);
  ui.form.querySelector('button').disabled = true;
  connect(name);
});

// ------------------------------------------------------------------ Simulation
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), move = new THREE.Vector3();
const angleLerp = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

const groundHeight = (x, z) => terrain.heightAt(x, z);

// Collision body sized from the character model as posed: races differ a lot in height and
// bulk. Re-measured when the realistic model replaces the placeholder (its height changes).
const _v = new THREE.Vector3(), _o = new THREE.Vector3();
function refreshBody() {
  const c = me.character;
  if (me.body && me.bodyFor === c.height) return;
  me.bodyFor = c.height;
  c.group.updateMatrixWorld(true);
  c.group.getWorldPosition(_o);
  const radii = [];
  c.group.traverse((o) => {
    if (!o.isMesh || o.isSprite) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      _v.fromBufferAttribute(pos, i);
      if (o.isSkinnedMesh) o.applyBoneTransform(i, _v);
      _v.applyMatrix4(o.matrixWorld);
      radii.push(Math.hypot(_v.x - _o.x, _v.z - _o.z));
    }
  });
  radii.sort((a, b) => a - b);
  // Most of the body, not the furthest fingertip or cloak edge.
  me.body = bodyFromModel(radii[Math.floor(radii.length * 0.95)] || PLAYER.radius, c.height || PLAYER.height);
}

function updateLocal(dt) {
  refreshBody();
  fwd.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
  right.set(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
  move.set(0, 0, 0);
  if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(fwd);
  if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(fwd);
  if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
  if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
  const moving = move.lengthSq() > 0;
  if (moving) move.normalize();

  const ground = terrain.heightAt(me.pos.x, me.pos.z);
  const wading = ground < SEA_LEVEL - 0.6;
  const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = (sprint ? SPRINT_SPEED : WALK_SPEED) * myRace.speed * (wading ? 0.55 : 1);

  // Ease horizontal velocity towards the target; less control in the air.
  const k = 1 - Math.exp(-dt * (me.onGround ? 12 : 2.5));
  me.vel.x += (move.x * speed - me.vel.x) * k;
  me.vel.z += (move.z * speed - me.vel.z) * k;

  if (me.onGround && keys.has('Space')) { me.vel.y = JUMP_VELOCITY * myRace.jump; me.onGround = false; }
  me.vel.y -= GRAVITY * myRace.gravity * dt;
  // Integrate in small steps so a sprint or a long frame can't skip through a thin wall.
  const steps = Math.max(1, Math.ceil(Math.hypot(me.vel.x, me.vel.z) * dt / 0.3));
  for (let i = 0; i < steps; i++) {
    const px = me.pos.x, pz = me.pos.z;
    me.pos.addScaledVector(me.vel, dt / steps);
    // Slide along walls, step onto low solids, land on the terrain or on roofs and ramps.
    me.onGround = settleBody(me.pos, me.vel, me.onGround, groundHeight, cities.colliders, px, pz, me.body);
  }

  if (moving) me.yaw = angleLerp(me.yaw, Math.atan2(move.x, move.z), 1 - Math.exp(-dt * 14));
  const hSpeed = Math.hypot(me.vel.x, me.vel.z);
  me.anim = !me.onGround ? ANIM.AIR : hSpeed > WALK_SPEED * myRace.speed + 1 ? ANIM.RUN : hSpeed > 0.5 ? ANIM.WALK : ANIM.IDLE;

  me.character.group.position.copy(me.pos);
  me.character.group.rotation.y = me.yaw;
  me.character.animate(dt, hSpeed, !me.onGround);
}

function updateRemotes(dt, now) {
  const renderT = now - INTERP_DELAY;
  for (const r of remotes.values()) {
    const buf = r.buf;
    let a = buf[0], b = buf[buf.length - 1];
    for (let i = 0; i < buf.length - 1; i++) {
      if (buf[i].t <= renderT && buf[i + 1].t >= renderT) { a = buf[i]; b = buf[i + 1]; break; }
    }
    const span = b.t - a.t;
    const t = span > 0 ? Math.min(1, Math.max(0, (renderT - a.t) / span)) : 1;
    const g = r.character.group;
    g.position.set(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
    g.rotation.y = angleLerp(a.r, b.r, t);
    const speed = span > 0 ? Math.hypot(b.x - a.x, b.z - a.z) / (span / 1000) : 0;
    r.character.animate(dt, speed, b.a === ANIM.AIR);
  }
}

const camTarget = new THREE.Vector3();
function updateCamera(dt) {
  camTarget.set(me.pos.x, me.pos.y + me.character.height * 0.88, me.pos.z);
  const cp = Math.cos(cam.pitch);
  const desired = new THREE.Vector3(
    camTarget.x + Math.sin(cam.yaw) * cp * cam.dist,
    camTarget.y + Math.sin(cam.pitch) * cam.dist,
    camTarget.z + Math.cos(cam.yaw) * cp * cam.dist,
  );
  // Keep the camera out of buildings: pull it in towards the player in front of any solid.
  let blocked = false;
  const STEP = 0.35;
  for (let s = 0.6; s <= cam.dist; s += STEP) {
    const k = s / cam.dist;
    const x = camTarget.x + (desired.x - camTarget.x) * k;
    const y = camTarget.y + (desired.y - camTarget.y) * k;
    const z = camTarget.z + (desired.z - camTarget.z) * k;
    if (cities.colliders.pointBlocked(x, y, z)) {
      desired.lerpVectors(camTarget, desired, Math.max(0.6, s - 0.5) / cam.dist);
      blocked = true;
      break;
    }
  }
  // Keep the camera above the terrain.
  const floor = terrain.heightAt(desired.x, desired.z) + 0.6;
  if (desired.y < floor) desired.y = floor;
  // Snap in when a wall comes between; ease back out smoothly.
  if (blocked && camera.position.distanceTo(camTarget) > desired.distanceTo(camTarget)) camera.position.copy(desired);
  else camera.position.lerp(desired, 1 - Math.exp(-dt * 20));
  camera.lookAt(camTarget);

  // Shadow camera follows the player.
  sun.position.copy(me.pos).addScaledVector(SUN_DIR, 150);
  sun.target.position.copy(me.pos);
  sky.update(camera);
}

function updateHud() {
  const p = me.pos;
  const city = cityAt(p.x, p.z);
  const place = city ? city.name : terrain.biomeAt(p.x, p.z);
  ui.where.textContent = `${place} · ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)}`;
  ui.nav.innerHTML = '';
  for (const b of cities.bearings(p, cam.yaw)) {
    if (b.def.id === city?.id) continue;
    const el = document.createElement('div');
    const dot = document.createElement('span');
    dot.style.color = b.faction.color;
    dot.textContent = '◆ ';
    const km = b.dist >= 1000 ? `${(b.dist / 1000).toFixed(1)} km` : `${Math.round(b.dist / 10) * 10} m`;
    el.append(dot, `${b.arrow} ${b.def.name} · ${km}`);
    ui.nav.append(el);
  }
  ui.net.textContent = `${remotes.size + 1} online · ${ping} ms`;
}

let last = 0;
function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  updateLocal(dt);
  updateRemotes(dt, now);
  world.update(me.pos);
  cities.update(dt, me.pos);
  updateCamera(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
