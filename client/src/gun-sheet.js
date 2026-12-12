// Capture helper for tools/guns/shots.mjs (Q.8): not imported by the game, so it is not in the build. Renders the held guns in
// third person on the game's own characters (old race model and the Quaternius qchar), side or front, as one PNG data URL.

import * as THREE from 'three';
import { Character } from './character.js';
import { QCharacter, loadQ } from './q-character.js';
import { gunModel } from './viewmodel.js';

/** { weapons, tier, q, view: 'side'|'front', race, team } -> data URL of a row of characters, one per weapon. */
export async function gunSheet({ weapons, tier = 1, q = false, view = 'side', race = 'terran', team = 0, cell = 360 }) {
  if (q) await loadQ();
  const canvas = document.createElement('canvas');
  canvas.width = cell * weapons.length; canvas.height = Math.round(cell * 1.15);
  const r = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: true });
  r.setSize(canvas.width, canvas.height, false);
  r.setScissorTest(true);
  r.setClearColor('#46525e');
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#cfe6ff', '#7a6a3a', 2.2));
  const key = new THREE.DirectionalLight('#ffd2a8', 3); key.position.set(2, 4, 5);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#ffe9b8', 1.5); rim.position.set(-3, 2, -4);
  scene.add(rim);
  const chars = [];
  for (const w of weapons) {
    const c = q ? new QCharacter(race, '#3a6ea5', null, { faction: 'aurex' }) : new Character(race, '#3a6ea5', null, {});
    c.setWeapon(gunModel(w, team, tier));
    scene.add(c.group);
    chars.push(c);
  }
  if (q) await new Promise((res) => setTimeout(res, 1500));   // the qchar's rig installs when its file has loaded
  await new Promise((res) => setTimeout(res, 800));
  weapons.forEach((w, i) => {
    const c = chars[i];
    c.group.position.set(i * 3 * 0, 0, 0);
    c.group.rotation.y = 0;
    for (let k = 0; k < 8; k++) c.animate(0.05, 0, false);
  });
  const frames = [];
  weapons.forEach((w, i) => {
    chars.forEach((c, j) => { c.group.visible = i === j; });
    const x = i * cell;
    r.setViewport(x, 0, cell, canvas.height); r.setScissor(x, 0, cell, canvas.height);
    const cam = new THREE.PerspectiveCamera(30, cell / canvas.height, 0.1, 50);
    const h = chars[i].height || 1.8;
    // the character faces +Z; its right hand (the gun) is on its -X side
    if (view === 'side') cam.position.set(-4.6, h * 0.62, 0.9); else cam.position.set(0.5, h * 0.62, 4.6);
    cam.lookAt(0, h * 0.58, 0.3);
    r.render(scene, cam);
  });
  const url = canvas.toDataURL('image/png');
  for (const c of chars) c.dispose();
  r.dispose();
  return url;
}
