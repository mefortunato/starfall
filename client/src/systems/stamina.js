// Client half of stamina (shared/game/systems/stamina.js, N.7): the movement prediction's sprint gate and the HUD bar under
// the health bar. The gate runs the very same pure step the match runs (shared/game/stamina.js), so a sprint the client
// predicts is a sprint the server honours; the server's own value arrives in snap.sys.stamina and corrects drift.
//
// game.stamina = { st, mods, sprinting, step(dt, want, speed) }: Soldier.update (fps.js) calls step() every frame with the
// sprint key wish and the horizontal speed, and runs the physics in the sprint gear when it returns true.

import './stamina.css';
import { STAMINA } from '../../../shared/game/stamina-data.js';
import { NEUTRAL_MODS, newStamina, stepStamina, fraction } from '../../../shared/game/stamina.js';

const SNAP_BACK = 6; // points: the local meter jumps to the server's when they differ by more than this (latency stays under it)

export default function stamina(game) {
  let mods = NEUTRAL_MODS;
  const api = {
    st: newStamina(mods),
    sprinting: false,
    get mods() { return mods; },
    /** Advances the local meter; returns whether the body sprints this frame. speed = horizontal speed of last frame. */
    step(dt, want, speed) {
      if (game.carryFull) want = false; // a full ore pack cannot sprint (gathering.js, N.6a)
      if (game.lodeHeavy) want = false; // nor can the carrier of a lodestone (lodestone.js, §17.26)
      const was = api.sprinting;
      api.sprinting = stepStamina(api.st, want, speed > STAMINA.movingSpeed, dt, mods);
      // A toggled sprint ends when the meter runs out (so it does not restart by itself at the start threshold).
      if (was && !api.sprinting && api.st.v <= 0 && game.controls?.sprintMode === 'toggle') game.controls.sprint = false;
      return api.sprinting;
    },
    reset() { api.st = newStamina(mods); api.sprinting = false; },
  };
  game.stamina = api;

  // The bar: wrap the health bar so the strip sits right under it.
  const hp = document.getElementById('hp');
  const wrap = document.createElement('div');
  wrap.className = 'hp-col';
  const bar = document.createElement('div');
  bar.id = 'stamina-bar';
  const fill = document.createElement('i');
  fill.id = 'stamina-fill';
  bar.append(fill);
  if (hp?.parentNode) { hp.replaceWith(wrap); wrap.append(hp, bar); } else (document.getElementById('hud') || document.body).append(bar);
  let wasAlive = false, shown = '';

  function render() {
    const f = fraction(api.st, mods);
    const exhausted = !api.sprinting && f < STAMINA.exhaustedBelow;
    const key = `${Math.round(f * 100)}|${api.sprinting}|${exhausted}`;
    if (key === shown) return;
    shown = key;
    fill.style.width = `${Math.round(f * 100)}%`;
    bar.classList.toggle('sprinting', api.sprinting);
    bar.classList.toggle('exhausted', exhausted);
    bar.classList.toggle('low', !exhausted && f < 0.35);
    bar.classList.toggle('full', f >= 0.995);
    bar.title = exhausted ? 'Out of stamina: jogging until it recovers' : 'Stamina: hold Shift to sprint';
  }

  return {
    id: 'stamina',
    onWelcome(d) {
      if (d?.mods) { mods = { ...NEUTRAL_MODS, ...d.mods }; api.reset(); }
      render();
    },
    onSnap(v) {
      if (typeof v === 'number' && Math.abs(api.st.v - v) > SNAP_BACK) api.st.v = v;
    },
    frame() {
      const alive = !!game.soldier?.alive;
      if (alive && !wasAlive) api.reset(); // a fresh soldier starts with a full meter
      wasAlive = alive;
      if (!alive) api.sprinting = false;
      render();
    },
    dispose() { if (wrap.isConnected && hp) wrap.replaceWith(hp); bar.remove(); delete game.stamina; },
  };
}
