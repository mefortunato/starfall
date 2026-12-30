// Key bindings of the soldier (DESIGN §16.1): the command list, defaults, saving per player, and the
// action-bar slot layout (saved per player and profession, H.1). The first half is plain data and functions
// (importable in node for tests); the key-binding screen at the bottom builds DOM only when opened.
//
// A binding is a "combo" string: a KeyboardEvent.code, optionally prefixed with Ctrl+, Shift+ and/or Alt+
// (in that order). Each command has two slots (primary, secondary). Commands marked `held` (movement) are
// read as "is this key down"; the others fire once when their combo is pressed.

import { SLOT_NAMES } from './controls-data.js';
import { MENU_KEY } from './command-ui-data.js';
import { FOCUS_UI } from './focus-ui-data.js';
import { HPBARS } from './hpbars-data.js';
import { PRIMARIES } from '../../shared/game/data.js';
import { UNIT_WEAPONS, cleanTier } from '../../shared/game/units-data.js';
import { sfx, getMix, setMix } from './sfx.js';
import { GAIT_LOOKS, GAIT_LABELS } from './anim-data.js';
import { loadGait, saveGait } from './gait-look.js';
import { PAD, HELP } from './gamepad-data.js';
import { loadPadPrefs, savePadPrefs } from './gamepad-logic.js';
import { loadViewMotion, saveViewMotion } from './view-feel.js';
import { VIEW_MOTION_LABELS } from './view-feel-data.js';
import { ATTACK_BAR_OPTION } from './attack-bar-data.js';
import { hudWindows } from './hud-windows.js';
import { TEXT as HUDW_TEXT } from './hud-windows-data.js';

const pair = (a, b = null) => [a, b];

