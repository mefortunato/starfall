// The action bar (DESIGN §16.1): slots 1-9 plus R, F, V, B and G, each holding an action (from the match's
// `actions` list, docs/contracts/combat.md), a usable item, or a client-side action (auto-attack, weapon switch).
// Cooldown sweeps, the global cooldown, range tint, key labels, an action book to drag from, a cast bar, and the
// attack indicator. Layouts are saved per player and profession (keybinds.js), never per weapon, so they survive deaths and
// loadout changes. The three combat toggles (auto-attack, persistent auto-attack, auto-target closest) are permanent HUD
// buttons beside the bar, not slots (H.1).

import { WEAPONS } from '../../shared/game/data.js';
import { magSize } from '../../shared/game/arsenal.js';
import { WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { CONTROLS as C, SLOT_NAMES } from './controls-data.js';
import { comboLabel, kindOf, fillDefaults, loadLayout, saveLayout, styleOf } from './keybinds.js';
import { DEFAULT_PROFESSION } from '../../shared/game/professions-data.js';
import { sfx } from './sfx.js';
import { AUTO_OPTIONS } from './systems/auto-attack.js';
import { COMBAT_TOGGLES } from './combat-toggles.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

/** The shipped action records, if shared/game/actions-data.js exists (C.2); read defensively, it may not be there yet. */
const dataModules = import.meta.glob(['../../shared/game/actions-data.js', '../../shared/game/personal-perks-data.js', '../../shared/game/professions-data.js', '../../shared/game/melee-data.js'], { eager: true });
export function extractRecords(ns) {
  const out = {};
  const take = (v) => {
    if (Array.isArray(v)) { for (const r of v) if (r && typeof r.id === 'string') out[r.id] = r; return true; }
    if (v && typeof v === 'object') {
      const vals = Object.entries(v);
      if (vals.length && vals.every(([, r]) => r && typeof r === 'object' && ('kind' in r || 'cooldown' in r || 'name' in r))) {
        for (const [k, r] of vals) out[r.id || k] = { id: k, ...r };
        return true;
      }
    }
    return false;
  };
  for (const m of Object.values(ns || {})) for (const v of [m.ACTIONS, m.PERK_ACTIONS, m.ACTION_DATA, m.ACTION_LIST]) take(v);
  return out;
}

const KIND_COLOR = {
  weapon: '#ffb04a', program: '#6ab8ff', utility: '#5dffc8', perk: '#d69aff', profession: '#ff9a5a', gear: '#ffe08a', basic: '#c8d0d8', select: '#9fb0c0', item: '#6ab8ff',
};
const KIND_NAME = {
  weapon: 'Weapon actions', program: 'Programs', utility: 'Utilities', perk: 'Perk actions', profession: 'Profession actions', gear: 'Gear actions', basic: 'Basic', select: 'Weapons', item: 'Items',
};

const initials = (name) => name.split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
const humanize = (id) => { const last = String(id).split(/[.:]/).pop().replace(/[_-]/g, ' '); return last.charAt(0).toUpperCase() + last.slice(1); };

export class ActionBar {
  constructor(game) {
    this.g = game;
    this.records = extractRecords(dataModules);
    this.server = new Map();     // action id → readyAt (match time), from `actions`
    this.gcdUntil = 0;
    this.charges = new Map();    // utility charges from `actions` (entry.n)
    this.local = new Map();      // action id → readyAt set by my own use, until the match says otherwise
    this.serverGcd = null;
    this.casting = null;         // my cast: { id, start, until }
    this.casts = new Map();      // other attackers' casts: id → { id, start, until }
    this.prof = null;            // the profession the layout belongs to
    this.layout = {};
    this.armed = null;           // an action picked up from the book, waiting for a slot
    this.flash = new Map();      // slot → expiry (pressed / denied flash)
    this.availKey = '';
    this.badges = new Map();     // slot name → { text, tip, click } a system attached to the action there (system.actionBadge(id))
    this.slots = new Map();      // slot name → { el, key, icon, cd, text, ... }
    this.build();
    this.refreshLayout(true);
  }

  // ---------------------------------------------------------------- records and availability

  now() { const g = this.g; return g.time + Math.min(0.25, (performance.now() - (g.snapPerf || performance.now())) / 1000); }
  inventory() { return this.g.systems?.find((s) => s.id === 'inventory'); }

  /** Items on the bar and in the book: equipped programs and utilities from the inventory (until the match lists them as actions). */
  itemActions() {
    const inv = this.inventory()?.state?.inv;
    if (!inv) return [];
    const out = [];
    for (const it of [...(inv.eq?.program || []), ...(inv.eq?.utility || [])]) if (it?.uid) out.push(`item:${it.uid}`);
    return out;
  }

  weaponActions() { return (this.g.soldier.arsenal?.items || []).map((id) => `weapon.${id}`); }

  /** Everything that can go on the bar right now. */
  available() {
    const server = [...this.server.keys()];
    const hasProgs = server.some((id) => /^(program|utility)\./.test(id));
    return [...server, ...(hasProgs ? [] : this.itemActions()), ...(this.server.has('basic.reload') ? [] : ['basic.reload']), ...this.weaponActions()];
  }

  record(id) {
    if (id === 'basic.attack') return { id, name: 'Auto-attack', kind: 'basic', target: 'enemy', cooldown: 0, gcd: false, desc: 'Start or stop attacking your target with the weapon in hand.' };
    const opt = AUTO_OPTIONS.find((o) => o.action === id);
    if (opt) return { id, name: opt.name, kind: 'option', target: 'self', cooldown: 0, gcd: false, desc: opt.desc };
    if (id === 'basic.reload' && !this.records[id]) return { id, name: 'Reload', kind: 'basic', target: 'self', cooldown: 0, gcd: false, desc: 'Reload the weapon in hand.' };
    if (id.startsWith('weapon.')) {
      const w = WEAPONS[id.slice(7)];
      return { id, name: w?.name || humanize(id), kind: 'select', target: 'self', cooldown: 0, gcd: false, desc: `Take out the ${w?.name || 'weapon'}.` };
    }
    if (id.startsWith('item:')) {
      const info = this.inventory()?.itemInfo?.(id.slice(5));
      return { id, name: info?.name || 'Item', kind: info?.kind || 'item', target: 'any', cooldown: 0, gcd: false, desc: info?.kind === 'utility' ? 'A utility with limited charges.' : 'An equipped program.', item: true };
    }
    const r = this.records[id];
    return { id, name: humanize(id), kind: kindOf(id, this.records), target: 'any', cooldown: 0, gcd: true, ...(r || {}) };
  }

  // ---------------------------------------------------------------- layout

  /** The profession of the local player: the key of the saved layout. */
  profession() { const me = this.g.roster?.get(this.g.myId); return me?.prof || DEFAULT_PROFESSION; }

  /** Load the saved layout of this player's profession, and fill the never-filled slots (never the touched ones). */
  refreshLayout(force = false) {
    const g = this.g, prof = this.profession();
    if (prof !== this.prof || force) {
      if (this.prof) saveLayout(g.myName, this.prof, this.layout);
      this.prof = prof;
      this.layout = loadLayout(g.myName, prof, undefined, styleOf(g.hud?.loadout));
      this.availKey = '';
    }
    const avail = this.available(), key = avail.join(',');
    if (key !== this.availKey) {
      this.availKey = key;
      const before = JSON.stringify(this.layout);
      const withRecords = Object.fromEntries(avail.map((id) => [id, this.record(id)]));
      this.layout = fillDefaults(this.layout, avail, withRecords, this.prof);
      if (JSON.stringify(this.layout) !== before) saveLayout(g.myName, this.prof, this.layout);
      this.book.dirty = true;
    }
  }

  setSlot(name, value) {
    this.layout[name] = value;
    saveLayout(this.g.myName, this.prof, this.layout);
    this.book.dirty = true;
    sfx.ui();
  }

  /** Put an action on a slot; if it is already on the bar, the two slots swap. */
  place(name, id) {
    const from = SLOT_NAMES.find((n) => this.layout[n] === id && n !== name);
    const prev = this.layout[name] ?? null;
    if (from) this.layout[from] = prev;
    this.setSlot(name, id);
  }

  // ---------------------------------------------------------------- using

  deny(slot, text) {
    if (slot) this.flash.set(`deny:${slot}`, performance.now() + 250);
    if (text) this.g.hud.toast(text, 'info', 1200);
    sfx.deny();
  }

  useSlot(name) {
    const id = this.layout[name];
    if (!id) { this.deny(name, `Slot ${name} is empty: open the action book (${comboLabel(this.g.controls.bindings.actionBook[0])}) and drag an action here`); return; }
    this.flash.set(`use:${name}`, performance.now() + 150);
    this.use(id, name);
  }

  readyIn(id) {
    const now = this.now();
    const r = Math.max(this.server.get(id) ?? 0, this.local.get(id) ?? 0);
    return Math.max(0, r - now);
  }
  gcdLeft() { return Math.max(0, this.gcdUntil - this.now()); }

  use(id, slot) {
    const g = this.g, t = g.targeting;
    if (id === 'basic.attack') return t.toggleAttack();
    const opt = AUTO_OPTIONS.find((o) => o.action === id);
    if (opt) return g.autoAttack.toggle(opt.key);
    if (id.startsWith('weapon.')) return g.soldier.select(id.slice(7));
    if (id.startsWith('item:')) {
      const inv = this.inventory();
      if (!inv?.useItem?.(id.slice(5))) this.deny(slot);
      return undefined;
    }
    if (id === 'basic.reload' && !this.server.has(id)) return g.soldier.reload();
    const rec = this.record(id);
    if (!this.server.has(id)) return this.deny(slot, `${rec.name} is not available`);
    const left = this.readyIn(id);
    if (left > 0.15) return this.deny(slot, `${rec.name} ready in ${left.toFixed(1)} s`);
    if (rec.gcd !== false && this.gcdLeft() > 0.15) return this.deny(slot);
    const msg = { t: 'action', id };
    const cur = t.current;
    if (rec.target === 'self') msg.target = `p${g.myId}`;
    else if (rec.target === 'enemy') {
      if (!g.target) return this.deny(slot, `${rec.name} needs a target (Tab or click)`);
      msg.target = g.target;
    } else if (rec.target === 'friendly') msg.target = cur || `p${g.myId}`;
    else if (rec.target === 'ground') msg.at = g.controls.groundPoint();
    else if (cur) msg.target = cur;
    g.net.send(msg);
    const now = this.now();
    if (rec.cooldown) this.local.set(id, now + rec.cooldown);
    if (rec.gcd !== false) this.gcdUntil = Math.max(this.gcdUntil, now + (this.serverGcd || C.gcd));
    return undefined;
  }

  // ---------------------------------------------------------------- messages

  onActions(msg) {
    this.server = new Map((msg.list || []).map((a) => [a.id, a.readyAt ?? 0]));
    this.charges = new Map((msg.list || []).filter((a) => a.n !== undefined).map((a) => [a.id, a.n]));
    for (const a of msg.list || []) {
      if (a && (a.name || a.kind || a.cooldown !== undefined) && !this.records[a.id]) this.records[a.id] = a;
    }
    this.local.clear();
    if (typeof msg.gcd === 'number') this.gcdUntil = msg.gcd; // match time the global cooldown ends
    this.refreshLayout();
  }

  onCast(msg) {
    if (msg.until === null || msg.until === undefined) { this.casting = null; return; }
    const now = this.now();
    this.casting = { id: msg.id, start: now, until: msg.until };
  }

  onAct(msg) {
    const rec = this.records[msg.id];
    if (!rec?.cast || msg.a === `p${this.g.myId}`) return;
    const now = this.now();
    this.casts.set(msg.a, { id: msg.id, start: now, until: now + rec.cast });
  }

  /** The cast bar to show on a target: { name, frac } or null. */
  castOf(targetId) {
    const c = this.casts.get(targetId);
    if (!c) return null;
    const now = this.now();
    if (now >= c.until) { this.casts.delete(targetId); return null; }
    return { name: this.record(c.id).name, frac: (now - c.start) / Math.max(0.01, c.until - c.start) };
  }

  // ---------------------------------------------------------------- DOM

  build() {
    const g = this.g, hud = document.getElementById('hud');
    this.root = h('div', 'ab-root');
    this.root.hidden = true;
    this.castEl = h('div', 'ab-cast');
    this.castEl.hidden = true;
    this.castFill = h('i');
    this.castText = h('span');
    this.castEl.append(this.castFill, this.castText);
    this.row = h('div', 'ab-row');
    this.atk = h('div', 'ab-atk');
    this.atkName = h('b');
    this.atkAmmo = h('span');
    this.atkState = h('em');
    this.atk.append(this.atkName, this.atkAmmo, this.atkState);
    this.atk.title = 'Auto-attack (click to toggle)';
    this.atk.onclick = () => g.targeting.toggleAttack();
    this.row.append(this.atk);
    for (const [i, name] of SLOT_NAMES.entries()) {
      if (i === 9) this.row.append(h('span', 'ab-gap'));
      this.row.append(this.slotEl(name));
    }
    // The permanent combat toggles: always there, not slots, one source of truth with the keys and the options screen.
    this.togglesEl = h('div', 'ab-toggles');
    this.toggleBtns = new Map();
    for (const t of COMBAT_TOGGLES) {
      const b = h('button', 'ab-toggle'), key = h('kbd'), label = h('b', null, t.label), state = h('em');
      b.type = 'button';
      b.dataset.toggle = t.id;
      b.append(key, label, state);
      b.onclick = () => { t.flip(g); sfx.ui(); b.blur(); };
      this.toggleBtns.set(t.id, { b, key, state, last: '' });
      this.togglesEl.append(b);
    }
    this.row.append(h('span', 'ab-gap'), this.togglesEl);
    this.tools = h('div', 'ab-tools');
    for (const [label, fn, tip] of [
      ['Actions', () => this.book.toggle(), 'Action book: drag actions onto the bar'],
      ['Perks', () => g.pperksPanel?.toggle(), 'Personal perks'],
      ['Log', () => g.combatText?.toggleLog(), 'Combat log'],
      ['Keys', () => g.keybindScreen?.toggle(), 'Key bindings'],
    ]) {
      const b = h('button', 'ghost small', label);
      b.title = tip;
      b.onclick = fn;
      this.tools.append(b);
    }
    this.root.append(this.castEl, this.row, this.tools);
    hud.append(this.root);
    this.book = new ActionBook(this);
    this.tip = h('div', 'ab-tip');
    this.tip.hidden = true;
    hud.append(this.tip);
    // An armed action follows the cursor hint until placed or cancelled.
    this.armedEl = h('div', 'ab-armed');
    this.armedEl.hidden = true;
    hud.append(this.armedEl);
    this.onMove = (e) => { if (this.armed) { this.armedEl.style.left = `${e.clientX + 12}px`; this.armedEl.style.top = `${e.clientY + 12}px`; } };
    this.onKey = (e) => { if (e.code === 'Escape' && this.armed) { this.arm(null); e.stopImmediatePropagation(); e.preventDefault(); } };
    window.addEventListener('mousemove', this.onMove);
    window.addEventListener('keydown', this.onKey, true);
  }

  slotEl(name) {
    const el = h('div', 'ab-slot');
    el.dataset.slot = name;
    const icon = h('b', 'ab-icon'), key = h('kbd'), cd = h('i', 'ab-cd'), gcd = h('i', 'ab-gcd'), text = h('span', 'ab-text'), sub = h('small', 'ab-sub'), badge = h('span', 'ab-badge');
    badge.hidden = true;
    badge.addEventListener('click', (e) => { e.stopPropagation(); this.badges.get(name)?.click?.(); });
    badge.addEventListener('mousedown', (e) => e.stopPropagation());
    el.append(icon, cd, gcd, key, text, sub, badge);
    el.draggable = true;
    el.addEventListener('dragstart', (e) => {
      if (!this.layout[name]) { e.preventDefault(); return; }
      this.dragging = { id: this.layout[name], from: name };
      e.dataTransfer.setData('text/plain', this.layout[name]);
      e.dataTransfer.effectAllowed = 'move';
      this.hideTip();
    });
    el.addEventListener('dragend', (e) => {
      // Dropped off the bar: take it off.
      if (this.dragging?.from === name && e.dataTransfer.dropEffect === 'none') this.setSlot(name, null);
      this.dragging = null;
    });
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', (e) => {
      e.preventDefault();
      el.classList.remove('over');
      const id = this.dragging?.id || e.dataTransfer.getData('text/plain');
      if (id) this.place(name, id);
      this.dragging = null;
    });
    el.addEventListener('click', () => {
      if (this.armed) { this.place(name, this.armed); this.arm(null); } else this.useSlot(name);
    });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.layout[name]) this.setSlot(name, null); });
    el.addEventListener('mouseenter', (e) => this.showTip(name, e));
    el.addEventListener('mousemove', (e) => this.moveTip(e));
    el.addEventListener('mouseleave', () => this.hideTip());
    this.slots.set(name, { el, icon, key, cd, gcd, text, sub, badge, last: '' });
    return el;
  }

  /** A small clickable badge a system attaches to an action: { text, tip?, click? } from `system.actionBadge(id)`. */
  badgeFor(id) {
    for (const sys of this.g.systems || []) { const b = sys.actionBadge?.(id); if (b) return b; }
    return null;
  }

  /** True when the bar shows a badge of this system (so it can skip its own fallback display). */
  hasBadge(sysId) {
    const sys = this.g.systems?.find((q) => q.id === sysId);
    return !!sys && SLOT_NAMES.some((n) => this.layout[n] && sys.actionBadge?.(this.layout[n]));
  }

  arm(id) {
    this.armed = id;
    this.armedEl.hidden = !id;
    this.armedEl.textContent = id ? `${this.record(id).name}: click a slot (Esc cancels)` : '';
    this.root.classList.toggle('arming', !!id);
  }

  tipText(id) {
    const r = this.record(id), left = [];
    if (r.cooldown) left.push(`${r.cooldown} s cooldown`);
    if (r.cast) left.push(`${r.cast} s cast`);
    if (r.range) left.push(`${r.range} m`);
    if (r.target && r.target !== 'any') left.push(`target: ${r.target}`);
    return { name: r.name, kind: KIND_NAME[r.kind] || r.kind, desc: r.desc || '', meta: left.join(' · ') };
  }

  showTip(slot, e) {
    const id = this.layout[slot];
    if (!id) { this.hideTip(); return; }
    const t = this.tipText(id);
    this.tip.replaceChildren(h('b', null, t.name), h('small', null, t.kind), ...(t.desc ? [h('p', null, t.desc)] : []), ...(t.meta ? [h('em', null, t.meta)] : []), h('small', 'ab-tip-hint', 'Drag to move · right-click to clear'));
    this.tip.hidden = false;
    this.moveTip(e);
  }
  moveTip(e) {
    if (this.tip.hidden) return;
    const r = this.tip.getBoundingClientRect();
    this.tip.style.left = `${Math.min(innerWidth - r.width - 8, Math.max(8, e.clientX - r.width / 2))}px`;
    this.tip.style.top = `${Math.max(8, e.clientY - r.height - 18)}px`;
  }
  hideTip() { this.tip.hidden = true; }

  // ---------------------------------------------------------------- per frame

  frame() {
    const g = this.g, show = g.mode === 'soldier';
    this.root.hidden = !show;
    if (!show) { this.book.hide(); return; }
    const now = this.now(), pnow = performance.now();
    const info = g.targeting.info;
    this.refreshLayout();
    const gcdLeft = this.gcdLeft(), gcdLen = this.serverGcd || C.gcd;
    for (const name of SLOT_NAMES) {
      const s = this.slots.get(name), id = this.layout[name];
      const label = comboLabel(g.controls.bindings[`slot.${name}`]?.[0]) || name;
      if (s.key.textContent !== label) s.key.textContent = label;
      if (!id) {
        if (s.last !== 'empty') { s.last = 'empty'; s.el.className = 'ab-slot empty'; s.icon.textContent = ''; s.text.textContent = ''; s.sub.textContent = ''; s.badge.hidden = true; this.badges.delete(name); s.cd.style.setProperty('--cd', 0); s.gcd.style.setProperty('--cd', 0); s.icon.style.cssText = ''; }
        continue;
      }
      const rec = this.record(id), usable = id.startsWith('item:') ? !!this.inventory()?.itemInfo?.(id.slice(5)) : (this.server.has(id) || id.startsWith('weapon.') || id === 'basic.attack' || id === 'basic.reload' || AUTO_OPTIONS.some((o) => o.action === id));
      let left = this.readyIn(id), total = rec.cooldown || 0, sub = '', charges = null;
      if (id.startsWith('item:')) {
        const ii = this.inventory()?.itemInfo?.(id.slice(5));
        if (ii) { left = ii.left; total = ii.total; charges = ii.charges; }
      }
      const useGcd = rec.gcd !== false && gcdLeft > 0 && !id.startsWith('weapon.') && !id.startsWith('item:') && id !== 'basic.attack' && !AUTO_OPTIONS.some((o) => o.action === id);
      const out = this.rangeTint(rec, info);
      const cls = ['ab-slot', usable ? '' : 'unavailable', left > 0.05 ? 'cooling' : '', out || '', id === 'basic.attack' && g.attackOn ? 'active' : '', AUTO_OPTIONS.some((o) => o.action === id && g.autoAttack?.[o.key]) ? 'active' : '', id === `weapon.${g.soldier.arsenal?.cur}` ? 'active' : '',
        (this.flash.get(`use:${name}`) ?? 0) > pnow ? 'used' : '', (this.flash.get(`deny:${name}`) ?? 0) > pnow ? 'denied' : '', this.casting?.id === id ? 'casting' : ''].filter(Boolean).join(' ');
      if (charges === null && this.charges.has(id)) charges = this.charges.get(id);
      sub = charges !== null ? `×${charges}` : id.startsWith('weapon.') ? ammoText(g.soldier.arsenal, id.slice(7)) : '';
      const bd = this.badgeFor(id);
      if (bd) this.badges.set(name, bd); else this.badges.delete(name);
      const sig = `${id}|${bd?.text ?? ''}|${cls}|${left > 0.05 ? Math.ceil(left * 10) : 0}|${Math.round((total ? Math.min(1, left / total) : 0) * 60)}|${useGcd ? Math.round(gcdLeft / gcdLen * 60) : 0}|${sub}`;
      if (sig === s.last) continue;
      s.last = sig;
      s.el.className = cls;
      s.icon.textContent = initials(rec.name);
      s.icon.style.cssText = `--kc:${KIND_COLOR[rec.kind] || '#c8d0d8'}`;
      s.text.textContent = left > 0.05 ? (left >= 10 ? String(Math.ceil(left)) : left.toFixed(1)) : '';
      s.sub.textContent = sub;
      s.badge.hidden = !bd;
      if (bd) { s.badge.textContent = bd.text; s.badge.title = bd.tip || ''; }
      s.cd.style.setProperty('--cd', total && left > 0 ? Math.min(1, left / total) : 0);
      s.gcd.style.setProperty('--cd', useGcd ? Math.min(1, gcdLeft / gcdLen) : 0);
    }
    this.frameToggles();
    this.frameAttack(info);
    this.frameCast(now);
    this.book.frame();
  }

  /** The permanent combat buttons: key label, on/off state. */
  frameToggles() {
    const g = this.g;
    for (const t of COMBAT_TOGGLES) {
      const v = this.toggleBtns.get(t.id), on = t.isOn(g), key = comboLabel(g.controls.bindings[t.cmd]?.[0]);
      const sig = `${on}|${key}`;
      if (sig === v.last) continue;
      v.last = sig;
      v.b.className = `ab-toggle${on ? ' on' : ''}`;
      v.b.setAttribute('aria-pressed', on ? 'true' : 'false');
      v.b.title = `${t.name}: ${on ? 'on' : 'off'}${key ? ` (${key})` : ''}. ${t.desc}`;
      v.key.textContent = key;
      v.state.textContent = on ? 'ON' : 'OFF';
    }
  }

  /** Tint classes for an action that needs a target in range. */
  rangeTint(rec, info) {
    if (!rec.range || !['enemy', 'friendly', 'any'].includes(rec.target)) return '';
    if (!info) return rec.target === 'enemy' ? 'notarget' : '';
    if (info.dist > rec.range) return 'far';
    if (rec.los !== false && !info.los) return 'blocked';
    return '';
  }

  frameAttack(info) {
    const g = this.g, a = g.soldier.arsenal, cur = a?.cur;
    const wc = WEAPON_COMBAT[cur], w = WEAPONS[cur];
    this.atkName.textContent = w?.name || '';
    if (a && cur) {
      const ammo = a.ammo[cur];
      this.atkAmmo.textContent = a.reloading === cur ? 'reloading…' : Number.isFinite(ammo) ? `${ammo}${w.mag ? ` / ${magSize(a, cur)}` : ''}` : '∞';
    }
    let state = 'idle';
    if (g.attackOn) state = !info ? 'waiting' : wc && (info.dist > wc.range || !info.los) ? 'paused' : 'attacking';
    this.atkState.textContent = state === 'idle' ? `${comboLabel(g.controls.bindings.attack[0])}: attack` : state;
    this.atk.className = `ab-atk ${state}`;
  }

  frameCast(now) {
    const c = this.casting;
    if (!c || now >= c.until) { this.casting = null; this.castEl.hidden = true; return; }
    this.castEl.hidden = false;
    this.castFill.style.width = `${Math.min(1, (now - c.start) / Math.max(0.01, c.until - c.start)) * 100}%`;
    this.castText.textContent = this.record(c.id).name;
  }

  dispose() {
    window.removeEventListener('mousemove', this.onMove);
    window.removeEventListener('keydown', this.onKey, true);
    this.book.dispose();
    for (const e of [this.root, this.tip, this.armedEl]) e.remove();
  }
}

