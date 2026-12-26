// The controls of a replay (DESIGN §17.24), on the spectator's card: play and pause, ten seconds back and on, the time line, the speed.
import './replay-bar.css';
import { PLAYBACK } from '../../shared/game/replay-data.js';
import { sfx } from './sfx.js';

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const speedLabel = (v) => (v === 0.25 ? '¼×' : v === 0.5 ? '½×' : `${v}×`);

/** `play`: the playback (shared/game/replay.js createPlayback). Returns { el, key(code) → handled, render() }. */
export function createReplayBar(play) {
  const el = document.createElement('div');
  el.className = 'rpb';
  const button = (label, title, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.title = title; b.setAttribute('aria-label', title); b.onclick = () => { b.blur(); fn(); }; return b; };
  const toggle = () => { play.playing = !play.playing; sfx.ui(); render(); };
  const jump = (d) => { play.seek(play.pos + d * PLAYBACK.jump); render(); };
  const notch = (d) => { play.notch(d); sfx.ui(); render(); };
  const main = button('', 'Pause (P)', toggle), now = document.createElement('span'), all = document.createElement('span'), speed = document.createElement('span');
  const line = document.createElement('input');
  line.type = 'range'; line.min = 0; line.max = Math.floor(play.length); line.step = 1; line.setAttribute('aria-label', 'Time');
  let dragging = false;
  line.oninput = () => { dragging = true; now.textContent = clock(+line.value); };
  line.onchange = () => { dragging = false; line.blur(); play.seek(+line.value); render(); };
  speed.className = 'rpb-speed';
  all.textContent = clock(play.length);
  el.append(main, button('−10', '10 seconds back (J)', () => jump(-1)), button('+10', '10 seconds on (L)', () => jump(1)), now, line, all, button('−', 'Slower ([)', () => notch(-1)), speed, button('+', 'Faster (])', () => notch(1)));

  function render() {
    const label = play.playing ? 'Pause' : 'Play';
    if (main.textContent !== label) { main.textContent = label; main.title = `${label} (P)`; main.setAttribute('aria-label', main.title); }
    speed.textContent = speedLabel(play.speed);
    if (!dragging) { now.textContent = clock(play.pos); line.value = Math.floor(play.pos); }
    line.style.setProperty('--at', `${(+line.value / Math.max(1, +line.max)) * 100}%`);
  }
  render();
  const KEYS = { KeyP: toggle, KeyJ: () => jump(-1), KeyL: () => jump(1), BracketLeft: () => notch(-1), BracketRight: () => notch(1) };
  return { el, render, key(code) { const f = Object.hasOwn(KEYS, code) ? KEYS[code] : null; f?.(); return !!f; } };
}
