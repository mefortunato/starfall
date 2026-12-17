// Client half of the inventory system (shared/game/systems/inventory.js) and of the ability
// events (P1.4): loot crates in the world, the pickup prompt (E interacts, X for the next item), the
// gear panel (I), ability effects, and the commander's module panel. Programs and utilities are used from
// the action bar (client/src/actionbar.js calls useItem / itemInfo below). Sends intents only; the match decides.
//
// Keys are read in a capture-phase keydown listener on window through the player's bindings
// (client/src/keybinds.js: gear, interact, cycleLoot) so this system needs no hook in game.js.

import './inventory.css';
import { placePanel } from '../hud-layout.js';
import * as THREE from 'three';
import {
  SLOTS, PACK_SIZE, MODULE_SLOTS, getBase, itemEffects, loadoutRating,
} from '../../../shared/game/items.js';
import { INVENTORY } from '../../../shared/game/inventory-data.js';
import { attuneTime } from '../../../shared/game/systems/death-drop.js';
import {
  CrateViews, AbilityFx, tooltipElement, itemTitle, tierColor, SLOT_NAMES, KIND_GLYPH,
} from '../items-view.js';
import { sfx } from '../sfx.js';
import { matches, comboLabel } from '../keybinds.js';

const EQ_ORDER = Object.keys(SLOTS); // armor, implant, mod, program, utility
const LOCK_HINT = 'Tier 3+ gear: change it at your stronghold or an outpost';
const canMove = (inv, ...items) => inv.canEquip || items.filter(Boolean).every((it) => (it.tier ?? 1) <= INVENTORY.freeSwapMaxTier);

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

const emptyInv = () => ({
  eq: Object.fromEntries(Object.entries(SLOTS).map(([s, n]) => [s, Array(n).fill(null)])),
  mods: Object.fromEntries(MODULE_SLOTS.map((s) => [s, null])),
  pack: Array(PACK_SIZE).fill(null),
  charges: {},
  canEquip: true,
});

/** Where an item may go: the soldier slot of its kind, or its module slot. */
const targetSlot = (item) => getBase(item?.base)?.slot ?? null;
const fitsSlot = (item, slot) => targetSlot(item) === slot;