/** Every bindable command: id, label, group, held (a movement key), default combos. */
export const COMMANDS = [
  { id: 'forward', label: 'Move forward', group: 'Movement', held: true, def: pair('KeyW', 'ArrowUp') },
  { id: 'back', label: 'Move back', group: 'Movement', held: true, def: pair('KeyS', 'ArrowDown') },
  { id: 'strafeLeft', label: 'Step left', group: 'Movement', held: true, def: pair('KeyA', 'ArrowLeft') },
  { id: 'strafeRight', label: 'Step right', group: 'Movement', held: true, def: pair('KeyD', 'ArrowRight') },
  { id: 'jump', label: 'Jump', group: 'Movement', held: true, def: pair('Space') },
  { id: 'sprint', label: 'Sprint (hold, or toggle: see options)', group: 'Movement', def: pair('ShiftLeft', 'ShiftRight'), modifierOk: true },
  { id: 'autorun', label: 'Autorun', group: 'Movement', def: pair('KeyY') },
  { id: 'resetCamera', label: 'Reset camera', group: 'Movement', def: pair('KeyH') },
  { id: 'targetNext', label: 'Mark an enemy (again: the next one)', group: 'Targeting', def: pair('Tab') },
  { id: 'targetPrev', label: 'Mark the previous enemy', group: 'Targeting', def: pair('Shift+Tab') },
  { id: 'friendNext', label: 'Mark a friend (again: the next one)', group: 'Targeting', def: pair('Ctrl+Tab', 'BracketRight') },
  { id: 'friendPrev', label: 'Mark the previous friend', group: 'Targeting', def: pair('Ctrl+Shift+Tab', 'BracketLeft') },
  { id: 'healNext', label: 'Mark the teammate with the lowest hp (again: the next)', group: 'Targeting', def: pair('Alt+KeyH') },
  { id: 'targetSelf', label: 'Mark yourself', group: 'Targeting', def: pair('F1') },
  { id: 'squad1', label: 'Mark teammate 1', group: 'Targeting', def: pair('F2') },
  { id: 'squad2', label: 'Mark teammate 2', group: 'Targeting', def: pair('F3') },
  { id: 'squad3', label: 'Mark teammate 3', group: 'Targeting', def: pair('F4') },
  { id: 'squad4', label: 'Mark teammate 4', group: 'Targeting', def: pair('F5') },
  { id: 'squad5', label: 'Mark teammate 5', group: 'Targeting', def: pair('F6') },
  { id: 'clearTarget', label: 'Clear target', group: 'Targeting', def: pair('Escape', 'Backspace') },
  { id: 'guard', label: 'Guard (hold) with your unit\'s weapon; also the right mouse button', group: 'Combat', def: pair('KeyJ') },
  { id: 'interact', label: 'Interact (pick up, open, use)', group: 'Combat', def: pair('KeyE') },
  // R.1: redeploy to another spawn point from next to the stronghold or a Field Relay (plain E also does it at a relay).
  // P4.2: the Vault sheet within reach of the own Vault. Plain interact (E) also opens it, unless a crate, the services screen or a seam owns E there.
  { id: 'vault', label: 'Use the Vault (when near it; also E where nothing else uses E)', group: 'Combat', def: pair('Alt+KeyV') },
  { id: 'redeploy', label: 'Redeploy to another spawn point (at the stronghold or a Field Relay)', group: 'Combat', def: pair('Alt+KeyE') },
  { id: 'depot', label: 'Set up an Ore Depot (near a seam with no drop-off)', group: 'Combat', def: pair('Alt+KeyB') },
  { id: 'cycleLoot', label: 'Next item in a crate', group: 'Combat', def: pair('KeyX') },
  { id: 'gear', label: 'Gear window', group: 'Windows', def: pair('KeyI') },
  { id: 'actionBook', label: 'Action book', group: 'Windows', def: pair('KeyN') },
  { id: 'perksPanel', label: 'Personal perks', group: 'Windows', def: pair('KeyK') },
  { id: 'combatLog', label: 'Combat log', group: 'Windows', def: pair('KeyL') },
  // L.1: the Team Locker sheet, where its button is (stronghold services screen, or the commander's module panel). every bare letter is taken (J was retired, see tests/actionbar-layout.test.js), so it is Alt+L, like Alt+Q.
  { id: 'locker', label: 'Team locker (at the services screen, or as commander)', group: 'Windows', def: pair('Alt+KeyL') },
  { id: 'keybinds', label: 'Key bindings', group: 'Windows', def: pair('F10') },
  // U.1: the minimap options also have small buttons on the map. Free letter / punctuation keys, never numpad or function keys.
  // N.10c: hold to open the team command menu (every letter is taken); with it held a minimap click pings a command there.
  { id: 'commandMenu', label: 'Team command (tap: rally here / attack target; hold: menu, digits pick; + minimap click pings)', group: 'Combat', def: pair(MENU_KEY) },
  // N.10d: mark my target (else the enemy I am fighting) as the team's focus; again on your own mark clears it.
  { id: 'markFocus', label: 'Mark the target for team focus', group: 'Combat', def: pair(FOCUS_UI.key) },
  { id: 'markSquad', label: 'Mark the target for your squad only', group: 'Combat', def: pair(FOCUS_UI.squadKey) },
  { id: 'minimapTurn', label: 'Minimap: fixed or turns with you', group: 'Minimap', def: pair('KeyM') },
  { id: 'minimapZoom', label: 'Minimap: next zoom level', group: 'Minimap', def: pair('KeyO') },
  ...SLOT_NAMES.map((n) => ({
    id: `slot.${n}`, label: `Action slot ${n}`, group: 'Action bar', def: pair(/^\d$/.test(n) ? `Digit${n}` : `Key${n}`),
  })),
];

export const COMMAND = Object.fromEntries(COMMANDS.map((c) => [c.id, c]));
export const GROUPS = [...new Set(COMMANDS.map((c) => c.group))];

export const defaultBindings = () => Object.fromEntries(COMMANDS.map((c) => [c.id, [...c.def]]));

const MODS = ['ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight'];
export const isModifierCode = (code) => MODS.includes(code);

/** The combo a key event stands for ("Shift+Tab", "KeyQ", "ShiftLeft"). */
export function comboOf(e) {
  if (isModifierCode(e.code)) return e.code;
  return `${e.ctrlKey ? 'Ctrl+' : ''}${e.shiftKey ? 'Shift+' : ''}${e.altKey ? 'Alt+' : ''}${e.code}`;
}

