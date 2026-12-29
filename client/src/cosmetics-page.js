// Gear > Cosmetics on the menu: every cosmetic with what earns it and how far along the account is, and a soldier to try any
// of them on (locked ones too) on every race, side and armour family. Only earned ones can be worn into a match.

import './cosmetics.css';
import * as THREE from 'three';
import { WebGPURenderer, PMREMGenerator } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { COSMETICS, COSMETIC_SLOTS, SLOT_NAMES, SLOT_HINTS, COSMETIC_TEXT as T } from '../../shared/game/cosmetics-data.js';
import { cosmeticById, cosmeticProgress, needText } from '../../shared/game/cosmetics.js';
import { ARMOR_FAMILIES } from '../../shared/game/items-data.js';
import { RACES, RACE_IDS } from '../../shared/races.js';
import { FINISH_LOOK } from './cosmetics-look-data.js';
import { drawEmblem } from './cosmetic-paint.js';
import { fullSetWorn, RACE_DEFAULT_FAMILY } from './gear-data.js';
import { makeCharacter } from './q-character.js';
import { actorLooks } from './actor-look.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const PREVIEW_W = 360, PREVIEW_H = 460;
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export function mountCosmetics(host, account, wardrobe, { race: chosenRace, onSignIn }) {
  host.className = 'cos';
  const pick = { race: null, faction: 'aurex', family: null, turn: 0.5 };
  let trying = {}, note = '', stage = null, open = false;

  const side = el('div', 'cos-side'), list = el('div', 'cos-list'), canvas = el('canvas', 'cos-preview'), controls = el('div', 'cos-controls'), say = el('p', 'cos-note');
  canvas.width = PREVIEW_W; canvas.height = PREVIEW_H;
  side.append(canvas, controls, say);
  host.append(side, list);

  const select = (label, options, value, onChange) => {
    const s = el('select'); s.setAttribute('aria-label', label);
    for (const [v, text] of options) { const o = el('option', null, text); o.value = v; s.append(o); }
    s.value = value; s.onchange = () => onChange(s.value);
    return s;
  };

  /** What the preview wears: the account's choice, with whatever is being tried on over it. */
  const shown = () => ({ ...(wardrobe.data?.equipped ?? {}), ...trying });

  function renderControls() {
    controls.replaceChildren(
      select('Race', RACE_IDS.map((id) => [id, RACES[id].name]), pick.race, (v) => { pick.race = v; pick.family = RACE_DEFAULT_FAMILY[v]; build(); renderControls(); }),
      select('Side', [['aurex', 'Aurex'], ['unbound', 'The Unbound']], pick.faction, (v) => { pick.faction = v; build(); }),
      select('Armour', Object.keys(ARMOR_FAMILIES).map((f) => [f, cap(f)]), pick.family, (v) => { pick.family = v; stage?.character?.setGear(fullSetWorn(v, 2)); }),
    );
  }

  function card(c) {
    const data = wardrobe.data, p = cosmeticProgress(c, data?.totals), got = !!data && p.value >= p.goal, on = data?.equipped?.[c.slot] === c.id;
    const b = el('button', `cos-card${got ? '' : ' locked'}${on ? ' on' : ''}${trying[c.slot] === c.id ? ' trying' : ''}`);
    b.type = 'button'; b.dataset.id = c.id; b.setAttribute('aria-pressed', String(on));
    if (c.slot === 'emblem') { const badge = el('canvas'); badge.width = badge.height = 64; drawEmblem(badge, c.id); b.append(badge); }
    if (c.slot === 'finish') { const chip = el('i', 'cos-chip'); chip.style.background = FINISH_LOOK[c.id].metal; b.append(chip); }
    const text = el('span');
    text.append(el('b', null, c.name), el('small', null, needText(c)));
    if (!got) text.append(el('em', null, data ? `${T.locked} · ${p.value}/${p.goal}` : T.locked));
    b.append(text);
    b.onclick = () => choose(c.slot, c.id, got);
    return b;
  }

  async function choose(slot, id, got) {
    if (got || (id === null && wardrobe.data)) {
      delete trying[slot];
      note = await wardrobe.wear(slot, id);
    } else {
      // Not earned (or a guest): try it on only.
      if (id === null || trying[slot] === id) delete trying[slot]; else trying[slot] = id;
      note = trying[slot] ? `${T.preview}: ${cosmeticById(id).name}` : '';
    }
    render();
  }

  function render() {
    if (!open) return;
    say.textContent = note;
    const head = [el('p', 'cos-intro', T.intro)];
    if (!account.state().username) {
      const row = el('p', 'cos-intro', T.signIn), go = el('button', 'ghost small', 'Sign in');
      go.type = 'button'; go.onclick = onSignIn; row.append(' ', go); head.push(row);
    }
    list.replaceChildren(...head, ...COSMETIC_SLOTS.map((slot) => {
      const sec = el('section'), title = el('h4', null, SLOT_NAMES[slot]), grid = el('div', 'cos-grid');
      const none = el('button', `cos-card none${shown()[slot] ? '' : ' on'}`, T.none);
      none.type = 'button'; none.onclick = () => choose(slot, null, false);
      grid.append(none, ...COSMETICS.filter((c) => c.slot === slot).map(card));
      sec.append(title, el('p', 'cos-hint', SLOT_HINTS[slot]), grid);
      return sec;
    }));
    const worn = shown(), now = stage?.character;
    if (now && JSON.stringify(now.cosmetics ?? {}) !== JSON.stringify(worn)) now.setCosmetics?.(worn);
  }

  /** (Re)make the previewed soldier. */
  function build() {
    if (!stage) return;
    if (stage.character) { stage.scene.remove(stage.character.group); stage.character.dispose(); }
    const color = pick.faction === 'aurex' ? '#ffcf5a' : '#ff6a2a';
    stage.character = makeCharacter(pick.race, color, null, { faction: pick.faction, seed: 'picker', prefs: { helm: 'closed' }, worn: fullSetWorn(pick.family, 2), cosmetics: shown() });
    stage.character.relocate();
    stage.scene.add(stage.character.group);
  }

  function start() {
    const renderer = new WebGPURenderer({ canvas, antialias: true, alpha: true, forceWebGL: new URLSearchParams(location.search).has('webgl') });
    renderer.setClearColor(0x000000, 0); renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); renderer.setSize(PREVIEW_W, PREVIEW_H, false);   // never from canvas.width: it already carries the pixel ratio from the last visit
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, PREVIEW_W / PREVIEW_H, 0.1, 50);
    const key = new THREE.DirectionalLight('#ffe2bd', 3.4); key.position.set(-2, 4, 5);
    const rim = new THREE.DirectionalLight('#9fcaff', 2.4); rim.position.set(3, 3, -4);
    scene.add(new THREE.HemisphereLight('#bcd6f2', '#3a3630', 1.0), key, rim);
    const s = stage = { renderer, scene, character: null, dead: false, ready: false };
    let last = performance.now(), drag = null;
    canvas.onpointerdown = (e) => { drag = e.clientX; canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = (e) => { if (drag !== null) { pick.turn += (e.clientX - drag) * 0.012; drag = e.clientX; } };
    canvas.onpointerup = canvas.onpointercancel = () => { drag = null; };
    const frame = (now) => {
      if (s.dead) return;
      const dt = Math.min((now - last) / 1000, 0.1); last = now;
      const c = s.character;
      if (c) {
        c.animate(dt, 0, false);
        c.group.rotation.y = pick.turn;
        const h = c.height;
        camera.position.set(0, h * 0.68, h * 1.75 + 0.6); camera.lookAt(0, h * 0.56, 0);
        renderer.render(scene, camera);
      }
      requestAnimationFrame(frame);
    };
    renderer.init().then(() => {
      if (s.dead) { renderer.dispose(); return; }
      s.ready = true;
      const pm = new PMREMGenerator(renderer), room = new RoomEnvironment();
      scene.environment = pm.fromScene(room, 0.03).texture; scene.environmentIntensity = 0.45;
      room.dispose(); pm.dispose();
      build(); requestAnimationFrame(frame);
    }).catch((e) => console.warn('cosmetics preview unavailable', e.message));
  }

  wardrobe.onChange(render);
  account.onChange(() => { trying = {}; note = ''; wardrobe.refresh(); });
  return {
    open() {
      open = true; host.hidden = false; note = '';
      pick.race = chosenRace(); pick.family = RACE_DEFAULT_FAMILY[pick.race];
      renderControls(); render(); start(); wardrobe.refresh();
    },
    close() {
      open = false; host.hidden = true; trying = {};
      if (!stage) return;
      stage.dead = true;
      stage.character?.dispose();
      actorLooks.detachScene(stage.scene);
      if (stage.ready) stage.renderer.dispose();
      stage = null;
    },
  };
}
