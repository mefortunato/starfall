// Client half of the outposts system (shared/game/systems/outposts.js): draws the abandoned outposts and gives the
// client's own colliders their walls, so movement prediction, shots and the camera see what the match sees.
// The layout comes from map.outposts (the same seed gives the same pieces), so there is no wire traffic.
//
// One merged mesh per outpost (a handful of draw calls for the whole map), one shared material, vertex colours for
// weathered stone, rust and crate wood with moss at the foot; no faction colour.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OUTPOSTS, OUTPOSTS_LOOK as LOOK } from '../../../shared/game/outposts-data.js';
import { outpostColliders, outpostGround } from '../../../shared/game/outposts.js';

const MOSS = new THREE.Color(LOOK.moss);
const tmp = new THREE.Color();

/** Small deterministic hash in [0, 1) from a few numbers (no Math.random: both clients draw the same ruin). */
function hash(a, b, c = 0) {
  let h = Math.imul(Math.floor(a * 97.13) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.floor(b * 53.71) ^ 0xc2b2ae35, 0x27d4eb2f) ^ Math.imul(c + 1, 0x165667b1);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** The geometry of one piece in world space, with vertex colours (ground = height of the clearing). */
function pieceGeometry(p, ground) {
  const look = OUTPOSTS.PIECES[p.k].look;
  const palette = LOOK[look];
  const base = new THREE.Color(palette[Math.floor(hash(p.x, p.z, 7) * palette.length)]);
  const y = p.y || 0;
  const bottom = ground + y - (y ? 0 : OUTPOSTS.below);
  const rise = p.k === 'ramp' ? 0 : p.h;
  const top = p.k === 'ramp' ? ground + p.h / 2 : ground + y + rise;
  const height = top - bottom;
  const long = p.hx * 2;
  const segs = (p.k === 'wall' || p.k === 'stub' || p.k === 'barricade') ? Math.max(1, Math.round(long / LOOK.segmentLength)) : 1;
  const g = new THREE.BoxGeometry(long, height, p.hz * 2, segs, 1, 1);
  const pos = g.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const slope = p.k === 'ramp' ? p.h / (2 * p.hx) : 0;
  const breaks = p.k === 'wall' || p.k === 'stub';
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i), lz = pos.getZ(i);
    let ly = pos.getY(i) + height / 2;               // 0 at the foot, height at the crest
    const atTop = ly > height - 1e-6;
    // Ramp: the top face follows the slope; ruins: the crest drops unevenly along its length.
    if (atTop && p.k === 'ramp') ly = height + slope * lx;
    else if (atTop && breaks) ly -= hash(Math.round(lx * 2) + p.x, p.z, 3) * LOOK.crestBreak * Math.min(1, height / 2);
    // A little surface noise on the faces so the ruin is not a clean box.
    const nx = (hash(lx + p.x, ly + p.z, 11) - 0.5) * LOOK.rubbleDepth, nz = (hash(lz + p.z, ly + p.x, 13) - 0.5) * LOOK.rubbleDepth;
    pos.setXYZ(i, lx + nx, ly + bottom, lz + nz);
    const shade = 1 + (LOOK.topLight - 1) * Math.min(1, ly / Math.max(height, 0.01));
    tmp.copy(base).multiplyScalar(shade * (0.94 + hash(lx + p.x, lz + p.z, ly) * 0.1));
    if (look === 'stone') tmp.lerp(MOSS, Math.max(0, 1 - ly / LOOK.mossHeight) * 0.55);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Place in the world: the local yaw convention of colliders (x axis = (cos, -sin)) is a rotation about +y of `yaw`.
  g.rotateY(p.yaw);
  g.translate(p.x, 0, p.z);
  return g;
}

export default function outposts(game) {
  const list = game.map?.outposts || [];
  const group = new THREE.Group();
  group.name = 'outposts';
  game.scene.add(group);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: LOOK.roughness, metalness: 0, flatShading: true });
  const meshes = [];
  const solids = [];

  for (const o of list) {
    const ground = outpostGround(game.terrain, o);
    for (const src of outpostColliders(o, ground)) solids.push(game.colliders.add(src));
    const parts = o.pieces.map((p) => {
      const g = pieceGeometry(p, ground);
      // BoxGeometry is indexed; merge needs all geometries alike.
      return g.index ? g.toNonIndexed() : g;
    });
    const geometry = mergeGeometries(parts);
    for (const g of parts) g.dispose();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `outpost-${o.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
    meshes.push(mesh);
  }

  return {
    id: 'outposts',
    dispose() {
      for (const c of solids) game.colliders.remove(c);
      for (const m of meshes) m.geometry.dispose();
      material.dispose();
      game.scene.remove(group);
    },
  };
}