/** The bare key of a combo (no modifiers): what a held command watches. */
export const codeOf = (combo) => combo.split('+').pop();

const hasMods = (combo) => /^(Ctrl|Shift|Alt)\+/.test(combo);

const LABELS = {
  Space: 'Space', Escape: 'Esc', Backspace: 'Bksp', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
  Backslash: '\\', Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift',
  ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl', AltLeft: 'L-Alt', AltRight: 'R-Alt', ArrowUp: 'Up', ArrowDown: 'Down',
  ArrowLeft: 'Left', ArrowRight: 'Right', NumLock: 'NumLock', Home: 'Home', Tab: 'Tab', Enter: 'Enter', Delete: 'Del',
};

/** A short label for a combo: "Shift+Tab", "W", "5", "`". */
export function comboLabel(combo) {
  if (!combo) return '';
  const parts = combo.split('+');
  const code = parts.pop();
  const key = LABELS[code] || code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Numpad/, 'Num ');
  return [...parts, key].join('+');
}

/** Does the key event match one of the command's bindings? */
export function matches(bindings, cmd, e) {
  const c = comboOf(e);
  return !!bindings[cmd]?.includes(c);
}

/** Is a held command down, given the set of key codes currently held? */
export function isDown(bindings, cmd, keys) {
  for (const combo of bindings[cmd] || []) if (combo && keys.has(codeOf(combo))) return true;
  return false;
}

/** The command a key event triggers, or null (checks every command; first match in list order). */
export function commandFor(bindings, e) {
  const c = comboOf(e);
  for (const cmd of COMMANDS) if (bindings[cmd.id]?.includes(c)) return cmd.id;
  return null;
}

/**
 * Bind a combo to a command's slot (0 primary, 1 secondary), taking it from any other command that had it.
 * Returns { ok, stolen: [{ cmd, idx }], error? }; the bindings object is changed in place.
 */
export function setBinding(bindings, cmd, idx, combo) {
  const def = COMMAND[cmd];
  if (!def) return { ok: false, stolen: [], error: 'unknown command' };
  if (combo === null) { bindings[cmd][idx] = null; return { ok: true, stolen: [] }; }
  if (combo === 'Escape' && cmd !== 'clearTarget') return { ok: false, stolen: [], error: 'Esc is reserved' };
  if (def.held && hasMods(combo)) return { ok: false, stolen: [], error: 'Movement keys cannot use Ctrl, Shift or Alt' };
  const stolen = [];
  for (const [other, list] of Object.entries(bindings)) {
    list.forEach((c, i) => { if (c === combo && !(other === cmd && i === idx)) { list[i] = null; stolen.push({ cmd: other, idx: i }); } });
  }
  bindings[cmd][idx] = combo;
  return { ok: true, stolen };
}

// ---------------------------------------------------------------- saving

const defaultStore = () => { try { return globalThis.localStorage || null; } catch { return null; } };
const read = (store, key) => { try { return JSON.parse(store?.getItem(key) ?? 'null'); } catch { return null; } };
const write = (store, key, v) => { try { store?.setItem(key, JSON.stringify(v)); } catch { /* private mode or full */ } };

const slug = (s) => String(s || 'player').toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 24) || 'player';
export const keysKey = (player) => `starfall.keys.${slug(player)}`;

/**
 * Old defaults that needed keys a standard keyboard may lack (numpad, Home/End/Page keys). A saved binding still equal to
 * one of these was never changed by the player, so it moves to the new default (owner: defaults use only letters,
 * digits, modifiers and standard special characters).
 */
const LEGACY_DEFAULTS = { autorun: ['NumLock'], resetCamera: ['Home'] };

