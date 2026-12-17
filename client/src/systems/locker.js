// Client half of the Team Locker (shared/game/systems/locker.js, DESIGN §17.12). A "Team locker" button is added to the
// stronghold services screen (soldiers, within the services range) and to the commander's module panel; it opens a
// sheet listing the locker's items. Soldiers see a Take button per item and a Put button for each found pack item;
// the commander sees a reserve dropdown per item (a soldier of the team or a profession) and the rule toggle.
// Sends intents only: lockerput { uid }, lockertake { id }, lockerres { id, to?, prof? }, lockerrule { rule }.
// Receives lockerstate { items: [{ id, item, by, name, res }], rule, cap } and welcome.sys.locker (the same).

import './locker.css';
import { PROFESSIONS } from '../../../shared/game/professions-data.js';
import { getBase, MODULE_SLOTS } from '../../../shared/game/items.js';
import { itemCard } from '../item-card.js';
import { sfx } from '../sfx.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

const RULE_TEXT = {
  anyone: 'Anyone may take unreserved items',
  reserved: 'Only reserved items may be taken',
};

export default function locker(game) {
  const hudRoot = document.getElementById('hud');
  let state = { items: [], rule: 'anyone', cap: 12 };
  let open = false, key = '';

  const panel = h('div', 'lk-panel sheet');
  panel.hidden = true;
  const tip = h('div', 'inv-tip lk-tip');
  tip.hidden = true;
  hudRoot.append(panel, tip);

  const send = (msg) => game.net.send(msg);
  const commander = () => game.mode === 'commander';
  const services = () => game.systems.find((s) => s.id === 'services');
  const inventory = () => game.systems.find((s) => s.id === 'inventory');
  const myProf = () => game.roster.get(game.myId)?.prof;

  /** May I take this entry (the server decides; this only greys the button)? */
  function mayTake(e) {
    if (e.res) return e.res.to === game.myId || (e.res.prof !== undefined && e.res.prof === myProf());
    return state.rule === 'anyone';
  }

  const resText = (r) => (!r ? '' : r.to !== undefined ? `Reserved for ${r.name ?? 'a soldier'}` : `Reserved for ${PROFESSIONS[r.prof]?.name ?? r.prof}`);

  function wornFor(item) {
    const inv = inventory()?.state.inv;
    const slot = getBase(item?.base)?.slot;
    if (!slot || !inv) return undefined;
    if (MODULE_SLOTS.includes(slot)) return inv.mods?.[slot] || null;
    const arr = inv.eq?.[slot];
    if (!arr) return undefined;
    return arr.length === 1 ? (arr[0] || null) : arr;
  }

  function showTip(item, e) {
    tip.replaceChildren(itemCard(item, { worn: wornFor(item) }));
    tip.hidden = false;
    const w = tip.offsetWidth || 220, hh = tip.offsetHeight || 120;
    tip.style.left = `${Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX + 14))}px`;
    tip.style.top = `${Math.max(4, Math.min(window.innerHeight - hh - 4, e.clientY + 14))}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  function itemName(item) {
    const n = itemCard(item, { compact: true, maxLines: 1, worn: wornFor(item), className: 'lk-card' });
    n.addEventListener('mousemove', (e) => showTip(item, e));
    n.addEventListener('mouseleave', hideTip);
    return n;
  }

  function reserveSelect(e) {
    const sel = document.createElement('select');
    sel.className = 'lk-res';
    sel.append(new Option('Not reserved', ''));
    const soldiers = [...game.roster.values()].filter((r) => r.team === game.team && r.role === 'soldier');
    const gs = document.createElement('optgroup');
    gs.label = 'For a soldier';
    for (const r of soldiers) gs.append(new Option(r.name, `to:${r.id}`));
    const gp = document.createElement('optgroup');
    gp.label = 'For a profession';
    for (const p of Object.values(PROFESSIONS)) gp.append(new Option(p.name, `prof:${p.id}`));
    sel.append(gs, gp);
    sel.value = e.res ? (e.res.to !== undefined ? `to:${e.res.to}` : `prof:${e.res.prof}`) : '';
    sel.onchange = () => {
      const [k, v] = sel.value.split(':');
      send(k === 'to' ? { t: 'lockerres', id: e.id, to: Number(v) } : k === 'prof' ? { t: 'lockerres', id: e.id, prof: v } : { t: 'lockerres', id: e.id });
      sfx.ui();
    };
    return sel;
  }

  function render() {
    const cmd = commander();
    const inv = inventory()?.state.inv;
    const spares = cmd || !inv ? [] : inv.pack.filter((it) => it?.found);
    const roster = cmd ? [...game.roster.values()].filter((r) => r.team === game.team).map((r) => `${r.id}${r.name}`).join() : '';
    const k = JSON.stringify([state, spares.map((s) => s.uid), cmd, game.myId, myProf(), roster]);
    if (k === key) return;
    if (panel.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return; // keep an open dropdown
    key = k;
    hideTip();
    panel.replaceChildren();
    const head = h('div', 'lk-head');
    head.append(h('h2', null, `Team locker ${state.items.length}/${state.cap}`));
    const close = h('button', 'ghost small', 'Close');
    close.onclick = () => setOpen(false);
    head.append(close);
    panel.append(head);

    if (cmd) {
      const row = h('div', 'lk-rule');
      row.append(h('span', null, RULE_TEXT[state.rule] ?? state.rule));
      const b = h('button', 'ghost small', state.rule === 'anyone' ? 'Reserved only' : 'Allow anyone');
      b.onclick = () => { send({ t: 'lockerrule', rule: state.rule === 'anyone' ? 'reserved' : 'anyone' }); sfx.ui(); };
      row.append(b);
      panel.append(row);
    } else panel.append(h('p', 'lk-note', `${RULE_TEXT[state.rule] ?? ''}. Taken items are ordinary found items: you lose them on death.`));

    const list = h('div', 'lk-list');
    if (!state.items.length) list.append(h('p', 'lk-empty', 'The locker is empty. Soldiers can leave spare found items here.'));
    for (const e of state.items) {
      const row = h('div', 'lk-row');
      const info = h('div', 'lk-info');
      info.append(itemName(e.item), h('small', null, `from ${e.name}${e.res ? ` · ${resText(e.res)}` : ''}`));
      row.append(info);
      if (cmd) row.append(reserveSelect(e));
      else {
        const take = h('button', 'lk-take', 'Take');
        const ok = mayTake(e);
        take.disabled = !ok;
        take.title = ok ? '' : e.res ? 'Reserved for someone else' : 'The commander allows reserved items only';
        take.onclick = () => { send({ t: 'lockertake', id: e.id }); sfx.ui(); };
        row.append(take);
      }
      list.append(row);
    }
    panel.append(list);

    if (!cmd) {
      panel.append(h('h3', null, 'Your found items'));
      const mine = h('div', 'lk-list');
      if (!spares.length) mine.append(h('p', 'lk-empty', 'No found items in your pack. Your own gear stays yours.'));
      for (const it of spares) {
        const row = h('div', 'lk-row');
        const info = h('div', 'lk-info');
        info.append(itemName(it));
        row.append(info);
        const put = h('button', 'lk-put', 'Put in locker');
        put.onclick = () => { send({ t: 'lockerput', uid: it.uid }); sfx.ui(); };
        row.append(put);
        mine.append(row);
      }
      panel.append(mine);
    }
  }

  function setOpen(want) {
    if (open === want) return;
    open = want;
    key = '';
    panel.hidden = !open;
    if (!open) hideTip();
    else sfx.ui();
  }

  // One persistent button per host panel: the host rebuilds its children now and then, so the same element is put back.
  const buttons = new Map(); // host selector → button
  function ensureButton(selector, cls, label) {
    const host = document.querySelector(selector);
    if (!host) return;
    let b = buttons.get(selector);
    if (!b) {
      b = h('button', `lk-open ghost ${cls}`);
      b.onclick = () => setOpen(!open);
      buttons.set(selector, b);
    }
    const text = `${label} (${state.items.length})`;
    if (b.textContent !== text) b.textContent = text;
    if (b.parentNode !== host) host.append(b);
  }
  function updateButtons() {
    if (commander()) ensureButton('.inv-cmd', 'small', 'Team locker');
    else ensureButton('.svc-actions', '', 'Team locker');
  }

  /** May the sheet be open now: the commander in the chair, or a soldier with the services screen open? */
  const canOpen = () => {
    if (game.mode === 'over') return false;
    if (commander()) { const host = document.querySelector('.inv-cmd'); return !!host && host.getClientRects().length > 0; }
    return game.mode === 'soldier' && !!services()?.state.open;
  };

  const api = {
    id: 'locker',

    onWelcome(data) { if (data) state = { items: data.items ?? [], rule: data.rule ?? 'anyone', cap: data.cap ?? 12 }; },

    messages: {
      lockerstate(msg) {
        state = { items: msg.items ?? [], rule: msg.rule ?? 'anyone', cap: msg.cap ?? 12 };
        key = '';
      },
    },

    frame() {
      const svcOpen = !!services()?.state.open;
      const can = commander() ? game.mode !== 'over' : svcOpen && game.mode === 'soldier';
      if (open && !can) setOpen(false);
      if (game.mode === 'over' && open) setOpen(false);
      updateButtons();
      if (open) render();
    },

    dispose() {
      if (game.lockerUi === api) delete game.lockerUi;
      for (const e of [panel, tip]) e.remove();
      for (const b of buttons.values()) b.remove();
    },

    get state() { return { open, ...state }; },
    toggle: setOpen,
    /** The `locker` key: opens or closes the sheet where its button is offered. Returns true when it did something. */
    toggleKey() {
      if (!open && !canOpen()) return false;
      setOpen(!open);
      return true;
    },
  };
  game.lockerUi = api;
  return api;
}
