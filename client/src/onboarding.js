// First-run tips and the How to play panel (R0.4). A small card on the left of the screen walks through a few steps once per
// seat; it never captures keys and only its own buttons take clicks, so play is not blocked. The text and the once-only
// storage are in onboarding-data.js (tested); this file is the DOM.

import { loadBindings } from './keybinds.js';
import {
  tipsFor, howToPlay, guide, shouldShowTips, markTipsSeen, resetTips, tipCursor,
} from './onboarding-data.js';
import './onboarding.css';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const TIP_MS = 15000;
const isTouch = () => !!globalThis.matchMedia?.('(pointer: coarse)').matches;
const storage = () => { try { return globalThis.localStorage; } catch { return null; } };

/** Events the key-binding screen sends (it cannot import this file without a cycle). */
export const HOWTO_EVENT = 'starfall:howto', TIPS_AGAIN_EVENT = 'starfall:tips-again';

/**
 * The How to play panel, for the menu and (through HOWTO_EVENT) the key-binding screen. `player()` gives the callsign whose
 * key bindings the text shows. Returns { open, close, el }.
 */
export function mountHowTo(player = () => '') {
  const back = h('div', 'ob-backdrop');
  back.hidden = true;
  const panel = h('div', 'ob-howto');
  back.append(panel);
  document.body.append(back);
  const render = () => {
    panel.replaceChildren();
    const head = h('header');
    head.append(h('h2', null, 'How to play'));
    const close = h('button', 'ob-btn', 'Close');
    close.onclick = () => api.close();
    head.append(close);
    panel.append(head);
    const body = h('div', 'ob-body');
    for (const s of howToPlay(loadBindings(player()), isTouch())) {
      const sec = h('section');
      sec.append(h('h3', null, s.title));
      for (const p of s.paras || []) sec.append(h('p', null, p));
      if (s.tips) {
        const ol = h('ol');
        for (const t of s.tips) {
          const li = h('li');
          li.append(h('b', null, `${t.title}. `), document.createTextNode(t.text));
          ol.append(li);
        }
        sec.append(ol);
      }
      body.append(sec);
    }
    panel.append(body);
    const foot = h('footer');
    const again = h('button', 'ob-btn ghost', 'Show tips again');
    again.onclick = () => {
      resetTips(storage());
      window.dispatchEvent(new CustomEvent(TIPS_AGAIN_EVENT));
      again.textContent = 'Tips will show in your match';
      again.disabled = true;
    };
    foot.append(again);
    panel.append(foot);
  };
  const onKey = (e) => { if (!back.hidden && e.code === 'Escape') { api.close(); e.preventDefault(); e.stopImmediatePropagation(); } };
  window.addEventListener('keydown', onKey, true);
  back.addEventListener('mousedown', (e) => { if (e.target === back) api.close(); });
  const onEvent = () => api.open();
  window.addEventListener(HOWTO_EVENT, onEvent);
  const api = {
    el: back,
    open() { render(); back.hidden = false; },
    close() { back.hidden = true; },
    dispose() { window.removeEventListener('keydown', onKey, true); window.removeEventListener(HOWTO_EVENT, onEvent); back.remove(); },
  };
  return api;
}

/** The How to play page of the menu. `onTraining` starts the training match. */
export function renderGuide(host, player, onTraining) {
  const G = guide(loadBindings(player));
  const part = (cls, title, ...nodes) => { const s = h('section', `gd-${cls}`); s.append(h('h3', null, title), ...nodes); return s; };
  const list = (tag, items) => { const l = h(tag); for (const [a, b] of items) { const li = h('li'); li.append(h('b', null, a), h('span', null, b)); l.append(li); } return l; };
  const intro = h('div', 'gd-intro'), go = h('button', 'gd-go', 'Start training');
  go.type = 'button'; go.onclick = onTraining;
  const words = h('div');
  words.append(h('h2', null, 'How to play'), h('p', null, G.goal));
  intro.append(words, go);
  const seats = h('div', 'gd-two');
  for (const s of G.seats) { const d = h('div'); d.append(h('b', null, s.title), h('p', null, s.text)); seats.append(d); }
  const profs = h('ul');
  for (const p of G.professions) { const li = h('li'), b = h('b', null, p.name); b.append(h('small', null, p.role)); li.append(b, h('span', null, p.text)); profs.append(li); }
  const keys = h('div', 'gd-two');
  for (const t of G.keys) {
    const d = h('div'), dl = h('dl');
    for (const [key, what] of t.rows) { const dt = h('dt'); dt.append(h('kbd', null, key)); dl.append(dt, h('dd', null, what)); }
    d.append(h('b', null, t.title), dl);
    keys.append(d);
  }
  const change = h('button', 'link', 'Change your keys in Settings');
  change.type = 'button'; change.dataset.go = 'settings';
  host.replaceChildren(intro, part('battle', 'How a battle goes', list('ol', G.battle)), part('seats', 'Two seats', seats),
    part('duel', 'Fighting with a blade', list('ul', G.duel)), part('keys', 'Keys', keys, change), part('profs', 'Seven professions', profs));
}

/**
 * The first-run card for a running game: waits until the player is in a seat (soldier or commander), then shows that
 * seat's tips if they were not seen. Returns { dispose, card }.
 */
export function mountTips(game) {
  const store = storage();
  let card = null, shownSeat = null, timer2 = 0;

  const close = (seat) => { markTipsSeen(store, seat); card?.remove(); card = null; };
  const show = (seat) => {
    const tips = tipsFor(seat, game.controls?.bindings || loadBindings(''), isTouch());
    const cur = tipCursor(tips.length);
    card = h('div', 'ob-card');
    card.dataset.seat = seat;
    const draw = () => {
      card.replaceChildren();
      const t = tips[cur.index];
      card.append(h('small', null, `${seat === 'commander' ? 'Commander' : 'Soldier'} tips ${cur.index + 1} of ${tips.length}`), h('b', null, t.title), h('p', null, t.text));
      const row = h('div', 'ob-row');
      const skip = h('button', 'ob-btn ghost', 'Skip tips');
      skip.onclick = () => close(seat);
      row.append(skip);
      if (cur.index > 0) { const b = h('button', 'ob-btn ghost', 'Back'); b.onclick = () => { cur.back(); draw(); }; row.append(b); }
      const next = h('button', 'ob-btn', cur.last ? 'Got it' : 'Next');
      next.onclick = () => { cur.next(); if (cur.done) close(seat); else draw(); };
      row.append(next);
      card.append(row);
      // A tip moves on by itself: a player with the mouse locked on the battle cannot click it (a test driver clicks).
      clearTimeout(timer2);
      if (!navigator.webdriver) timer2 = setTimeout(() => { if (card?.matches(':hover')) draw(); else next.click(); }, TIP_MS);
    };
    draw();
    document.body.append(card);
  };

  const check = () => {
    const seat = game.mode;
    if (card && card.dataset.seat !== seat && (seat === 'soldier' || seat === 'commander')) { card.remove(); card = null; shownSeat = null; }
    if (!card && seat !== shownSeat && shouldShowTips(store, seat)) { shownSeat = seat; show(seat); }
  };
  const timer = setInterval(check, 400);
  const onAgain = () => { resetTips(store); card?.remove(); card = null; shownSeat = null; check(); };
  window.addEventListener(TIPS_AGAIN_EVENT, onAgain);

  return {
    get card() { return card; },
    dispose() { clearInterval(timer); clearTimeout(timer2); window.removeEventListener(TIPS_AGAIN_EVENT, onAgain); card?.remove(); card = null; },
  };
}