/** Saved bindings merged over the defaults (unknown commands and malformed entries are ignored). */
export function loadBindings(player, store = defaultStore()) {
  const b = defaultBindings(), saved = read(store, keysKey(player));
  if (saved && typeof saved === 'object') {
    for (let [cmd, list] of Object.entries(saved)) {
      if (cmd === 'walk' && !saved.sprint) cmd = 'sprint'; // N.7: the old walk key is the sprint key now
      if (/^turn(Left|Right)$/.test(cmd)) cmd = cmd.replace('turn', 'strafe'); else if (/^strafe/.test(cmd) && saved.turnLeft) continue; // the old turn keys step sideways now that the mouse turns
      if (!b[cmd] || !Array.isArray(list)) continue;
      b[cmd] = [0, 1].map((i) => (typeof list[i] === 'string' || list[i] === null ? list[i] ?? null : b[cmd][i]));
      if (LEGACY_DEFAULTS[cmd]) b[cmd] = b[cmd].map((k, i) => (LEGACY_DEFAULTS[cmd].includes(k) ? defaultBindings()[cmd][i] : k));
    }
  }
  return b;
}

export function saveBindings(player, bindings, store = defaultStore()) { write(store, keysKey(player), bindings); }

/** Soldier style: the primary weapon, or the sidearm. Only a hint now (H.1): layouts are saved per profession, not per weapon. */
export const styleOf = (loadout) => (loadout?.primary || 'sidearm');

// The hotbar layout is remembered per (player, profession), never per weapon: it survives deaths, loadout and weapon changes.
// Old saves were per soldier style (`starfall.slots.<player>.<style>`): the first time a profession is opened with no layout of
// its own, the best old save (the one for the hinted style, else the fullest) becomes its layout.
export const hotbarKey = (player, profession) => `starfall.hotbar.${slug(player)}.${slug(profession)}`;
export const legacySlotsKey = (player, style) => `starfall.slots.${slug(player)}.${slug(style)}`;
export const slotsKey = hotbarKey;
const LEGACY_STYLES = ['sidearm', ...PRIMARIES, ...UNIT_WEAPONS];

/** Actions of the old target-and-wait combat: dropped from a saved bar. */
export const RETIRED_ACTIONS = ['basic.persist', 'basic.autotarget', 'basic.attack'];

/** A well-formed layout from anything: only known slots, string or null values, the retired actions dropped (other slots stay as they are). */
export function sanitizeLayout(saved) {
  const out = {};
  if (saved && typeof saved === 'object') {
    for (const n of SLOT_NAMES) {
      if (!(n in saved) || !(typeof saved[n] === 'string' || saved[n] === null)) continue;
      if (RETIRED_ACTIONS.includes(saved[n])) continue; // the slot is untouched again: a new default may fill it
      out[n] = saved[n];
    }
  }
  return out;
}

/** Saved slot layout: { slotName: value | null } (a missing slot has never been filled). */
export function loadLayout(player, profession, store = defaultStore(), styleHint = null) {
  const key = hotbarKey(player, profession);
  const saved = read(store, key);
  if (saved && typeof saved === 'object') return sanitizeLayout(saved);
  // Migrate an old per-style layout.
  const order = [styleHint, ...LEGACY_STYLES].filter((x, i, a) => x && a.indexOf(x) === i);
  let best = null, bestFilled = -1;
  for (const st of order) {
    const old = read(store, legacySlotsKey(player, st));
    if (!old || typeof old !== 'object') continue;
    const lay = sanitizeLayout(old), filled = Object.keys(lay).length;
    if (st === styleHint) { best = lay; break; }
    if (filled > bestFilled) { best = lay; bestFilled = filled; }
  }
  if (best) write(store, key, best);
  return best || {};
}
export function saveLayout(player, profession, layout, store = defaultStore()) { write(store, hotbarKey(player, profession), sanitizeLayout(layout)); }

// ---------------------------------------------------------------- remembered loadout (per player and profession)

export const loadoutKey = (player, profession) => `starfall.loadout.${slug(player)}.${slug(profession)}`;

/** The loadout the player picked last for this profession ({ unit, primary, mender, grenades }), or null if they never picked. */
export function loadRememberedLoadout(player, profession, store = defaultStore()) {
  const v = read(store, loadoutKey(player, profession));
  if (!v || typeof v !== 'object') return null;
  // An old save may hold a melee weapon as the primary: those belong to the units now.
  const primary = typeof v.primary === 'string' ? v.primary : null, old = UNIT_WEAPONS.indexOf(primary);
  return { unit: old >= 0 ? old + 1 : cleanTier(v.unit), primary: old >= 0 ? null : primary, mender: v.mender === true, grenades: v.grenades === true };
}
export function saveRememberedLoadout(player, profession, loadout, store = defaultStore()) {
  write(store, loadoutKey(player, profession), { unit: cleanTier(loadout.unit), primary: loadout.primary || null, mender: !!loadout.mender, grenades: !!loadout.grenades });
}

