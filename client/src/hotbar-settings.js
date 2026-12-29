// The hotbar page in the menu's Settings: one saved action bar per profession, arranged the way the in-battle action book does it
// (drag, or click an action and then a slot; right-click clears). It writes the same storage the battle reads (keybinds.js).

import './hotbar-settings.css';
import { SLOT_NAMES } from './controls-data.js';
import { comboLabel, fillDefaults, loadLayout, saveLayout, hotbarKey, loadBindings } from './keybinds.js';
import { actionIconKey, actionIconSvg } from './action-icons-data.js';
import { hotbarCatalog, startingActions, HOTBAR_RECORDS as R } from './hotbar-catalog.js';
import { PROFESSIONS, PROFESSION_IDS } from '../../shared/game/professions-data.js';
import { professionIcon } from './prof-icons-data.js';

const h = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/**
 * player(): the callsign the bars are saved for. profession(): the one picked on the Soldier page. onPractice(prof): open the
 * practice yard with it. Returns { open(), close() }.
 */
export function mountHotbarSettings(root, { player, profession, onPractice }) {
  const box = h('div', 'hb-panel');
  root.append(box);
  let prof = null, layout = {}, armed = null, dragging = null, bindings = null;

  const load = () => { layout = fillDefaults(loadLayout(player(), prof), startingActions(prof), R, prof); };
  const save = () => saveLayout(player(), prof, layout);

  /** Put an action on a slot; if it is already on the bar, the two slots swap. */
  function place(slot, id) {
    const from = SLOT_NAMES.find((n) => layout[n] === id && n !== slot);
    if (from) layout[from] = layout[slot] ?? null;
    layout[slot] = id;
    armed = null;
    save(); render();
  }
  const clear = (slot) => { layout[slot] = null; save(); render(); };

  function icon(id) {
    const el = h('b', 'ab-icon'), rec = R[id];
    const svg = rec && actionIconSvg(actionIconKey(id, { record: rec, records: R }));
    if (svg) el.innerHTML = svg; else el.textContent = (rec?.name ?? '?').slice(0, 2).toUpperCase();
    el.dataset.kind = rec?.kind ?? '';
    return el;
  }

  function slotEl(name) {
    const id = layout[name], el = h('button', `ab-slot${id ? '' : ' empty'}`);
    el.type = 'button';
    el.dataset.slot = name;
    el.title = id ? `${R[id]?.name ?? id}. Right-click to clear.` : 'Empty slot';
    if (id) el.append(icon(id));
    el.append(h('kbd', null, comboLabel(bindings[`slot.${name}`]?.[0]) || name), h('span', 'hb-name', id ? R[id]?.name ?? id : ''));
    el.draggable = !!id;
    el.addEventListener('dragstart', (e) => { dragging = { id, from: name }; e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; });
    el.addEventListener('dragend', (e) => { if (dragging?.from === name && e.dataTransfer.dropEffect === 'none') clear(name); dragging = null; });
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', (e) => { e.preventDefault(); const got = dragging?.id || e.dataTransfer.getData('text/plain'); dragging = null; if (R[got]) place(name, got); });
    el.onclick = () => { if (armed) place(name, armed); };
    el.oncontextmenu = (e) => { e.preventDefault(); if (layout[name]) clear(name); };
    return el;
  }

  function entry({ id, note }) {
    const rec = R[id], on = SLOT_NAMES.find((n) => layout[n] === id), row = h('button', `ab-entry${on ? ' on' : ''}${armed === id ? ' armed' : ''}`);
    row.type = 'button';
    row.dataset.action = id;
    row.title = rec.desc ?? '';
    row.draggable = true;
    row.append(icon(id), h('span', null, rec.name), h('small', null, [note, rec.cooldown ? `${rec.cooldown} s cooldown` : '', on ? `on ${comboLabel(bindings[`slot.${on}`]?.[0]) || on}` : ''].filter(Boolean).join(' · ')));
    row.addEventListener('dragstart', (e) => { dragging = { id, from: null }; e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'copyMove'; });
    row.addEventListener('dragend', () => { dragging = null; });
    row.onclick = () => { armed = armed === id ? null : id; render(); };
    return row;
  }

  function render() {
    const head = h('header');
    head.append(h('h2', null, 'Hotbars'));
    const who = player().trim();
    const help = h('p', 'ab-help', `One bar for each profession, saved in this browser${who ? ` for ${who}` : ''}. Drag an action onto a slot, or click it and then click a slot. Right-click a slot to clear it.`);
    const profs = h('div', 'hb-profs');
    for (const id of PROFESSION_IDS) {
      const b = h('button', `opt${id === prof ? ' on' : ''}`);
      b.type = 'button';
      b.dataset.prof = id;
      b.innerHTML = professionIcon(id);
      b.append(PROFESSIONS[id].name);
      b.onclick = () => { prof = id; armed = null; load(); render(); };
      profs.append(b);
    }
    const bar = h('div', 'hb-bar');
    SLOT_NAMES.forEach((n, i) => { if (i === 9) bar.append(h('span', 'ab-gap')); bar.append(slotEl(n)); });
    const tools = h('div', 'hb-tools');
    const reset = h('button', 'ghost small', 'Reset to default');
    reset.type = 'button';
    reset.onclick = () => { try { storage()?.removeItem(hotbarKey(player(), prof)); } catch { /* storage off */ } armed = null; load(); render(); };
    const test = h('button', 'ghost small', 'Try it in the practice yard');
    test.type = 'button';
    test.onclick = () => onPractice(prof);
    tools.append(reset, test);
    const book = h('div', 'hb-book');
    for (const g of hotbarCatalog(prof)) {
      const sec = h('section');
      sec.append(h('h3', null, g.title), ...g.entries.map(entry));
      book.append(sec);
    }
    const keep = box.querySelector('.hb-book')?.scrollTop ?? 0;
    box.replaceChildren(head, help, profs, bar, tools, book);
    book.scrollTop = keep;
  }

  return {
    open() { prof ??= profession(); bindings = loadBindings(player()); armed = null; load(); render(); },
    close() { armed = null; },
  };
}
