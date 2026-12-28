// Race selection on the login screen: four race cards, stat bars and a turntable preview of
// the chosen model, rendered with its own small renderer until the player makes planetfall.

import * as THREE from 'three';
import { WebGPURenderer, PMREMGenerator } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RACES, RACE_IDS, getRace } from '../../shared/races.js';
import { PREVIEW, newPreview, stepPreview } from './racepicker-data.js';
import { loadGait } from './gait-look.js';
import { makeCharacter, qcharEnabled, qPrefs, setQPref } from './q-character.js';
import { Q_BODY_CHOICES, Q_HELM_CHOICES } from './q-race-data.js';
import { gunModel } from './viewmodel.js';
import { onArsenal } from './arsenal.js';
import { actorLooks } from './actor-look.js';

const PREVIEW_COLORS = { aurex: '#ffcf5a', unbound: '#ff6a2a' }; // Aurex gold trim, so the preview matches the grassland look; the Unbound ember
const FACTION_LABEL = { aurex: 'Aurex', unbound: 'The Unbound' };

export function createRacePicker(container, canvas, initial) {
  let race = getRace(initial).id;
  const onChange = [];
  let prof = null;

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

  // The preview loops idle, jog and sprint at the race's real speeds.
  const preview = newPreview();

  // Q.4: preview the faction's armour on each race, and pick the body and helm of your own soldier (the seeded pick otherwise: bots and other
  // players always look as their id says; these choices change how you see your own soldier and the previews).
  const qBar = document.createElement('div');
  qBar.className = 'preview-modes'; qBar.style.flexWrap = 'wrap';
  cards.after(qBar);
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

  // ---------------------------------------------------------------- preview
  // The chosen race on a treadmill, in the running look set under Controls (`starfall.gait`), driven by the real locomotion.
  // The camera stays on the 3/4 side view.
  preview.fixed = true;
  const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL: new URLSearchParams(location.search).has('webgl') });   // the soldiers' materials are node materials, as in the game
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(canvas.width, canvas.height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  function makeStage() {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#bcd6f2', '#3a3630', 1.0));
    const key = new THREE.DirectionalLight('#ffd9ac', 3.8);
    key.position.set(2, 4, 5);
    const rim = new THREE.DirectionalLight('#ffcf8a', 3.4);
    rim.position.set(-3, 2, -4);
    scene.add(key, rim);
    // A treadmill belt: the runner stays put and the stripes scroll under it, so the run reads as motion.
    const belt = new THREE.Mesh(
      new THREE.BoxGeometry(PREVIEW.beltWidth, 0.12, PREVIEW.beltLength),
      new THREE.MeshStandardMaterial({ color: '#232c35', roughness: 0.5, metalness: 0.6 }),
    );
    belt.position.y = -0.06;
    scene.add(belt);
    const stripeCount = Math.round(PREVIEW.beltLength / PREVIEW.stripeGap), stripeSpan = stripeCount * PREVIEW.stripeGap;
    const stripeGeo = new THREE.BoxGeometry(PREVIEW.beltWidth * 0.92, 0.012, 0.06);
    const stripes = [];
    for (let i = 0; i < stripeCount; i++) {
      const m = new THREE.Mesh(stripeGeo, new THREE.MeshBasicMaterial({ color: '#ffd68c', transparent: true, opacity: 0.4, depthWrite: false }));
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
  const stages = [{ look: loadGait(), ...makeStage() }];

  /** The gun of the previewed faction in the runner's hands. */
  function arm(st) {
    if (st.isQ) st.character?.setWeapon(gunModel('carbine', previewFaction === 'unbound' ? 1 : 0));
  }

  let disposed = false;
  const offArsenal = onArsenal(() => { if (!disposed) stages.forEach(arm); });   // the weapon models finish loading after the first runner is drawn
  function select(id) {
    if (disposed) return;
    race = id;
    for (const [rid, b] of buttons) b.classList.toggle('on', rid === id);
    renderDetails();
    for (const f of onChange) f(id);
    for (const st of stages) {
      if (st.character) { st.scene.remove(st.character.group); st.character.dispose(); }
      st.character = makeCharacter(id, PREVIEW_COLORS[previewFaction], null, { gait: st.look, faction: previewFaction, seed: 'picker', prefs: qPrefs(), prof });
      const q = !!st.character.q || qcharEnabled();
      st.isQ = q;
      arm(st);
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

  let running = true, ready = false, last = performance.now();
  function frame(now) {
    if (!running) return;
    const raw = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dt = stepPreview(preview, raw, RACES[race].speed);
    const W = canvas.width, H = canvas.height;
    for (const st of stages) {
      // The existing character animation, at the race's real jog / sprint speed (it walks on the spot).
      st.character.animate(dt, preview.speed, false);
      st.move();
      frameCamera(st);
      st.camera.aspect = W / H;
      st.camera.updateProjectionMatrix();
      renderer.render(st.scene, st.camera);
    }
    syncButtons();
    requestAnimationFrame(frame);
  }

  select(race);
  renderer.init().then(() => {
    if (disposed) { renderer.dispose(); return; }
    ready = true;
    const pm = new PMREMGenerator(renderer), room = new RoomEnvironment(), env = pm.fromScene(room, 0.03).texture;   // something for metal and visors to reflect
    for (const st of stages) { st.scene.environment = env; st.scene.environmentIntensity = 0.5; }
    room.dispose(); pm.dispose();
    requestAnimationFrame(frame);
  }).catch((e) => console.warn('race preview unavailable', e.message));

  return {
    get race() { return race; },
    onChange: (f) => onChange.push(f),
    /** The profession whose item the preview wears on its back (null: none). */
    setProfession(id) { prof = id; for (const st of stages) st.character?.setProfession?.(id); },
    get preview() { return preview; },
    dispose() {
      disposed = true; offArsenal();
      running = false;
      for (const st of stages) {
        st.dispose();
        actorLooks.detachScene(st.scene);
      }
      if (ready) renderer.dispose();
    },
  };
}