// ---------------------------------------------------------------- slot defaults

/** What kind an action id is when no record says: by its id prefix. */
export function kindOf(id, records = {}) {
  if (records[id]?.kind) return records[id].kind;
  const head = String(id).split(/[.:]/)[0];
  return { item: 'item', program: 'program', utility: 'utility', perk: 'perk', gear: 'gear', basic: 'basic', option: 'option', grenade: 'weapon', weapon: 'select' }[head] || 'weapon';
}

/**
 * Fill the never-filled slots of a layout from the actions available now. Slots the player cleared (null) or
 * set stay as they are, and an action already on the bar is not placed twice. Returns a new layout.
 * Plan: 1-3 weapon actions, 4 program, 5 utility, 6-9 perk actions, R reload, G grenade, F/V/B gear actions then
 * weapon switches. Anything left over fills the remaining empty slots in order.
 */
export function fillDefaults(layout, available, records = {}, profession = null) {
  const out = { ...layout };
  // Layouts are per profession (H.1), so only a leftover of another profession's actions is freed. Never free the player's own
  // profession actions just because the match has not listed them yet (the action list arrives after the layout loads).
  if (profession) for (const [slot, id] of Object.entries(out)) if (typeof id === 'string' && /^prof\.[^.]+\./.test(id) && id.split('.')[1] !== profession) delete out[slot];
  const placed = new Set(Object.values(out).filter(Boolean));
  const by = (kind) => available.filter((id) => kindOf(id, records) === kind && !placed.has(id));
  const put = (slot, id) => { if (id && !(slot in out) && !placed.has(id)) { out[slot] = id; placed.add(id); } };
  by('weapon').filter((id) => id !== 'grenade.throw').slice(0, 3).forEach((id, i) => put(String(i + 1), id));
  put('4', by('program')[0]);
  put('5', by('utility')[0] || by('item')[0]);
  // The profession's own actions come first among the perk slots (6-9).
  [...by('perk').filter((id) => records[id]?.group === 'profession'), ...by('perk').filter((id) => records[id]?.group !== 'profession')].slice(0, 4).forEach((id, i) => put(String(6 + i), id));
  put('R', available.find((id) => id === 'basic.reload'));
  put('G', available.find((id) => id === 'grenade.throw' || id === 'weapon.grenade'));
  const rest = ['F', 'V', 'B'];
  for (const id of [...by('gear'), ...by('select'), ...by('basic'), ...by('weapon'), ...by('program'), ...by('utility'), ...by('item'), ...by('perk')]) {
    const slot = rest.find((s) => !(s in out));
    if (!slot) break;
    put(slot, id);
  }
  for (const id of available) {
    const slot = SLOT_NAMES.find((s) => !(s in out));
    if (!slot) break;
    put(slot, id);
  }
  return out;
}

// ---------------------------------------------------------------- the key-binding screen

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/**
 * The key-binding screen: click a key button, press the new key (Esc cancels; Ctrl/Shift/Alt combos work for
 * non-movement commands). `ctl` is the Controls: ctl.bindings, ctl.saveBindings(), ctl.resetBindings().
 * Returns { open(), close(), toggle(), el }.
 */
