// Browser half of tools/icons/render-armor-icons.mjs: every armour piece of every family (the models the soldiers wear) as a sprite atlas.

import * as THREE from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ARMOR_ATLAS } from '../../client/src/item-icons-data.js';
import { loadBodyFile, loadFamily, buildBody, makeSkeleton, pieceGeometry, armourMaterial } from '../../client/src/soldier-kit.js';

const TURN = { head: 0.55, chest: 0.45, shoulders: 0.5, hands: 0.6, legs: 0.5, feet: 0.8 };
const PAINT_OF = { scrapmail: 'unbound', graven: 'unbound', sapper: 'unbound', rig: 'unbound' };   // the look each family is best known in

window.renderArmorAtlas = async () => {
  const S = ARMOR_ATLAS.cell, big = S * 3, canvas = document.createElement('canvas'), renderer = new THREE.WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL: true, preserveDrawingBuffer: true });
  await renderer.init(); renderer.setPixelRatio(1); renderer.setSize(big, big, false); renderer.setClearColor(0x000000, 0); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  const scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromScene(new RoomEnvironment(), 0.03).texture; scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight('#fff0dc', 3.4); key.position.set(-2, 3, 3); const rim = new THREE.DirectionalLight('#9fcaff', 3); rim.position.set(3, 2, -3); scene.add(key, rim);
  const atlas = document.createElement('canvas'); atlas.width = ARMOR_ATLAS.cols * S; atlas.height = ARMOR_ATLAS.rows * S; const g = atlas.getContext('2d'); g.imageSmoothingQuality = 'high';
  const body = buildBody(await loadBodyFile(), 'terran-m');
  for (const [r, family] of ARMOR_ATLAS.families.entries()) {
    const fam = await loadFamily(family);
    for (const [c, piece] of ARMOR_ATLAS.pieces.entries()) {
      const geo = pieceGeometry(body, family, piece, fam.file)[0], { root, skeleton } = makeSkeleton(body), m = new THREE.SkinnedMesh(geo, armourMaterial(PAINT_OF[family] || 'aurex', family, 2, fam)), grp = new THREE.Group();
      m.frustumCulled = false; root.updateMatrixWorld(true); m.bind(skeleton, new THREE.Matrix4()); grp.add(root, m); grp.rotation.y = TURN[piece]; scene.add(grp); grp.updateMatrixWorld(true);
      const p = geo.attributes.position, v = new THREE.Vector3(), box = new THREE.Box3(); for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(grp.matrixWorld));
      const mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), h = Math.max(size.x, size.y) * 0.54, cam = new THREE.OrthographicCamera(-h, h, h, -h, 0.1, 10);
      cam.position.copy(mid).add(new THREE.Vector3(0, 0.5, 3)); cam.lookAt(mid);
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
      renderer.render(scene, cam); g.drawImage(canvas, c * S, r * S, S, S); scene.remove(grp);
    }
  }
  const preview = document.createElement('canvas'); preview.width = atlas.width; preview.height = atlas.height; const q = preview.getContext('2d'); q.fillStyle = '#1b222b'; q.fillRect(0, 0, preview.width, preview.height); q.drawImage(atlas, 0, 0);
  return { webp: atlas.toDataURL('image/webp', 0.92), previewPng: preview.toDataURL('image/png') };
};