export default function inventory(game) {
  const hudRoot = document.getElementById('hud');
  let inv = emptyInv();
  let invAt = performance.now(); // when inv.carry was received
  const crates = new CrateViews(game.scene);
  const fx = new AbilityFx(game);
  let snapPerf = performance.now();
  let readyAt = 0, cdTotal = 0;
  let open = false;
  let pick = { crate: null, uid: null };
  let promptKey = '', widgetKey = '', cmdKey = '';
  let drag = null; // { uid, from: { where, slot, i } }

  const now = () => game.time + Math.min(0.25, (performance.now() - snapPerf) / 1000);
  const aliveSoldier = () => game.mode === 'soldier' && game.soldier.alive;
  const send = (msg) => game.net.send(msg);
  const deny = (m) => { game.hud.toast(m, 'err', 2500); sfx.deny(); };
  const typing = (e) => game.chatting || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable;

  // ---------------------------------------------------------------- DOM

  const tip = h('div', 'inv-tip');
  tip.hidden = true;

  const prompt = h('div', 'inv-prompt');
  prompt.hidden = true;

  const widget = h('div', 'inv-abil');
  widget.hidden = true;

  const cmdPanel = h('div', 'inv-cmd sheet');
  cmdPanel.hidden = true;

  const backdrop = h('div', 'inv-backdrop');
  backdrop.hidden = true;
  const panel = h('div', 'inv-panel sheet');
  backdrop.append(panel);

  const respawnBtn = h('button', 'inv-respawn-btn ghost', 'Gear & pack (I)');
  respawnBtn.onclick = () => toggle(true);

  hudRoot.append(prompt, widget, backdrop, tip);
  placePanel(cmdPanel, 'modules');
  document.getElementById('respawn')?.append(respawnBtn);

  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) toggle(false); });
  backdrop.addEventListener('contextmenu', (e) => e.preventDefault());

  // ---------------------------------------------------------------- tooltip

  function showTip(item, e, opts) {
    tip.replaceChildren(tooltipElement(item, opts));
    tip.hidden = false;
    moveTip(e);
  }
  function moveTip(e) {
    if (tip.hidden) return;
    const r = tip.getBoundingClientRect();
    let x = e.clientX + 16, y = e.clientY + 12;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 16;
    if (y + r.height > innerHeight - 8) y = Math.max(8, innerHeight - r.height - 8);
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  // ---------------------------------------------------------------- actions

  function locOf(uid) {
    for (let i = 0; i < inv.pack.length; i++) if (inv.pack[i]?.uid === uid) return { where: 'pack', i };
    for (const s of EQ_ORDER) { const k = inv.eq[s].findIndex((it) => it?.uid === uid); if (k >= 0) return { where: 'eq', slot: s, i: k }; }
    for (const s of MODULE_SLOTS) if (inv.mods[s]?.uid === uid) return { where: 'mods', slot: s, i: 0 };
    return null;
  }
  const itemAt = (l) => (l.where === 'pack' ? inv.pack[l.i] : l.where === 'eq' ? inv.eq[l.slot][l.i] : inv.mods[l.slot]);

  /** Move an item to a slot: { where: 'eq'|'mods'|'pack', slot, i } (pack index is ignored). */
  function moveTo(uid, to) {
    const from = locOf(uid);
    if (!from) return;
    const item = itemAt(from);
    if (to.where === 'pack') {
      if (from.where === 'pack') return;
      if (from.where === 'eq' && !canMove(inv, item)) return deny(LOCK_HINT);
      if (!inv.pack.includes(null)) return deny('Pack full');
      send({ t: 'equip', uid, slot: null });
    } else {
      if (!fitsSlot(item, to.slot)) return deny(`That goes in ${SLOT_NAMES[targetSlot(item)] || 'another slot'}`);
      if ((to.where === 'eq' || from.where === 'eq') && !canMove(inv, item, itemAt(to.where === 'eq' ? { where: 'eq', slot: to.slot, i: to.i ?? 0 } : to.where === 'mods' ? to : { where: 'pack', i: -1 }))) return deny(LOCK_HINT);
      if (from.where === to.where && from.slot === to.slot && from.i === to.i) return;
      send({ t: 'equip', uid, slot: to.slot, i: to.i ?? 0 });
    }
    sfx.ui();
  }

  /** Click: equip a pack item into its slot (first free one), or take an equipped item off. */
  function quick(uid) {
    const from = locOf(uid);
    if (!from) return;
    if (from.where !== 'pack') return moveTo(uid, { where: 'pack' });
    const item = itemAt(from);
    const slot = targetSlot(item);
    if (!slot) return;
    if (MODULE_SLOTS.includes(slot)) return moveTo(uid, { where: 'mods', slot, i: 0 });
    const free = inv.eq[slot].indexOf(null);
    moveTo(uid, { where: 'eq', slot, i: free >= 0 ? free : 0 });
  }

  function dropItem(uid) {
    if (!aliveSoldier()) return deny('Only living soldiers can drop items');
    const from = locOf(uid);
    if (!from) return;
    if (from.where === 'eq' && !canMove(inv, itemAt(from))) return deny(LOCK_HINT);
    send({ t: 'drop', uid });
    sfx.ui();
  }

  function aim() {
    const d = game.camera.getWorldDirection(new THREE.Vector3());
    return [d.x, d.y, d.z].map((v) => Math.round(v * 1000) / 1000);
  }

  function useProgram() {
    const it = inv.eq.program[0];
    if (!it) { deny('No program equipped (I to open your gear)'); return false; }
    const left = readyAt - now();
    if (left > 0) { deny(`${getBase(it.base)?.name || 'Program'} ready in ${Math.ceil(left)} s`); return false; }
    send({ t: 'program', d: aim() });
    return true;
  }

  function useUtility() {
    const it = inv.eq.utility[0];
    if (!it) return false;
    if ((inv.charges[it.uid] ?? 1) <= 0) { deny('No charges left'); return false; }
    send({ t: 'utility', d: aim() });
    return true;
  }

  /** The action bar uses an equipped program or utility by its item uid. True when the request was sent. */
  function useItem(uid) {
    if (!aliveSoldier()) return false;
    if (inv.eq.program[0]?.uid === uid) return useProgram();
    if (inv.eq.utility[0]?.uid === uid) return useUtility();
    return false;
  }

  /** What the action bar shows for an equipped program or utility: name, kind, cooldown left and total, charges; null if not equipped. */
  function itemInfo(uid) {
    const prog = inv.eq.program[0], util = inv.eq.utility[0];
    const it = prog?.uid === uid ? prog : util?.uid === uid ? util : null;
    if (!it) return null;
    const isProg = it === prog;
    return {
      name: getBase(it.base)?.name || (isProg ? 'Program' : 'Utility'), kind: isProg ? 'program' : 'utility',
      left: isProg ? Math.max(0, readyAt - now()) : 0, total: isProg ? cdTotal : 0, charges: isProg ? null : inv.charges[uid] ?? 0,
    };
  }

  // ---------------------------------------------------------------- pickup

  function pickupRange() {
    const eq = EQ_ORDER.flatMap((s) => inv.eq[s]).filter(Boolean);
    return INVENTORY.pickupRange + (itemEffects(eq).pickupRadius || 0);
  }

  function nearCrate() {
    if (!aliveSoldier() || open) return null;
    return crates.nearest(game.soldier.pos, pickupRange());
  }

  function selected(c) {
    if (!c) return null;
    if (pick.crate !== c.id || !c.items.some((it) => it.uid === pick.uid)) pick = { crate: c.id, uid: c.items[0]?.uid ?? null };
    return c.items.find((it) => it.uid === pick.uid) || null;
  }

  function pickupNow() {
    const c = nearCrate();
    const it = selected(c);
    if (!it) return;
    if (!inv.pack.includes(null)) return deny('Pack full: drop something first (I)');
    send({ t: 'pickup', id: c.id, uid: it.uid });
    sfx.pickup();
  }

  function cycle() {
    const c = nearCrate();
    if (!c || c.items.length < 2) return;
    const k = c.items.findIndex((it) => it.uid === pick.uid);
    pick.uid = c.items[(k + 1) % c.items.length].uid;
    promptKey = '';
    sfx.ui();
  }

  function renderPrompt() {
    const c = nearCrate();
    const it = selected(c);
    if (!it) { prompt.hidden = true; promptKey = ''; return; }
    const full = !inv.pack.includes(null);
    const key = `${c.id}:${c.items.map((x) => x.uid).join()}:${pick.uid}:${full}`;
    prompt.hidden = false;
    if (key === promptKey) return;
    promptKey = key;
    prompt.replaceChildren();
    const head = h('div', 'inv-prompt-head');
    head.append(h('kbd', null, comboLabel(game.controls.bindings.interact[0]) || 'E'), h('span', null, 'Pick up '));
    const name = h('b', null, itemTitle(it));
    name.style.color = tierColor(it.tier);
    head.append(name);
    if (full) head.append(h('em', 'bad', ' · pack full'));
    prompt.append(head);
    if (c.items.length > 1) {
      const list = h('ul', 'inv-prompt-list');
      for (const x of c.items) {
        const li = h('li', x.uid === it.uid ? 'on' : null, itemTitle(x));
        li.style.setProperty('--tier', tierColor(x.tier));
        list.append(li);
      }
      prompt.append(list, h('small', 'inv-prompt-more', `${comboLabel(game.controls.bindings.cycleLoot[0]) || 'X'} next item (${c.items.indexOf(it) + 1}/${c.items.length})`));
    }
    prompt.append(tooltipElement(it));
  }

  // ---------------------------------------------------------------- slots

  function slotEl(item, label, to, { locked = false, hint } = {}) {
    const s = h('div', `inv-slot${item ? ' full' : ''}${locked ? ' locked' : ''}`);
    s.dataset.where = to.where;
    if (item) {
      s.style.setProperty('--tier', tierColor(item.tier));
      const base = getBase(item.base);
      s.append(h('i', 'inv-glyph', KIND_GLYPH[base?.kind] || '?'), h('b', null, base?.name || item.base), h('small', null, `T${item.tier}`));
      const ch = inv.charges[item.uid];
      if (ch !== undefined) s.append(h('em', 'inv-charges', `×${ch}`));
      const attuned = item.found && inv.att?.includes(item.uid);
      let prog = 0;
      if (attuned) { s.classList.add('attuned'); s.append(h('em', 'inv-att', '\u{1F512}')); }
      else if (item.found && inv.carry?.[item.uid] !== undefined) {
        // Seconds carried at the last sync plus the time since (only while alive), as a ring that fills up to the lock.
        const secs = inv.carry[item.uid] + (aliveSoldier() ? (performance.now() - invAt) / 1000 : 0);
        prog = Math.min(0.99, secs / attuneTime(item));
        const ring = h('em', 'inv-att ring', '\u{1F512}');
        ring.style.setProperty('--p', `${Math.round(prog * 100)}%`);
        s.append(ring);
      }
      s.draggable = true;
      s.addEventListener('dragstart', (e) => {
        drag = { uid: item.uid };
        e.dataTransfer.setData('text/plain', item.uid);
        e.dataTransfer.effectAllowed = 'move';
        hideTip();
      });
      s.addEventListener('dragend', () => { drag = null; });
      s.addEventListener('click', () => { hideTip(); quick(item.uid); });
      s.addEventListener('contextmenu', (e) => { e.preventDefault(); hideTip(); dropItem(item.uid); });
      const extra = ch !== undefined ? [`${ch} charge${ch === 1 ? '' : 's'} left`] : [];
      if (attuned) extra.push('Attuned: yours, will not drop if you die');
      else if (item.found) extra.push(`Found: may drop if you die until attuned (${Math.round(prog * 100)}%)`);
      const how = `${to.where === 'pack' ? 'Click: equip' : 'Click: unequip'} · Drag: move${aliveSoldier() ? ' · Right-click: drop' : ''}`;
      s.addEventListener('mouseenter', (e) => showTip(item, e, { extra, hint: locked ? LOCK_HINT : how }));
      s.addEventListener('mousemove', moveTip);
      s.addEventListener('mouseleave', hideTip);
    } else {
      s.append(h('span', 'inv-empty', label));
    }
    if (locked) s.title = hint || LOCK_HINT;
    s.addEventListener('dragover', (e) => { e.preventDefault(); s.classList.add('over'); });
    s.addEventListener('dragleave', () => s.classList.remove('over'));
    s.addEventListener('drop', (e) => {
      e.preventDefault();
      s.classList.remove('over');
      const uid = drag?.uid || e.dataTransfer.getData('text/plain');
      drag = null;
      if (uid && uid !== item?.uid) moveTo(uid, to);
    });
    return s;
  }

  function renderPanel() {
    if (!open) return;
    hideTip();
    panel.replaceChildren();
    const head = h('header');
    const all = [...EQ_ORDER.flatMap((s) => inv.eq[s]), ...inv.pack, ...MODULE_SLOTS.map((s) => inv.mods[s])].filter(Boolean);
    const eqItems = EQ_ORDER.flatMap((s) => inv.eq[s]).filter(Boolean);
    head.append(h('h2', null, 'Gear'), h('span', 'inv-rating', `Gear rating ${loadoutRating(eqItems)} equipped · ${all.length} items`));
    const close = h('button', 'ghost small', 'Close (I)');
    close.onclick = () => toggle(false);
    head.append(close);
    panel.append(head);

    const locked = !inv.canEquip;
    if (locked) panel.append(h('p', 'inv-lock', `Away from base: tier ${INVENTORY.freeSwapMaxTier + 1}+ gear is locked until you reach your stronghold or an outpost. Tier 1-${INVENTORY.freeSwapMaxTier} gear can be changed anywhere.`));

    const cols = h('div', 'inv-cols');
    const eq = h('section', 'inv-eq');
    eq.append(h('h3', null, 'Equipment'));
    const eqGrid = h('div', 'inv-grid');
    for (const slot of EQ_ORDER) {
      inv.eq[slot].forEach((it, i) => {
        const wrap = h('div', 'inv-cell');
        const n = SLOTS[slot] > 1 ? ` ${i + 1}` : '';
        wrap.append(h('label', null, `${SLOT_NAMES[slot]}${n}${slot === 'program' || slot === 'utility' ? ' · action bar' : ''}`));
        wrap.append(slotEl(it, 'empty', { where: 'eq', slot, i }, { locked: locked && !!it && !canMove(inv, it) }));
        eqGrid.append(wrap);
      });
    }
    eq.append(eqGrid);

    const pack = h('section', 'inv-pack');
    pack.append(h('h3', null, `Pack ${inv.pack.filter(Boolean).length}/${PACK_SIZE}`));
    const packGrid = h('div', 'inv-grid pack');
    inv.pack.forEach((it, i) => packGrid.append(slotEl(it, 'empty', { where: 'pack', i }, { locked: locked && !!it && !canMove(inv, it) })));
    pack.append(packGrid);
    if (aliveSoldier()) {
      const dz = h('div', 'inv-dropzone', 'Drag here (or right-click an item) to drop it on the ground');
      dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('over'));
      dz.addEventListener('drop', (e) => {
        e.preventDefault();
        dz.classList.remove('over');
        const uid = drag?.uid || e.dataTransfer.getData('text/plain');
        drag = null;
        if (uid) dropItem(uid);
      });
      pack.append(dz);
    }
    cols.append(eq, pack);
    panel.append(cols);

    const mods = h('section', 'inv-mods');
    mods.append(h('h3', null, 'Commander modules'), h('small', 'inv-sub', 'Apply while you hold the commander seat'));
    const modGrid = h('div', 'inv-grid mods');
    for (const slot of MODULE_SLOTS) {
      const wrap = h('div', 'inv-cell');
      wrap.append(h('label', null, SLOT_NAMES[slot]));
      wrap.append(slotEl(inv.mods[slot], 'empty', { where: 'mods', slot, i: 0 }));
      modGrid.append(wrap);
    }
    mods.append(modGrid);
    panel.append(mods);
    panel.append(h('p', 'inv-help', `Click an item to equip or unequip it · drag between slots${aliveSoldier() ? ' · right-click to drop' : ''} · Esc or I to close`));
  }

  function toggle(want = !open) {
    if (want === open) return;
    if (want && game.mode === 'over') return;
    open = want;
    backdrop.hidden = !open;
    hideTip();
    if (open) {
      game.controls.releaseAll();
      renderPanel();
      sfx.ui();
    }
  }

  // ---------------------------------------------------------------- HUD widgets

  function renderWidget() {
    const show = game.mode === 'soldier' && game.soldier.alive;
    const prog = inv.eq.program[0], util = inv.eq.utility[0];
    if (!show || (!prog && !util)) { widget.hidden = true; widgetKey = ''; return; }
    widget.hidden = false;
    const left = Math.max(0, readyAt - now());
    const ch = util ? inv.charges[util.uid] ?? 0 : 0;
    const key = `${prog?.uid}:${Math.ceil(left * 10)}:${util?.uid}:${ch}`;
    if (key === widgetKey) return;
    widgetKey = key;
    widget.replaceChildren();
    if (prog) {
      const b = h('div', `inv-ab${left > 0 ? ' cd' : ' ready'}`);
      b.style.setProperty('--tier', tierColor(prog.tier));
      b.style.setProperty('--cd', cdTotal > 0 ? String(Math.min(1, left / cdTotal)) : '0');
      b.append(h('kbd', null, 'E'), h('b', null, getBase(prog.base)?.name || 'Program'), h('em', null, left > 0 ? `${left.toFixed(left < 10 ? 1 : 0)} s` : 'ready'));
      widget.append(b);
    }
    if (util) {
      const b = h('div', `inv-ab${ch > 0 ? ' ready' : ' cd'}`);
      b.style.setProperty('--tier', tierColor(util.tier));
      b.style.setProperty('--cd', '0');
      b.append(h('kbd', null, '4'), h('b', null, getBase(util.base)?.name || 'Utility'), h('em', null, `×${ch}`));
      widget.append(b);
    }
  }

  function renderCmd() {
    const show = game.mode === 'commander';
    cmdPanel.hidden = !show;
    if (!show) { cmdKey = ''; return; }
    const packMods = inv.pack.filter((it) => it && getBase(it.base)?.kind === 'module');
    const key = JSON.stringify([inv.mods, packMods.map((m) => m.uid)]);
    if (key === cmdKey) return;
    cmdKey = key;
    hideTip();
    cmdPanel.replaceChildren(h('h3', null, 'Modules'));
    const grid = h('div', 'inv-cmd-grid');
    for (const slot of MODULE_SLOTS) {
      const row = h('div', 'inv-cell');
      row.append(h('label', null, SLOT_NAMES[slot]));
      row.append(slotEl(inv.mods[slot], 'empty', { where: 'mods', slot, i: 0 }));
      grid.append(row);
    }
    cmdPanel.append(grid);
    if (packMods.length) {
      cmdPanel.append(h('small', 'inv-sub', 'In your pack (click to fit):'));
      const list = h('div', 'inv-cmd-pack');
      for (const it of packMods) list.append(slotEl(it, '', { where: 'pack', i: inv.pack.indexOf(it) }));
      cmdPanel.append(list);
    } else cmdPanel.append(h('small', 'inv-sub', 'No modules in your pack. Soldiers find them in loot.'));
    const more = h('button', 'ghost small', 'All gear (I)');
    more.onclick = () => toggle(true);
    cmdPanel.append(more);
  }

  // ---------------------------------------------------------------- input

  const onKey = (e) => {
    if (game.disposed || typing(e) || e.repeat) return;
    const b = game.controls.bindings;
    if (matches(b, 'gear', e)) {
      if (game.mode === 'over') return;
      toggle();
      e.preventDefault();
      return;
    }
    if (open) {
      if (e.code === 'Escape') { toggle(false); e.preventDefault(); }
      return;
    }
    if (game.mode !== 'soldier' || !game.soldier.alive) return;
    if (matches(b, 'interact', e)) { pickupNow(); e.preventDefault(); } else if (matches(b, 'cycleLoot', e)) cycle();
  };
  window.addEventListener('keydown', onKey, true);

  // ---------------------------------------------------------------- hooks

  function applyGear(id, worn) {
    const w = worn || {};
    game.wornGear?.set(id, w);
    const ch = id === game.myId ? game.myBody : game.bodies.get(id)?.character;
    ch?.setGear?.(w);
  }

  return {
    id: 'inventory',

    onWelcome(data) {
      if (data?.inv) { inv = { ...emptyInv(), ...data.inv }; invAt = performance.now(); }
      for (const c of data?.loot || []) crates.set(c);
      if (data?.worn) for (const [id, w] of Object.entries(data.worn)) applyGear(Number(id), w);
    },

    onSnap() { snapPerf = performance.now(); },

    messages: {
      inv(msg) {
        const { t, ...rest } = msg;
        inv = { ...emptyInv(), ...rest };
        invAt = performance.now();
        promptKey = widgetKey = cmdKey = '';
        renderPanel();
      },
      gear(msg) { applyGear(msg.id, msg.worn); },
      invdrop(msg) {
        const names = (msg.items || []).map((it) => itemTitle(it)).join(', ');
        if (names) game.hud?.toast(`You dropped ${names}`, 'alert', 4000);
      },
      loot(msg) { const { t, ...c } = msg; crates.set(c); promptKey = ''; },
      lootdel(msg) { crates.remove(msg.id); promptKey = ''; },
      ability(msg) {
        fx.play(msg, now());
        if (msg.p === game.myId && msg.base?.startsWith('utility.')) widgetKey = '';
      },
      cooldown(msg) {
        if (typeof msg.readyAt !== 'number') return;
        readyAt = msg.readyAt;
        cdTotal = Math.max(0, readyAt - now());
        widgetKey = '';
      },
    },

    frame() {
      const t = performance.now() / 1000;
      crates.update(t);
      fx.update(now(), t);
      if (open && game.mode === 'over') toggle(false);
      renderPrompt();
      renderCmd();
      respawnBtn.hidden = game.mode !== 'dead';
    },

    dispose() {
      window.removeEventListener('keydown', onKey, true);
      crates.clear();
      fx.dispose();
      for (const e of [prompt, widget, cmdPanel, backdrop, tip, respawnBtn]) e.remove();
    },

    // For tests and the console.
    get state() { return { inv, open, crates: crates.crates, readyAt }; },
    toggle,
    useItem,
    itemInfo,
  };
}
