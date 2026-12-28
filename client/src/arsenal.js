// The held weapons: one file with every model (tools/weapons), one material per faction and tier. Until it has loaded, or if it is missing, or with
// `?procgun`, viewmodel.js keeps its plain built-in weapons.

import * as THREE from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { attribute, clamp, float, mix, positionGeometry, smoothstep, step, vec3 } from 'three/tsl';
import { parseSfm } from './soldier-kit.js';
import { noise3 } from './surface-detail.js';
import { ARSENAL_URL, WEAPON_PAINT, TIER_GLOW, THUMB_AS, VIEW, clampTier, procGunRequested } from './arsenal-data.js';
import { TEAMS } from '../../shared/game/data.js';

let file = null, started = null;
const listeners = [], geos = new Map(), mats = new Map();

/** Calls `fn` now if the weapons are loaded, else when they are (never if that fails). Returns an unsubscribe function. */
export function onArsenal(fn) {
  if (file) { fn(); return () => {}; }
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}
/** The right thumb's three joints of `THUMB_AS`, body by body. */
function closeThumbs(weapons) {
  for (const [id, as] of Object.entries(THUMB_AS)) {
    const fit = weapons[id]?.right.fit, from = weapons[as]?.right.fit;
    for (const b of Object.keys(fit || {})) if (from?.[b]) fit[b].joints.splice(0, 3, ...from[b].joints.slice(0, 3));
  }
}
/** Starts loading (once); resolves to true when the weapons are there. */
export function startArsenal(url = ARSENAL_URL) {
  if (started) return started;
  if (procGunRequested(globalThis.location?.search)) return (started = Promise.resolve(false));
  started = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); })
    .then((buf) => { file = parseSfm(buf); closeThumbs(file.meta.weapons); for (const fn of listeners.splice(0)) fn(); return true; })
    .catch((e) => { console.warn('Weapon models unavailable, keeping the built-in ones.', e.message); return false; });
  return started;
}

/** Is part tier `t` shown at gear tier `tier`? Positive: from that tier on; negative: only below it. */
export const shownAt = (t, tier) => t === 0 || (t > 0 ? tier >= t : tier < -t);

function geometry(id, tier) {
  const keys = Object.keys(file.meta.arrays).filter((k) => k.startsWith(`${id}/idx/`)).map((k) => Number(k.split('/')[2])).filter((t) => shownAt(t, tier)), key = `${id}|${keys}`;
  if (geos.has(key)) return geos.get(key);
  const g = new THREE.BufferGeometry(), F = (n, k) => new THREE.BufferAttribute(Float32Array.from(file.get(`${id}/${n}`)), k);
  g.setAttribute('position', F('pos', 3)); g.setAttribute('normal', F('nrm', 3)); g.setAttribute('cls', F('cls', 1)); g.setAttribute('ew', F('ew', 2));
  const parts = keys.map((t) => file.get(`${id}/idx/${t}`)), all = new Uint16Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  g.setIndex(new THREE.BufferAttribute(all, 1)); g.computeBoundingSphere();
  geos.set(key, g);
  return g;
}

/** One material for all weapons of a faction at a tier: the vertex class picks paint, metal, grip, lamp or lens; chamfers lose their paint first. */
export function weaponMaterial(faction, tier) {
  const key = `${faction}|${tier}`;
  if (mats.has(key)) return mats.get(key);
  const P = WEAPON_PAINT[faction] || WEAPON_PAINT.aurex, m = new MeshStandardNodeMaterial(), names = file ? file.meta.classes : ['paint', 'second', 'metal', 'steel', 'trim', 'grip', 'glow', 'glass'];
  const cls = attribute('cls', 'float'), ew = attribute('ew', 'vec2'), ao = ew.x, edge = ew.y, p = positionGeometry;
  const col = (h) => { const c = new THREE.Color(h); return vec3(c.r, c.g, c.b); };
  const choose = (f) => names.slice(1).reduce((a, c, i) => mix(a, f(c), step(i + 0.5, cls)), f(names[0]));
  const is = (c) => { const i = names.indexOf(c); return step(i - 0.5, cls).mul(step(cls, i + 0.5)); };
  const broad = noise3(p.mul(28)), mid = noise3(p.mul(95)), fine = noise3(p.mul(420)), brushed = noise3(p.mul(vec3(900, 900, 40)));
  const painted = is('paint').add(is('second')), lit = is('glow'), bareMetal = is('metal').add(is('steel')).add(is('trim'));
  const chip = clamp(edge.mul(smoothstep(0.62 - 0.32 * P.wear, 0.78 - 0.2 * P.wear, broad.mul(0.5).add(mid.mul(0.5)))).add(smoothstep(0.80 - 0.10 * P.wear, 0.84 - 0.10 * P.wear, broad.mul(0.6).add(mid.mul(0.4))).mul(0.8)), 0, 1).mul(painted);
  const grime = clamp(smoothstep(0.75, 0.25, ao).mul(0.9).add(smoothstep(0.5, 0.95, broad).mul(0.35)), 0, 1).mul(P.dirt).mul(float(1).sub(lit)).mul(float(1).sub(is('glass')));
  const base = choose((c) => col(P[c][0])).mul(broad.mul(0.12).add(fine.mul(0.10)).add(0.89));
  m.colorNode = mix(mix(base, col(P.bare), chip), col('#241d16'), grime.mul(0.6)).mul(mix(float(1), ao, 0.45)).mul(mix(float(1), edge.mul(0.5).add(1), bareMetal));
  m.roughnessNode = clamp(choose((c) => float(P[c][1])).add(grime.mul(0.35)).add(fine.sub(0.5).mul(0.16)).add(brushed.sub(0.5).mul(bareMetal).mul(0.14)).sub(edge.mul(bareMetal).mul(0.10)), 0.05, 1);
  m.metalnessNode = clamp(mix(choose((c) => float(P[c][2])), float(0.9), chip).mul(float(1).sub(grime.mul(0.6))), 0, 1);
  m.aoNode = ao;
  m.emissiveNode = col(P.glow[0]).mul(lit).mul(TIER_GLOW[tier]).add(col(P.glow[0]).mul(is('glass')).mul(0.06));
  mats.set(key, m);
  return m;
}

/**
 * The held weapon for a weapon id and gear tier, or null (not loaded, or no such model). `userData`: `muzzle` and `eject` (points), `holds` { right, left?,
 * stock?, kind } for the hands (hands.js), and `view` (first person).
 */
export function arsenalModel(weapon, team, tier = 1) {
  const M = file?.meta.weapons[weapon];
  if (!M) return null;
  const t = clampTier(tier), faction = TEAMS[team]?.faction === 'unbound' ? 'unbound' : 'aurex', g = new THREE.Group(), mesh = new THREE.Mesh(geometry(weapon, t), weaponMaterial(faction, t));
  mesh.castShadow = mesh.receiveShadow = true; mesh.userData.shared = true;   // geometry and material stay when the weapon is put away
  g.name = `${/blade|maul|ram/.test(M.kind) ? 'melee' : 'gun'}:${weapon}`; g.add(mesh);
  Object.assign(g.userData, { muzzle: new THREE.Vector3(...M.muzzle), eject: new THREE.Vector3(...M.eject), holds: M, view: VIEW[M.kind], real: true });
  return g;
}
