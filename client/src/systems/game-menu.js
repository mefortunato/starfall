// Client-only system: the in-match game menu (Esc). Resume, Settings and controls (the F10 screen, back to this menu when it
// closes), How to play, Report a bug or idea, and Leave match (asks once more) back to the title screen. Esc opens it only
// when the key had nothing else to do (game-menu-data.js escOpensMenu); solo pauses the in-page match while it is open.
//
// It is first in CLIENT_SYSTEMS so its capture-phase key listener runs before the other systems' ones: while the menu is
// open it takes every key, so I, E, F10 and the movement keys do not reach the game underneath. Panels that sit above it
// (How to play, the bug report form, the key-binding screen) were registered earlier and still get their own Esc first.

import './game-menu.css';
import { GAME_MENU, escOpensMenu, menuPauses } from '../game-menu-data.js';
import { HOWTO_EVENT } from '../onboarding.js';
import { FEEDBACK_EVENT } from '../feedback-data.js';
import { sfx } from '../sfx.js';

const T = GAME_MENU.text;
const TYPING = /^(INPUT|TEXTAREA|SELECT)$/;
const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

export default function gameMenu(game) {
  const back = h('div', 'gm-back');
  back.id = 'game-menu';
  back.hidden = true;
  const panel = h('div', 'gm-panel');
  const state = h('p', 'gm-state');
  const resume = h('button', 'gm-resume', T.resume);
  const settings = h('button', 'ghost', T.settings);
  const howTo = h('button', 'ghost', T.howTo);
  const report = h('button', 'ghost', T.report);
  const people = h('button', 'ghost', T.people);
  const leave = h('button', 'ghost gm-leave', T.leave);
  const note = h('p', 'gm-note');
  for (const [b, id] of [[resume, 'resume'], [settings, 'settings'], [howTo, 'howto'], [report, 'report'], [people, 'people'], [leave, 'leave']]) { b.type = 'button'; b.dataset.gm = id; }
  panel.append(h('h2', null, T.title), state, resume, people, settings, howTo, report, leave, note, h('p', 'gm-hint', T.hint));
  back.append(panel);
  document.getElementById('hud')?.append(back);

  let open = false;        // the menu is on screen
  let settingsOut = false; // the key-binding screen was opened from the menu: come back to it when it closes
  let paused = false;
  let confirmUntil = 0;
  let chattingAtKey = false;

  const setPaused = (on) => {
    if (on === paused || !menuPauses(game.net)) return;
    paused = on;
    game.net.setPaused(on);
    // The snapshots stopped while the match waited: the next ones arrive late by the whole pause. Forget the clock offset so
    // the other bodies are not drawn that far behind and creep back (client/src/interp.js ServerClock).
    if (!on && game.serverClock) game.serverClock.offset = null;
  };

  const resetLeave = () => { confirmUntil = 0; leave.textContent = T.leave; delete leave.dataset.confirm; note.textContent = ''; };

  const show = () => {
    open = true;
    back.hidden = false;
    people.hidden = !game.social?.available; // online only (systems/social.js)
    resetLeave();
    game.controls?.releaseAll(); // held keys, buttons and the locked cursor
    game.keys?.clear();
    setPaused(true);
    state.textContent = paused ? T.paused : T.live;
    state.dataset.paused = paused ? '1' : '0';
    resume.focus({ preventScroll: true });
  };

  const close = () => {
    open = false; settingsOut = false;
    back.hidden = true;
    resetLeave();
    setPaused(false);
  };

  resume.onclick = () => { sfx.ui(); close(); };
  people.onclick = () => { sfx.ui(); close(); game.social?.open(); };
  settings.onclick = () => {
    sfx.ui();
    open = false; back.hidden = true; settingsOut = true; // stays paused while the settings are open
    game.keybindScreen?.open();
  };
  howTo.onclick = () => { sfx.ui(); window.dispatchEvent(new CustomEvent(HOWTO_EVENT)); };
  report.onclick = () => { sfx.ui(); window.dispatchEvent(new CustomEvent(FEEDBACK_EVENT)); };
  leave.onclick = () => {
    sfx.ui();
    if (performance.now() < confirmUntil) { close(); game.onMenu?.(); return; }
    confirmUntil = performance.now() + GAME_MENU.leaveConfirmMs;
    leave.textContent = T.leaveSure;
    leave.dataset.confirm = '1';
    note.textContent = T.leaveConfirm;
  };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });

  const typing = (e) => TYPING.test(e.target?.tagName || '') || !!e.target?.isContentEditable;

  // Capture: runs before the other systems' listeners. While open the menu owns the keyboard.
  const onKeyCapture = (e) => {
    chattingAtKey = game.chatting; // game.js closes the chat on Esc before the bubble listener below sees the key
    if (!open || game.disposed || typing(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape' && !e.repeat) close();
    else if (e.code === 'Enter' && !e.repeat && document.activeElement?.closest?.('#game-menu')) document.activeElement.click();
  };
  // Bubble: Esc that nobody used (no panel closed, no aim cleared, no build cancelled) opens the menu.
  const onKey = (e) => {
    if (e.code !== 'Escape' || e.repeat || game.disposed || settingsOut) return;
    if (!escOpensMenu({ mode: game.mode, chatting: chattingAtKey, typing: typing(e), consumed: e.defaultPrevented, open })) return;
    e.preventDefault();
    show();
  };
  window.addEventListener('keydown', onKeyCapture, true);
  window.addEventListener('keydown', onKey);

  const api = { get open() { return open; }, get paused() { return paused; }, show, close };
  game.gameMenu = api;

  return {
    id: 'gameMenu',
    frame() {
      if (settingsOut && !game.keybindScreen?.isOpen) { settingsOut = false; show(); } // back from the settings to the menu
      if ((open || settingsOut) && game.mode === 'over') close(); // the match ended (online): the end screen takes over
    },
    dispose() {
      setPaused(false);
      window.removeEventListener('keydown', onKeyCapture, true);
      window.removeEventListener('keydown', onKey);
      back.remove();
      if (game.gameMenu === api) game.gameMenu = null;
    },
  };
}
