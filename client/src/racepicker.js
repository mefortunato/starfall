// Race selection on the login screen: four race cards, stat bars and a turntable preview of
// the chosen model, rendered with its own small renderer until the player makes planetfall.

import * as THREE from 'three';
import { RACES, RACE_IDS, getRace } from '../../shared/races.js';
import { Character } from './character.js';
import { PREVIEW, newPreview, setMode, stepPreview } from './racepicker-data.js';

const PREVIEW_COLOR = '#ffcf5a'; // Aurex gold trim, so the preview matches the grassland look

export function createRacePicker(container, canvas, initial) {
  let race = getRace(initial).id;
  const onChange = [];

  // ---------------------------------------------------------------- DOM
  const cards = document.createElement('div');
  cards.className = 'race-cards';
  const details = document.createElement('div');
  details.className = 'race-details';
  const modeBar = document.createElement('div');
  modeBar.className = 'preview-modes';
  container.append(cards, modeBar, details);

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

  // Preview mode buttons: Auto (loop), Idle / Jog / Sprint (hold), Slow (0.25x time).
  const preview = newPreview();
  const modeButtons = new Map();
  function modeButton(id, label, title, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preview-mode';
    b.dataset.mode = id;
    b.title = title;
    b.textContent = label;
    b.addEventListener('click', onClick);
    modeBar.append(b);
    modeButtons.set(id, b);
  }
  modeButton('auto', 'Auto', 'Cycle idle, jog and sprint', () => setMode(preview, 'auto'));
  for (const m of PREVIEW.modes) modeButton(m, PREVIEW.labels[m], `Show the ${PREVIEW.labels[m].toLowerCase()} at this race's speed`, () => setMode(preview, m));
  modeButton('slow', 'Slow', 'Slow motion', () => { preview.slow = !preview.slow; });
  function syncButtons() {
    for (const [id, b] of modeButtons) {
      const on = id === 'slow' ? preview.slow : id === 'auto' ? preview.auto : !preview.auto && preview.mode === id;
      b.classList.toggle('on', on);
    }
  }
  syncButtons();

  function renderDetails() {
    const r = RACES[race];
    details.replaceChildren();
    const blurb = document.createElement('p');
    blurb.className = 'race-blurb';
    blurb.textContent = r.blurb;
    details.append(blurb);
    // The numbers that really differ between races, each as a bar against the best of the four.
    const best = (f) => Math.max(...RACE_IDS.map((id) => f(RACES[id])));
    const rows = [
      ['Health', (x) => x.hp, (v) => `${v}`],
      ['Run speed', (x) => x.speed, (v) => `${Math.round(v * 100)}%`],
      ['Jump', (x) => x.jump, (v) => `${Math.round(v * 100)}%`],
      ['Regeneration', (x) => x.regen, (v) => (v ? `${v}/s` : 'none')],
    ];
    for (const [name, get, fmt] of rows) {
      const row = document.createElement('div');
      row.className = 'stat';
      const label = document.createElement('span');
      label.textContent = name;
      const bar = document.createElement('i');
      bar.style.setProperty('--v', best(get) ? get(r) / best(get) : 0);
      const val = document.createElement('em');
      val.textContent = fmt(get(r));
      row.append(label, bar, val);
      details.append(row);
    }
    const mods = document.createElement('p');
    mods.className = 'race-mods';
    const pct = (v) => `${v >= 1 ? '+' : ''}${Math.round((v - 1) * 100)}%`;
    mods.textContent = `Run speed ${pct(r.speed)} · Jump ${pct(r.jump)}${r.gravity < 1 ? ' · Slow fall' : ''}`;
    details.append(mods);
    if (r.perk) {
      const perk = document.createElement('p');
      perk.className = 'race-mods';
      perk.textContent = r.perk;
      details.append(perk);
    }
  }

  // ---------------------------------------------------------------- Turntable preview
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.width, canvas.height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#cfe6ff', '#7a6a3a', 2.2));
  const key = new THREE.DirectionalLight('#ffd2a8', 3);
  key.position.set(2, 4, 5);
  const rim = new THREE.DirectionalLight('#ffe9b8', 2);
  rim.position.set(-3, 2, -4);
  scene.add(key, rim);
  // A treadmill belt: the runner stays put and the stripes scroll under it, so the run reads as motion.
  const belt = new THREE.Mesh(
    new THREE.BoxGeometry(PREVIEW.beltWidth, 0.12, PREVIEW.beltLength),
    new THREE.MeshStandardMaterial({ color: '#5a6a36', emissive: '#8fc257', emissiveIntensity: 0.06, flatShading: true }),
  );
  belt.position.y = -0.06;
  scene.add(belt);
  const stripeCount = Math.round(PREVIEW.beltLength / PREVIEW.stripeGap), stripeSpan = stripeCount * PREVIEW.stripeGap;
  const stripeGeo = new THREE.BoxGeometry(PREVIEW.beltWidth * 0.92, 0.012, 0.06);
  const stripes = [];
  for (let i = 0; i < stripeCount; i++) {
    const m = new THREE.Mesh(stripeGeo, new THREE.MeshBasicMaterial({ color: '#e8dca4', transparent: true, opacity: 0.4, depthWrite: false }));
    scene.add(m);
    stripes.push(m);
  }
  function moveStripes() {
    for (let i = 0; i < stripeCount; i++) {
      const u = (((i * PREVIEW.stripeGap - preview.ground) % stripeSpan) + stripeSpan) % stripeSpan / stripeSpan; // 0..1 along the belt
      const m = stripes[i];
      m.position.set(0, 0.008, (u - 0.5) * stripeSpan);
      m.material.opacity = 0.45 * Math.sin(Math.PI * u) ** 1.5; // fade at both ends so stripes do not pop
    }
  }
  const camera = new THREE.PerspectiveCamera(30, canvas.width / canvas.height, 0.1, 50);

  let character = null;
  function select(id) {
    race = id;
    for (const [rid, b] of buttons) b.classList.toggle('on', rid === id);
    renderDetails();
    for (const f of onChange) f(id);
    if (character) { scene.remove(character.group); character.dispose(); }
    character = new Character(id, PREVIEW_COLOR, null);
    character.group.rotation.y = 0;
    character.relocate();
    scene.add(character.group);
  }

  // Frame the whole model, whatever its size (it changes when the full model finishes loading). The camera orbits
  // (the turntable) while idle and settles on a 3/4 side view while running; the runner itself never turns.
  function frameCamera() {
    const h = character.height, d = h * PREVIEW.camDist + 1.0;
    camera.position.set(Math.sin(preview.azimuth) * d, h * PREVIEW.camHeight, Math.cos(preview.azimuth) * d);
    camera.lookAt(0, h * PREVIEW.lookHeight, 0);
  }

  let running = true, last = performance.now();
  function frame(now) {
    if (!running) return;
    const raw = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dt = stepPreview(preview, raw, RACES[race].speed);
    // The existing character animation, at the race's real jog / sprint speed (it walks on the spot).
    character.animate(dt, preview.speed, false);
    moveStripes();
    syncButtons();
    frameCamera();
    renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  select(race);
  requestAnimationFrame(frame);

  return {
    get race() { return race; },
    onChange: (f) => onChange.push(f),
    get preview() { return preview; },
    dispose() {
      running = false;
      if (character) character.dispose();
      belt.geometry.dispose();
      belt.material.dispose();
      stripeGeo.dispose();
      for (const m of stripes) m.material.dispose();
      renderer.dispose();
    },
  };
}
