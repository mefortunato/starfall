// Race selection on the login screen: four race cards, stat bars and a turntable preview of
// the chosen model, rendered with its own small renderer until the player makes planetfall.

import * as THREE from 'three';
import { RACES, RACE_IDS, getRace } from '../../shared/races.js';
import { PREVIEW, newPreview, setMode, stepPreview } from './racepicker-data.js';
import { GAIT_LOOKS, GAIT_LABELS } from './anim-data.js';
import { loadGait, saveGait } from './gait-look.js';
import { makeCharacter, qcharEnabled, setQchar, qPrefs, setQPref } from './q-character.js';
import { Q_BODY_CHOICES, Q_HELM_CHOICES } from './q-race-data.js';   // Q.2: the Quaternius soldier is the default body; the button switches back to the classic model
import { gunModel } from './viewmodel.js';
import { actorLooks } from './actor-look.js';

const PREVIEW_COLORS = { aurex: '#ffcf5a', unbound: '#ff6a2a' }; // Aurex gold trim, so the preview matches the grassland look; the Unbound ember
const FACTION_LABEL = { aurex: 'Aurex', unbound: 'The Unbound' };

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
  modeButton('stopgo', 'Stop/go', 'Jog, stop, jog again: starts and stops', () => setMode(preview, 'stopgo'));
  modeButton('slow', 'Slow', 'Slow motion', () => { preview.slow = !preview.slow; });

  // Q.2: which soldier model the previews and the game use: the Quaternius base character (default) or the classic one (also ?oldchar in the URL).
  const qUse = document.createElement('button');
  qUse.type = 'button'; qUse.className = 'preview-mode'; qUse.dataset.mode = 'qchar-use';
  qUse.title = 'Switch between the new soldier model (Quaternius base character with sci-fi armour) and the classic model, for you and the bots in matches (saved as starfall.qchar; ?oldchar in the URL forces the classic one)';
  qUse.addEventListener('click', () => { setQchar(!qcharEnabled()); select(race); syncButtons(); });
  modeBar.append(qUse);
  // Q.4: preview the faction's armour on each race, and pick the body and helm of your own soldier (the seeded pick otherwise: bots and other
  // players always look as their id says; these choices change how you see your own soldier and the previews).
  const qBar = document.createElement('div');   // its own row (wraps by itself: the mode bar is one line)
  qBar.className = 'preview-modes'; qBar.style.flexWrap = 'wrap';
  modeBar.after(qBar);
  let previewFaction = 'aurex', qlookNow = null;   // qlookNow: the look of the figure on show (for the caption)
  const cycle = (mode, title, get, next, text) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'preview-mode'; b.dataset.mode = mode; b.title = title;
    b.addEventListener('click', () => { next(); select(race); syncButtons(); });
    b.sync = () => { b.hidden = !qcharEnabled(); b.textContent = text(get()); };
    qBar.append(b);
    return b;
  };
  const step = (list, v) => list[(list.indexOf(v) + 1) % list.length];
  const qExtra = [
    cycle('qchar-faction', 'Show the armour of the other faction on every race (Aurex: pale plate, gold and cyan; The Unbound: scrap plate, rust and ember)', () => previewFaction, () => { previewFaction = previewFaction === 'aurex' ? 'unbound' : 'aurex'; }, (v) => `Faction: ${FACTION_LABEL[v]}`),
    cycle('qchar-body', 'Body of your own soldier: auto follows the seeded pick, or choose male or female', () => qPrefs().body, () => setQPref('body', step(Q_BODY_CHOICES, qPrefs().body)), (v) => `Body: ${v}`),
    cycle('qchar-helm', 'Helm of your own soldier: auto follows the seeded pick; open shows the face and hair', () => qPrefs().helm, () => setQPref('helm', step(Q_HELM_CHOICES, qPrefs().helm)), (v) => `Helm: ${v}`),
  ];
  const lookNote = document.createElement('span');
  lookNote.className = 'preview-look-note'; lookNote.dataset.mode = 'qchar-note';
  lookNote.style.cssText = 'flex-basis:100%;font-size:12px;opacity:0.75';
  qBar.append(lookNote);
  function syncButtons() {
    for (const b of qExtra) b.sync();
    const L = qlookNow;
    lookNote.hidden = !L || !qcharEnabled();
    if (L) lookNote.textContent = `${RACES[race].name}, ${L.body}, ${L.helm} helm`;
    qUse.classList.toggle('on', qcharEnabled());
    qUse.textContent = qcharEnabled() ? 'Soldier model: new' : 'Soldier model: classic';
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

  // ---------------------------------------------------------------- A/B preview (M.3e)
  // Two figures side by side, each on its own treadmill in its own half of the canvas: the same race, the same speed, the two
  // gait looks (anim-data.js GAIT_LOOKS) driven by the real locomotion. The camera stays on the side view (no turntable), so the
  // legs can be compared. Clicking a label picks that look for the game (`starfall.gait`, also in Controls).
  preview.fixed = true;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.width, canvas.height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setScissorTest(true);
  const wrap = document.createElement('div');
  wrap.className = 'preview-wrap';
  canvas.replaceWith(wrap);
  const labels = document.createElement('div');
  labels.className = 'preview-labels';
  wrap.append(canvas, labels);
  let chosen = loadGait();
  const labelButtons = new Map();
  for (const look of GAIT_LOOKS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'preview-look';
    b.dataset.look = look;
    b.title = look === 'sprinter' ? 'Physics-true gait: both feet leave the ground for much of each stride' : 'Feet stay down longer (a little foot slide): reads as running. Click to use this look in the game.';
    b.innerHTML = '<b></b><i></i>';
    b.querySelector('b').textContent = GAIT_LABELS[look];
    b.addEventListener('click', () => { chosen = look; saveGait(look); syncLooks(); });
    labels.append(b);
    labelButtons.set(look, b);
  }
  function syncLooks() {
    for (const [look, b] of labelButtons) {
      b.classList.toggle('on', look === chosen);
      b.querySelector('b').textContent = GAIT_LABELS[look];
      b.querySelector('i').textContent = look === chosen ? 'in use' : 'use';
    }
  }
  syncLooks();

  function makeStage() {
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
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    return {
      scene, camera, character: null,
      move() {
        for (let i = 0; i < stripeCount; i++) {
          const u = (((i * PREVIEW.stripeGap - preview.ground) % stripeSpan) + stripeSpan) % stripeSpan / stripeSpan; // 0..1 along the belt
          const m = stripes[i];
          m.position.set(0, 0.008, (u - 0.5) * stripeSpan);
          m.material.opacity = 0.45 * Math.sin(Math.PI * u) ** 1.5; // fade at both ends so stripes do not pop
        }
      },
      dispose() {
        this.character?.dispose();
        belt.geometry.dispose(); belt.material.dispose(); stripeGeo.dispose();
        for (const m of stripes) m.material.dispose();
      },
    };
  }
  const stages = GAIT_LOOKS.map((look) => ({ look, ...makeStage() }));

  let disposed = false;
  function select(id) {
    if (disposed) return;
    race = id;
    for (const [rid, b] of buttons) b.classList.toggle('on', rid === id);
    renderDetails();
    syncLooks();
    for (const f of onChange) f(id);
    for (const st of stages) {
      if (st.character) { st.scene.remove(st.character.group); st.character.dispose(); }
      st.character = makeCharacter(id, PREVIEW_COLORS[previewFaction], null, { gait: st.look, faction: previewFaction, seed: 'picker', prefs: qPrefs() });
      const q = !!st.character.q || qcharEnabled();
      if (q) st.character.setWeapon(gunModel('carbine', 0));
      st.isQ = q;
      qlookNow = st.character.qlook || null;
      st.character.group.rotation.y = 0;
      st.character.relocate();
      st.scene.add(st.character.group);
    }
  }

  // Frame the whole model, whatever its size (it changes when the full model finishes loading). The camera stays on the 3/4
  // side view; the runner itself never turns.
  function frameCamera(st) {
    const h = st.character.height, d = h * PREVIEW.camDist + 1.0;
    st.camera.position.set(Math.sin(preview.azimuth) * d, h * PREVIEW.camHeight, Math.cos(preview.azimuth) * d);
    st.camera.lookAt(0, h * PREVIEW.lookHeight, 0);
  }

  let running = true, last = performance.now();
  function frame(now) {
    if (!running) return;
    const raw = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dt = stepPreview(preview, raw, RACES[race].speed);
    const W = canvas.width, H = canvas.height, half = Math.floor(W / 2);
    renderer.setClearColor(0x000000, 0);
    renderer.setScissor(0, 0, W, H);
    renderer.clear();
    stages.forEach((st, i) => {
      // The existing character animation, at the race's real jog / sprint speed (it walks on the spot).
      st.character.animate(dt, preview.speed, false);
      st.move();
      frameCamera(st);
      st.camera.aspect = half / H;
      st.camera.updateProjectionMatrix();
      const x = i * half, w = i === stages.length - 1 ? W - x : half;
      renderer.setViewport(x, 0, w, H);
      renderer.setScissor(x, 0, w, H);
      renderer.render(st.scene, st.camera);
    });
    syncButtons();
    requestAnimationFrame(frame);
  }

  select(race);
  requestAnimationFrame(frame);

  return {
    get race() { return race; },
    onChange: (f) => onChange.push(f),
    get preview() { return preview; },
    get gait() { return chosen; },
    dispose() {
      disposed = true;
      running = false;
      for (const st of stages) {
        st.dispose();
        actorLooks.detachScene(st.scene);
      }
      renderer.dispose();
    },
  };
}
