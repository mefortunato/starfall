// Asset gallery: browse every city asset and both full cities with an orbit camera.
// Open /gallery.html (dev server or production build). #aurex/<asset> deep-links.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FACTIONS } from '../../shared/cities.js';
import { createSky, HORIZON } from './sky.js';
import { Builder } from './cities/kit.js';
import { AUREX_ASSETS, buildAurexPrime } from './cities/aurex.js';
import { UNBOUND_ASSETS, buildCinderhold } from './cities/unbound.js';
import { Character } from './character.js';
import { startPropKit } from './propkit.js';


const GROUPS = [
  { key: 'aurex', faction: FACTIONS.aurex, city: ['Aurex Prime (whole city)', buildAurexPrime], assets: AUREX_ASSETS, ground: '#7f8794' },
  { key: 'unbound', faction: FACTIONS.unbound, city: ['Cinderhold (whole city)', buildCinderhold], assets: UNBOUND_ASSETS, ground: '#4d3a2e' },
];

const view = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
view.append(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HORIZON, 400, 1400);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 3000);
scene.add(new THREE.HemisphereLight('#b49cf0', '#8a4a30', 1.7));
const sun = new THREE.DirectionalLight('#ffd2a8', 3.2);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.05;
scene.add(sun, sun.target);
const sky = createSky(scene);
const LIGHT_DIR = new THREE.Vector3(-0.5, 0.75, 0.6).normalize();

const groundMat = new THREE.MeshStandardMaterial({ color: '#7f8794', roughness: 1 });
const ground = new THREE.Mesh(new THREE.CircleGeometry(1500, 64).rotateX(-Math.PI / 2), groundMat);
ground.receiveShadow = true;
scene.add(ground);

// A player figure for scale.
const scaleGuy = new Character('terran', '#38f2ff', null);
scene.add(scaleGuy.group);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2 - 0.02;

let current = null;
let solids = null;
let showSolids = new URLSearchParams(location.search).has('solids');

/** Translucent red shapes for every collider of the current asset. */
function solidsMesh(colliders) {
  const group = new THREE.Group();
  const fill = new THREE.MeshBasicMaterial({ color: '#ff2a2a', transparent: true, opacity: 0.25, depthWrite: false });
  const edge = new THREE.LineBasicMaterial({ color: '#ff6a6a' });
  for (const c of colliders) {
    let geo;
    if (c.kind === 'cyl') {
      geo = new THREE.CylinderGeometry(c.r, c.r, c.top - c.y0, 16).translate(c.x, (c.top + c.y0) / 2, c.z);
    } else {
      geo = new THREE.BoxGeometry(c.hx * 2, 1, c.hz * 2);
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const lx = p.getX(i), lz = p.getZ(i);
        p.setY(i, p.getY(i) > 0 ? c.top + (c.gx || 0) * lx + (c.gz || 0) * lz : c.y0);
      }
      geo.rotateY(c.yaw).translate(c.x, 0, c.z);
    }
    group.add(new THREE.Mesh(geo, fill), new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge));
  }
  group.renderOrder = 5;
  return group;
}

function refreshSolids() {
  if (solids) { scene.remove(solids); solids.traverse((o) => o.geometry?.dispose()); solids = null; }
  if (showSolids && current) { solids = solidsMesh(current.colliders); scene.add(solids); }
}
const buttons = [];

function show(group, name, make) {
  if (current) { scene.remove(current.group); current.dispose(); }
  current = make();
  scene.add(current.group);
  groundMat.color.set(group.ground);
  for (const b of buttons) b.el.classList.toggle('on', b.group === group && b.name === name);
  history.replaceState(null, '', `${location.search}#${group.key}/${encodeURIComponent(name)}`);
  refreshSolids();

  // Frame the asset: fit its bounding sphere, looking from the sunlit side.
  const box = new THREE.Box3().setFromObject(current.group);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const r = Math.max(sphere.radius, 3);
  scaleGuy.group.position.set(box.max.x + 1.5, 0, box.max.z + 1.5);
  if (r > 100) scaleGuy.group.position.set(0, 0, 0);
  // Assets face +Z: look at them from the front-right, lit from the front-left.
  const dir = new THREE.Vector3(0.75, 0, 1).normalize();
  const dist = r / Math.sin((camera.fov * Math.PI) / 360) * 0.95;
  controls.target.copy(sphere.center).setY(Math.max(sphere.center.y * 0.8, 1));
  camera.position.copy(controls.target).addScaledVector(dir, dist * 0.85).setY(controls.target.y + dist * 0.45);
  controls.update();

  const ext = Math.max(r * 1.2, 20);
  Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: ext * 4 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.position.copy(sphere.center).addScaledVector(LIGHT_DIR, ext * 2);
  sun.target.position.copy(sphere.center);
}

const side = document.getElementById('side');
side.innerHTML = '<h1>STARFALL</h1><p>City asset gallery</p><label style="font-size:12px;cursor:pointer"><input type="checkbox" id="solids"> Show solids (collision)</label>';
const solidsBox = side.querySelector('#solids');
solidsBox.checked = showSolids;
solidsBox.onchange = () => { showSolids = solidsBox.checked; refreshSolids(); };
for (const g of GROUPS) {
  const h = document.createElement('h2');
  h.textContent = g.faction.name.toUpperCase();
  h.style.color = g.faction.color;
  const motto = document.createElement('p');
  motto.textContent = g.faction.motto;
  side.append(h, motto);
  const entries = [[g.city[0], () => g.city[1]()], ...Object.entries(g.assets).map(([n, draw]) => [n, () => {
    const b = new Builder();
    draw(b);
    return b.build();
  }])];
  for (const [name, make] of entries) {
    const el = document.createElement('button');
    el.textContent = name;
    el.style.color = g.faction.color;
    el.onclick = () => show(g, name, make);
    side.append(el);
    buttons.push({ el, group: g, name, make });
  }
}

function resize() {
  const w = view.clientWidth, h = view.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const [gk, an] = decodeURIComponent(location.hash.slice(1)).split('/');
await startPropKit();   // Q.10: kit props in the city assets (?procprops shows the procedural ones): wait, assets are built once
const start = buttons.find((b) => b.group.key === gk && b.name === an) || buttons[0];
show(start.group, start.name, start.make);

const clock = new THREE.Timer();
let t = 0;
renderer.setAnimationLoop(() => {
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.1);
  t += dt;
  current.update(dt, t);
  scaleGuy.animate(dt, 0, false);
  controls.update();
  sky.update(camera);
  renderer.render(scene, camera);
});