function ammoText(a, id) {
  if (!a) return '';
  const w = WEAPONS[id], v = a.ammo?.[id];
  if (v === undefined) return '';
  return Number.isFinite(v) ? `${v}${w?.mag ? `/${magSize(a, id)}` : ''}` : '';
}

// ---------------------------------------------------------------- the action book

class ActionBook {
  constructor(bar) {
    this.bar = bar;
    this.dirty = true;
    this.el = h('div', 'ab-book sheet');
    this.el.hidden = true;
    document.getElementById('hud').append(this.el);
    this.key = '';
  }

  get isOpen() { return !this.el.hidden; }
  toggle() { if (this.el.hidden) this.show(); else this.hide(); }
  show() { this.el.hidden = false; this.key = ''; this.render(); }
  hide() { this.el.hidden = true; this.bar.arm(null); }
  dispose() { this.el.remove(); }

  frame() { if (!this.el.hidden && (this.dirty || this.key !== this.bar.availKey)) this.render(); }

  render() {
    const bar = this.bar;
    this.dirty = false;
    this.key = bar.availKey;
    const groups = {};
    for (const id of bar.available()) { const r = bar.record(id); (groups[r.group === 'profession' ? 'profession' : r.kind] ||= []).push(id); }
    this.el.replaceChildren();
    const head = h('header');
    head.append(h('h2', null, 'Action book'));
    const close = h('button', 'ghost small', 'Close');
    close.onclick = () => this.hide();
    head.append(close);
    this.el.append(head, h('p', 'ab-help', 'Drag an action onto a slot of the bar, or click it and then click a slot. Right-click a slot to clear it.'));
    const order = ['profession', 'weapon', 'program', 'utility', 'perk', 'gear', 'basic', 'select', 'item'];
    for (const kind of order) {
      const ids = groups[kind];
      if (!ids?.length) continue;
      const sec = h('section');
      sec.append(h('h3', null, KIND_NAME[kind]));
      for (const id of ids) {
        const r = bar.record(id), on = Object.values(bar.layout).includes(id);
        const row = h('div', `ab-entry${on ? ' on' : ''}${bar.armed === id ? ' armed' : ''}`);
        const ic = h('b', 'ab-icon', initials(r.name));
        ic.style.cssText = `--kc:${KIND_COLOR[r.kind] || '#c8d0d8'}`;
        const t = bar.tipText(id);
        row.append(ic, h('span', null, r.name), h('small', null, [t.meta, on ? `on ${SLOT_NAMES.find((n) => bar.layout[n] === id)}` : ''].filter(Boolean).join(' · ')));
        row.title = t.desc;
        row.draggable = true;
        row.addEventListener('dragstart', (e) => { bar.dragging = { id, from: null }; e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'copyMove'; });
        row.addEventListener('dragend', () => { bar.dragging = null; });
        row.addEventListener('click', () => { bar.arm(bar.armed === id ? null : id); this.render(); });
        sec.append(row);
      }
      this.el.append(sec);
    }
    if (!Object.keys(groups).length) this.el.append(h('p', 'ab-help', 'No actions yet.'));
  }
}
