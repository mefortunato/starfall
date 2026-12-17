// Browser-side renderer for G.2 armor icon atlas (invoked by tools/icons/render-armor-icons.mjs).
// Builds every (family, piece) from G.4's specsForPiece + q-armour BUILD and renders it into a WebP sprite atlas.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ARMOR_FAMILIES } from '../../shared/game/items-data.js';
import { Q_MODEL, Q_PATCHES } from '../../client/src/q-character-data.js';
import { ARMOR_ATLAS } from '../../client/src/item-icons-data.js';
import { specsForPiece, tierMaterial } from '../../client/src/gear-sockets.js';
import { BUILD, Pieces, contextFor, san } from '../../client/src/q-armour.js';

const TORSO_PATCH_BONES = new Set(['spine_03', 'spine_02']);
const LEG_PATCH_BONES = new Set(['thigh_r', 'calf_l']);
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const eul = (x = 0, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const M4 = (pos, quat, scale) => new THREE.Matrix4().compose(pos, quat || new THREE.Quaternion(), scale || v3(1, 1, 1));
const rbox = (w, h, d, r) => new RoundedBoxGeometry(w, h, d, 2, r ?? Math.min(w, h, d) * 0.25);

async function loadBaseBody() {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.loadAsync(`${Q_MODEL.base}Superhero_Male_FullBody.glb`);
  const root = gltf.scene;
  root.traverse((o) => { if (o.isSkinnedMesh) o.userData.qrole = 'body'; });
  root.updateMatrixWorld(true);
  return root;
}

function buildPieceGroup(template, faction, piece, family) {
  const ctx = contextFor(template, 'male', faction);
  const P = new Pieces();
  const { specs, patches } = specsForPiece(piece, family, { open: false });
  for (const spec of specs) BUILD[spec.kind]?.(P, spec, ctx);
  if (patches) {
    const allow = piece === 'chest' ? TORSO_PATCH_BONES : LEG_PATCH_BONES;
    for (const p of Q_PATCHES) {
      if (!allow.has(p.bone)) continue;
      const pts = ctx.groups.get(san(p.bone)) || [];
      if (!pts.length) continue;
      const b = new THREE.Box3();
      for (const pt of pts) b.expandByPoint(pt);
      const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
      const at = c.clone().add(v3(p.at[0] * s.x, p.at[1] * s.y, p.at[2] * s.z + s.z * 0.1));
      P.add(p.bone, 'patch', rbox(p.size[0], p.size[1], 0.03, 0.006), M4(at, eul(0, 0, p.rot)));
    }
  }
  const group = new THREE.Group();
  for (const it of P.list) {
    const mat = tierMaterial(faction, it.mat, 3);
    const mesh = new THREE.Mesh(it.geo, mat);
    group.add(mesh);
  }
  return group;
}

export async function renderAtlas() {
  const cell = ARMOR_ATLAS.cell;
  const cols = ARMOR_ATLAS.cols;
  const rows = ARMOR_ATLAS.rows;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(cell, cell, false);
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.28;

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xd8ecff, 0x263244, 1.35));
  const key = new THREE.DirectionalLight(0xfff6ea, 2.2);
  key.position.set(2.2, 3.0, 2.6);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0x7cc4ff, 0.95);
  fill.position.set(-2.5, 1.0, 1.5);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 1.15);
  rim.position.set(-0.6, 2.0, -3.0);
  scene.add(rim);

  const fov = 30;
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.01, 20);
  const template = await loadBaseBody();

  const atlas = document.createElement('canvas');
  atlas.width = cols * cell;
  atlas.height = rows * cell;
  const ctx2d = atlas.getContext('2d');

  const preview = document.createElement('canvas');
  const pad = 28;
  preview.width = cols * cell + pad;
  preview.height = rows * cell + 36;
  const pctx = preview.getContext('2d');
  pctx.fillStyle = '#0c1119';
  pctx.fillRect(0, 0, preview.width, preview.height);
  pctx.fillStyle = '#dce8f5';
  pctx.font = 'bold 14px monospace';
  pctx.fillText('G.2 Armor Icon Atlas (8 families x 6 pieces)', 12, 22);

  for (const [row, family] of ARMOR_ATLAS.families.entries()) {
    const faction = ARMOR_FAMILIES[family]?.faction || 'aurex';
    for (const [col, piece] of ARMOR_ATLAS.pieces.entries()) {
      const group = buildPieceGroup(template, faction, piece, family);
      const box = new THREE.Box3().setFromObject(group);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      group.position.sub(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.05);
      const az = piece === 'feet' ? 0.85 : 0.55;
      const el = piece === 'shoulders' || piece === 'chest' ? 0.24 : 0.30;
      const dist = (maxDim * 0.5) / Math.tan(THREE.MathUtils.degToRad(fov * 0.5)) * 1.32;
      camera.position.set(
        dist * Math.cos(el) * Math.sin(az),
        dist * Math.sin(el),
        dist * Math.cos(el) * Math.cos(az),
      );
      camera.lookAt(0, 0, 0);

      scene.add(group);
      renderer.render(scene, camera);
      scene.remove(group);
      for (const c of group.children) c.geometry?.dispose();

      ctx2d.drawImage(renderer.domElement, col * cell, row * cell);

      const px = pad + col * cell;
      const py = 32 + row * cell;
      pctx.strokeStyle = '#243247';
      pctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
      pctx.drawImage(renderer.domElement, px, py);
      pctx.fillStyle = '#9bb2c9';
      pctx.font = '10px monospace';
      pctx.fillText(`${family}.${piece}`, px + 4, py + cell - 5);
    }
  }

  renderer.dispose();
  return {
    webp: atlas.toDataURL('image/webp', 0.92),
    previewPng: preview.toDataURL('image/png'),
  };
}

window.renderArmorAtlas = renderAtlas;
