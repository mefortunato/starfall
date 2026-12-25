// Client half of the training match (shared/game/systems/training.js, DESIGN §17.22): the card with the step at hand, the light
// that shows where to go, and a glow on the button the step is about. Everything else is the ordinary game.

import './training.css';
import * as THREE from 'three';
import { TRAINING_STEPS, stepIndex } from '../../../shared/game/training-data.js';
import { SLOT_NAMES } from '../controls-data.js';
import { keyOf, setTraining } from '../onboarding-data.js';
import { TRAINING_UI as U, TRAINING_TEXT } from '../training-ui-data.js';
import { placePanel } from '../hud-layout.js';
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export default function training(game) {
  let S = null, beam = null, key = '';
  const card = h('div'), small = h('small'), title = h('b'), text = h('p'), bar = h('div', 'tr-bar'), pips = h('div', 'tr-pips'), skip = h('button', 'tr-skip'), label = h('div');
  card.id = 'training-card';
  card.setAttribute('role', 'status');
  label.id = 'training-mark'; label.hidden = true;
  skip.type = 'button';
  skip.append(h('kbd', null, U.skip.label), h('span', null, U.text.skip));
  skip.onclick = () => { ask(); skip.blur(); };
  const head = h('header'), foot = h('footer');
  head.append(small, skip); foot.append(pips, bar); bar.append(h('i'));
  card.append(head, title, text, foot);

  const ask = () => { if (S && !S.done) { game.net.send({ t: 'trainskip' }); sfx.ui(); } };
  /** The key of the action-bar slot that holds an action, or null. */
  const slot = (id) => {
    const n = SLOT_NAMES.find((s) => game.actionBar?.layout?.[s] === id);
    return n ? keyOf(game.controls.bindings, `slot.${n}`) : null;
  };

  function draw() {
    const id = TRAINING_STEPS[S.i].id, t = TRAINING_TEXT[id](game.controls.bindings, slot);
    const k = JSON.stringify([S, t]);
    if (k === key) return;
    key = k;
    small.textContent = U.text.step(S.i + 1, TRAINING_STEPS.length);
    title.textContent = t.title;
    text.textContent = S.done ? U.done[S.i % U.done.length] : t.text;
    card.classList.toggle('done', !!S.done);
    pips.replaceChildren(...(S.need > 1 ? Array.from({ length: S.need }, (_, i) => h('i', i < S.have ? 'on' : '')) : []));
    bar.firstChild.style.width = `${(S.i + (S.done ? 1 : 0)) / TRAINING_STEPS.length * 100}%`;
    document.body.dataset.training = S.done ? '' : id;     // training.css lights up the button it is about
  }

  function onStep(m) {
    const before = S;
    S = m;
    game.quickRespawn = S.i < stepIndex('chair');          // until then the match deploys us itself
    if (before && ((S.done && !before.done) || S.have > before.have)) sfx.engage();
    if (S.done && S.i === TRAINING_STEPS.length - 1) { try { setTraining(localStorage, 'done'); } catch { /* private window */ } }
    draw();
  }

  /** While the deploy sheet covers the screen the card lies on its lower edge, where the buttons it talks about are. */
  function overSheet(on) {
    if (on === card.classList.contains('over')) return;
    card.classList.toggle('over', on);
    if (on) document.getElementById('hud').append(card); else placePanel(card, 'training-card');
  }

  const onKey = (e) => {
    if (e.code !== U.skip.code || e.repeat || game.disposed || game.chatting) return;
    e.preventDefault(); ask();
  };

  function frameMark() {
    const on = S && !S.done && S.x !== undefined && game.mode === 'soldier';
    beam.visible = !!on;
    label.hidden = !on;
    if (!on) return;
    const M = U.marker, y = game.terrain.heightAt(S.x, S.z), id = TRAINING_STEPS[S.i].id;
    beam.position.set(S.x, y, S.z);
    const d = Math.hypot(S.x - game.soldier.pos.x, S.z - game.soldier.pos.z);
    // Behind the camera, or off to the side: the label waits at the edge it lies toward.
    const v = new THREE.Vector3(S.x, y + M.lift, S.z).applyMatrix4(game.camera.matrixWorldInverse), behind = v.z > -0.1;
    v.applyMatrix4(game.camera.projectionMatrix);
    let x = (behind ? (v.x < 0 ? 2 : -2) : v.x), sy = behind ? 0 : v.y;
    x = Math.max(M.edge, Math.min(innerWidth - M.edge, (x + 1) / 2 * innerWidth));
    sy = Math.max(innerHeight * 0.3, Math.min(innerHeight * 0.75, (1 - sy) / 2 * innerHeight));
    label.style.transform = `translate(${x.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
    label.textContent = `${U.mark[id]} · ${U.text.metres(Math.round(d))}`;
  }

  return {
    id: 'training',
    onWelcome(data) {
      if (!data) return;
      try { setTraining(localStorage, 'started'); } catch { /* private window */ }
      game.endText = U.text.end;
      document.body.classList.add('training');
      const M = U.marker;
      beam = new THREE.Mesh(new THREE.CylinderGeometry(M.radius, M.radius, M.height, 20, 1, true).translate(0, M.height / 2, 0),
        new THREE.MeshBasicMaterial({ color: M.color, transparent: true, opacity: M.opacity, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      game.scene.add(beam);
      placePanel(card, 'training-card');
      document.getElementById('hud').append(label);
      window.addEventListener('keydown', onKey, true);
      onStep(data);
    },
    messages: { train: onStep },
    frame() { card.hidden = game.mode === 'over'; if (S) { draw(); frameMark(); overSheet(!document.getElementById('respawn').hidden); } },           // (the bar's keys are known a moment after the spawn)
    /** For tests and tools. */
    get state() { return S && { ...S, id: TRAINING_STEPS[S.i].id }; },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
      document.body.classList.remove('training');
      delete document.body.dataset.training;
      card.remove(); label.remove();
      if (beam) { beam.removeFromParent(); beam.geometry.dispose(); beam.material.dispose(); }
    },
  };
}
