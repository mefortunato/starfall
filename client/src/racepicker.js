// Race selection on the login screen: four race cards, stat bars and a turntable preview of
// the chosen model, rendered with its own small renderer until the player makes planetfall.

import * as THREE from 'three';
import { RACES, RACE_IDS, STATS, STAT_MAX, getRace } from '../../shared/races.js';
import { Character } from './character.js';

const PREVIEW_COLOR = '#38f2ff';

export function createRacePicker(container, canvas, initial) {
  let race = getRace(initial).id;

  // ---------------------------------------------------------------- DOM
  const cards = document.createElement('div');
  cards.className = 'race-cards';
  const details = document.createElement('div');
  details.className = 'race-details';
  container.append(cards, details);

  const buttons = new Map();
  for (const id of RACE_IDS) {
    const r = RACES[id];
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'race-card';
    b.innerHTML = '<b></b><span></span>';
    b.querySelector('b').textContent = r.name;
    b.querySelector('span').textContent = r.focus;
    b.addEventListener('click', () => select(id));
    cards.append(b);
    buttons.set(id, b);
  }

  function renderDetails() {
    const r = RACES[race];
    details.replaceChildren();
    const blurb = document.createElement('p');
    blurb.className = 'race-blurb';
    blurb.textContent = r.blurb;
    details.append(blurb);
    for (const s of STATS) {
      const row = document.createElement('div');
      row.className = 'stat';
      const label = document.createElement('span');
      label.textContent = s.label;
      const bar = document.createElement('i');
      bar.style.setProperty('--v', r.stats[s.id] / STAT_MAX);
      const val = document.createElement('em');
      val.textContent = r.stats[s.id];
      row.append(label, bar, val);
      details.append(row);
    }
    const mods = document.createElement('p');
    mods.className = 'race-mods';
    const pct = (v) => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
    mods.textContent = `Run speed ${pct(r.speed)} · Jump ${pct(r.jump)}${r.gravity < 1 ? ' · Slow fall' : ''}`;
    details.append(mods);
  }

  // ---------------------------------------------------------------- Turntable preview
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.width, canvas.height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#c9b6ff', '#8a4a30', 2.2));
  const key = new THREE.DirectionalLight('#ffd2a8', 3);
  key.position.set(2, 4, 5);
  const rim = new THREE.DirectionalLight('#38f2ff', 2);
  rim.position.set(-3, 2, -4);
  scene.add(key, rim);
  const pad = new THREE.Mesh(
    new THREE.CylinderGeometry(1.3, 1.4, 0.12, 6),
    new THREE.MeshStandardMaterial({ color: '#1d1438', emissive: '#38f2ff', emissiveIntensity: 0.08, flatShading: true }),
  );
  pad.position.y = -0.06;
  scene.add(pad);
  const camera = new THREE.PerspectiveCamera(30, canvas.width / canvas.height, 0.1, 50);

  let character = null;
  function select(id) {
    race = id;
    for (const [rid, b] of buttons) b.classList.toggle('on', rid === id);
    renderDetails();
    if (character) { scene.remove(character.group); character.dispose(); }
    character = new Character(id, PREVIEW_COLOR, null);
    character.group.rotation.y = 0.5;
    scene.add(character.group);
  }

  // Frame the whole model, whatever its size (it changes when the full model finishes loading).
  function frameCamera() {
    const h = character.height;
    camera.position.set(0, h * 0.62, h * 2.4 + 1.2);
    camera.lookAt(0, h * 0.48, 0);
  }

  let running = true, last = performance.now(), t = 0;
  function frame(now) {
    if (!running) return;
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    t += dt;
    character.group.rotation.y += dt * 0.5;
    // Mostly idle, with a short walk every few seconds to show off the gait.
    const walking = t % 8 > 5.5;
    character.animate(dt, walking ? 6 : 0, false);
    frameCamera();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  select(race);
  requestAnimationFrame(frame);

  return {
    get race() { return race; },
    dispose() {
      running = false;
      if (character) character.dispose();
      pad.geometry.dispose();
      pad.material.dispose();
      renderer.dispose();
    },
  };
}