export function mountKeybindScreen(ctl, root, { inline = false } = {}) {
  const back = h('div', inline ? 'cb-inline' : 'cb-backdrop');
  back.hidden = true;
  const panel = h('div', inline ? 'cb-panel' : 'cb-panel sheet');
  back.append(panel);
  root.append(back);
  let capturing = null, pendingMod = null, note = '';

  const render = () => {
    panel.replaceChildren();
    const head = h('header');
    head.append(h('h2', null, 'Key bindings'));
    const close = h('button', 'ghost small', 'Close');
    close.onclick = () => api.close();
    head.append(close);
    panel.append(head, h('p', 'cb-help', 'Click a key box, then press the new key. Shift, Ctrl and Alt combinations work for everything except movement. Saved for your callsign.'));
    if (note) panel.append(h('p', 'cb-note', note));
    const cols = h('div', 'cb-cols');
    for (const g of GROUPS) {
      const sec = h('section');
      sec.append(h('h3', null, g));
      for (const c of COMMANDS.filter((x) => x.group === g)) {
        const row = h('div', 'cb-row');
        row.append(h('span', null, c.label));
        [0, 1].forEach((i) => {
          const b = h('button', `cb-key${capturing?.cmd === c.id && capturing.idx === i ? ' on' : ''}`, capturing?.cmd === c.id && capturing.idx === i ? 'press a key…' : comboLabel(ctl.bindings[c.id][i]) || '—');
          b.onclick = () => { capturing = { cmd: c.id, idx: i }; pendingMod = null; note = ''; render(); };
          b.oncontextmenu = (e) => { e.preventDefault(); setBinding(ctl.bindings, c.id, i, null); ctl.saveBindings(); render(); };
          row.append(b);
        });
        sec.append(row);
      }
      cols.append(sec);
    }
    panel.append(cols);
    { // movement options (saved in the browser)
      const mv = h('section', 'cb-options');
      mv.append(h('h3', null, 'Movement options'));
      const label = h('label', 'cb-opt');
      const sel = h('select');
      for (const [v, t] of [['hold', 'Hold'], ['toggle', 'Toggle']]) { const o = h('option', null, t); o.value = v; sel.append(o); }
      sel.value = ctl.sprintMode;
      sel.onchange = () => ctl.setSprintMode(sel.value);
      label.append(h('b', null, 'Sprint key mode '), sel, h('small', null, ' Hold: you sprint only while the sprint key (Shift) is held. Toggle: each press switches the sprint on or off. Sprinting drains stamina.'));
      mv.append(label);
      const gl = h('label', 'cb-opt'), gsel = h('select');
      for (const look of GAIT_LOOKS) { const o = h('option', null, GAIT_LABELS[look]); o.value = look; gsel.append(o); }
      gsel.value = loadGait();
      gsel.onchange = () => saveGait(gsel.value);
      gl.append(h('b', null, 'Running look '), gsel, h('small', null, ' How running bodies are drawn. Sprinter: true to the game speeds, both feet leave the ground for much of a stride. Runner: feet stay down longer (a little foot slide). Applies to bodies spawned from now on.'));
      mv.append(gl);
      const vl = h('label', 'cb-opt'), vsel = h('select');
      vsel.dataset.opt = 'view-motion';
      for (const [v, t] of Object.entries(VIEW_MOTION_LABELS)) { const o = h('option', null, t); o.value = v; vsel.append(o); }
      vsel.value = loadViewMotion();
      vsel.onchange = () => { saveViewMotion(vsel.value); if (ctl.g?.soldier) ctl.g.soldier.motion = vsel.value; };
      vl.append(h('b', null, 'Camera motion '), vsel, h('small', null, ' How much the first-person view moves with your steps, landings, strafes and sprint. Turn it down if it makes you uncomfortable. It never affects your aim.'));
      mv.append(vl);
      panel.append(mv);
    }
    if (ctl.g?.targeting?.bars) { // display options: health bars over characters, the team window (saved in the browser)
      const bars = ctl.g.targeting.bars, tw = ctl.g.teamWindow;
      const dsp = h('section', 'cb-options');
      dsp.append(h('h3', null, 'Display'));
      const on = h('label', 'cb-opt'), onBox = h('input');
      onBox.type = 'checkbox'; onBox.checked = bars.on; onBox.dataset.opt = 'hpbars';
      onBox.onchange = () => bars.setOptions({ on: onBox.checked });
      on.append(onBox, h('b', null, ' Health bars over characters'), h('small', null, ' A thin bar over every soldier, pet, hired hand and creature you can see. The targeted ones always get a big framed plate.'));
      const dist = h('label', 'cb-opt'), dsel = h('select');
      dsel.dataset.opt = 'hpbars-range';
      for (const r of HPBARS.ranges) { const o = h('option', null, r.label); o.value = r.m; dsel.append(o); }
      dsel.value = bars.range;
      dsel.onchange = () => bars.setOptions({ range: +dsel.value });
      dist.append(h('b', null, 'Health bar distance '), dsel);
      dsp.append(on, dist);
      if (tw) {
        const t = h('label', 'cb-opt'), tBox = h('input');
        tBox.type = 'checkbox'; tBox.checked = tw.prefs.on; tBox.dataset.opt = 'teamwindow';
        tBox.onchange = () => tw.setOptions({ on: tBox.checked });
        t.append(tBox, h('b', null, ' Team window'), h('small', null, ' Every teammate with their hp; click a name to target them (healers). Sort and collapse buttons on its header.'));
        dsp.append(t);
      }
      panel.append(dsp);
    }
    { // sound options (saved in the browser; sfx.js)
      const snd = h('section', 'cb-options');
      snd.append(h('h3', null, 'Sound'));
      const mix = getMix();
      for (const [k, label] of [['master', 'Master volume'], ['effects', 'Effects'], ['music', 'Music'], ['ambient', 'Ambient']]) {
        const row = h('label', 'cb-opt'), r = h('input');
        r.type = 'range'; r.min = 0; r.max = 100; r.step = 1; r.value = Math.round(mix[k] * 100);
        r.dataset.sound = k;
        r.oninput = () => { setMix({ [k]: r.value / 100 }); };
        r.onchange = () => sfx.ui();
        row.append(h('b', null, `${label} `), r);
        snd.append(row);
      }
      const mute = h('label', 'cb-opt'), mb = h('input');
      mb.type = 'checkbox'; mb.checked = mix.muted; mb.dataset.sound = 'muted';
      mb.onchange = () => setMix({ muted: mb.checked });
      mute.append(mb, h('b', null, ' Mute all sound'));
      snd.append(mute);
      panel.append(snd);
    }
    { // the combat options (saved in the browser)
      const opts = h('section', 'cb-options');
      opts.append(h('h3', null, 'Combat options'));
      const sa = h('label', 'cb-opt'), saBox = h('input');
      saBox.type = 'checkbox'; saBox.checked = ctl.swingAssist; saBox.dataset.combat = 'swingAssist';
      saBox.onchange = () => ctl.setSwingAssist(saBox.checked);
      sa.append(saBox, h('b', null, ' Swing assist'), h('small', null, ' While your swing winds up, your view leans a little toward the enemy in front of you. It is slow, it never picks a new enemy during a swing, and moving the mouse the other way stops it.'));
      opts.append(sa);
      if (ctl.g?.hud?.attackBar) {
        const label = h('label', 'cb-opt');
        const box = h('input');
        box.type = 'checkbox';
        box.checked = ctl.g.hud.attackBar.enabled;
        box.dataset.combat = 'attackBar';
        box.onchange = () => ctl.g.hud.attackBar.setEnabled(box.checked);
        label.append(box, h('b', null, ` ${ATTACK_BAR_OPTION.name}`), h('small', null, ` ${ATTACK_BAR_OPTION.desc}`));
        opts.append(label);
      }
      panel.append(opts);
    }
    { // the controller (gamepad.js): its options and fixed layout
      const sec = h('section', 'cb-options cb-pad');
      sec.append(h('h3', null, 'Controller'));
      sec.append(h('small', null, 'Plug one in or pair it, then press a button. Names are the Xbox ones.'));
      const prefs = loadPadPrefs();
      const row = h('label', 'cb-opt'), range = h('input'), R = PAD.sensitivity;
      range.type = 'range'; range.min = R.min; range.max = R.max; range.step = R.step; range.value = prefs.sensitivity; range.dataset.pad = 'sensitivity';
      range.oninput = () => savePadPrefs({ ...loadPadPrefs(), sensitivity: +range.value });
      row.append(h('b', null, 'Look speed '), range);
      const inv = h('label', 'cb-opt'), box = h('input');
      box.type = 'checkbox'; box.checked = prefs.invertY; box.dataset.pad = 'invertY';
      box.onchange = () => savePadPrefs({ ...loadPadPrefs(), invertY: box.checked });
      inv.append(box, h('b', null, ' Invert look up / down'));
      sec.append(row, inv);
      for (const [title, rows] of Object.entries(HELP)) {
        sec.append(h('h4', null, title));
        for (const [buttons, what] of rows) { const p = h('p', 'cb-opt'); p.append(h('b', null, buttons), h('small', null, ` ${what}`)); sec.append(p); }
      }
      panel.append(sec);
    }
    { // HUD windows (U.2): where the windows stand is saved per viewport class; Reset layout puts them back
      const sec = h('section', 'cb-options');
      sec.append(h('h3', null, 'HUD windows'));
      sec.append(h('small', null, 'Drag the combat log, team window, Control Fields list, chat and kill feed by their title bars. They snap to each other and to the screen edges; hold Alt to turn snapping off, Esc cancels a drag, double-click a title bar to fold it. '));
      const row = h('div', 'cb-opt');
      const resetL = h('button', 'ghost small', HUDW_TEXT.reset);
      resetL.onclick = () => { hudWindows.reset(); note = HUDW_TEXT.resetNote; render(); };
      row.append(resetL);
      if (hudWindows.touch) {
        const un = h('button', 'ghost small', hudWindows.unlocked ? HUDW_TEXT.lock : HUDW_TEXT.unlock);
        un.dataset.hudUnlock = '1';
        un.onclick = () => { hudWindows.setUnlocked(!hudWindows.unlocked); render(); };
        row.append(un, h('small', null, ` ${HUDW_TEXT.unlockHint}`));
      }
      sec.append(row);
      panel.append(sec);
    }
    const foot = h('footer');
    const reset = h('button', 'ghost small', 'Reset to defaults');
    reset.onclick = () => { ctl.resetBindings(); note = 'Defaults restored.'; render(); };
    const howto = h('button', 'ghost small', 'How to play');
    howto.onclick = () => window.dispatchEvent(new CustomEvent('starfall:howto'));
    const report = h('button', 'ghost small', 'Report a bug or idea');
    report.onclick = () => window.dispatchEvent(new CustomEvent('starfall:feedback'));
    const tipsAgain = h('button', 'ghost small', 'Show tips again');
    tipsAgain.onclick = () => { window.dispatchEvent(new CustomEvent('starfall:tips-again')); if (inline) { note = 'The tips will show in your next battle.'; render(); } else api.close(); };
    foot.append(reset, howto, report, tipsAgain, h('small', null, 'Right-click a key box to clear it.'));
    panel.append(foot);
  };

  const bind = (combo) => {
    const { cmd, idx } = capturing;
    const r = setBinding(ctl.bindings, cmd, idx, combo);
    capturing = null; pendingMod = null;
    note = r.ok ? (r.stolen.length ? `${comboLabel(combo)} moved here from ${r.stolen.map((s) => COMMAND[s.cmd].label).join(', ')}.` : '') : r.error;
    if (r.ok) ctl.saveBindings();
    render();
  };
  const onKeyDown = (e) => {
    if (back.hidden) return;
    if (!capturing) { if (e.code === 'Escape' && !inline) { api.close(); e.preventDefault(); e.stopImmediatePropagation(); } return; }
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape' && capturing.cmd !== 'clearTarget') { capturing = null; render(); return; }
    if (isModifierCode(e.code)) { pendingMod = e.code; return; }
    pendingMod = null;
    bind(comboOf(e));
  };
  const onKeyUp = (e) => {
    if (back.hidden || !capturing) return;
    e.stopImmediatePropagation();
    if (pendingMod && pendingMod === e.code) bind(e.code);
  };
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  if (!inline) back.addEventListener('mousedown', (e) => { if (e.target === back) api.close(); });

  const api = {
    el: back,
    get isOpen() { return !back.hidden; },
    get capturing() { return !!capturing; },
    open() { capturing = null; note = ''; back.hidden = false; render(); ctl.onPanelOpen?.(); },
    close() { capturing = null; back.hidden = true; },
    toggle() { if (back.hidden) api.open(); else api.close(); },
    dispose() { window.removeEventListener('keydown', onKeyDown, true); window.removeEventListener('keyup', onKeyUp, true); back.remove(); },
  };
  return api;
}
