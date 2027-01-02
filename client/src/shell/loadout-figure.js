// The soldier standing in the middle of the loadout screen (hud.js respawnPanel): your race in your faction's armour,
// holding what you picked. Its own small renderer, which draws only while the screen is up.

import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { makeCharacter, qPrefs } from '../q-character.js';
import { gunModel } from '../viewmodel.js';

const FRAME_MS = 33;   // 30 frames a second is plenty for somebody standing still

export function createFigure() {
  const canvas = document.createElement('canvas');
  canvas.className = 'lo-figure';
  canvas.width = 440; canvas.height = 560;
  let renderer = null, ready = false, character = null, key = '', last = 0, raf = 0, dead = false;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#bcd6f2', '#3a3630', 1.3));
  const front = new THREE.DirectionalLight('#ffd9ac', 3.2); front.position.set(2, 4, 5);
  const rim = new THREE.DirectionalLight('#ffcf8a', 3.4); rim.position.set(-3, 2, -4);
  scene.add(front, rim);
  const camera = new THREE.PerspectiveCamera(26, canvas.width / canvas.height, 0.1, 50);

  const frame = (now) => {
    raf = 0;
    if (dead || !canvas.isConnected || !canvas.getClientRects().length) return; // off screen: stop until shown again
    raf = requestAnimationFrame(frame);
    if (!ready || !character || now - last < FRAME_MS) return;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    character.animate(dt, 0, false);
    const h = character.height;
    camera.position.set(h * 1.2, h * 0.62, h * 2.3);
    camera.lookAt(0, h * 0.5, 0);
    renderer.render(scene, camera);
  };

  const start = () => {
    if (!renderer) {
      try {
        renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL: new URLSearchParams(location.search).has('webgl') });
        renderer.setClearColor(0x000000, 0);
        renderer.setSize(canvas.width, canvas.height, false);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.init().then(() => { if (dead) renderer.dispose(); else ready = true; }).catch((e) => console.warn('loadout figure unavailable', e.message));
      } catch (e) { console.warn('loadout figure unavailable', e.message); dead = true; }
    }
    if (!raf && !dead) raf = requestAnimationFrame(frame);
  };

  return {
    canvas,
    /** Call each time the screen is drawn: rebuilds the figure only when who or what it shows changed. */
    show({ race, faction, color, team, prof, weapon }) {
      const next = [race, faction, prof, weapon].join();
      if (next !== key) {
        key = next;
        if (character) { scene.remove(character.group); character.dispose(); }
        character = makeCharacter(race, color, null, { faction, seed: 'picker', prefs: qPrefs(), prof });
        character.setWeapon(gunModel(weapon, team));
        character.relocate();
        scene.add(character.group);
      }
      start();
    },
    dispose() {
      dead = true;
      cancelAnimationFrame(raf);
      character?.dispose();
      if (ready) renderer.dispose();
    },
  };
}
