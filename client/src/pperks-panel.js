// Personal perks: the roguelike draft picker (K) (DESIGN §16.5, match half shared/game/systems/personal-perks.js).
// Fed by `pperks` messages { level, xp, next, owned, offer, queued, rerolls }. Shows the three offered cards (role,
// build and wild slots) with rarity frames, tag chips and a hint of what each builds on; keys 1/2/3 pick, R rerolls
// (when a token is left), K or Esc closes. Picking sends { t: 'pperk', pick }, rerolling { t: 'pperkReroll' }; the
// match answers with a new `pperks`. Offers queue: nothing is forced, and the picker opens by itself on the respawn
// screen while picks are waiting. A small XP strip above the action bar shows the level and a "perk ready" pip.
// A build summary (tags, keystones, cards) sits under the offer.

import './pperks-panel.css';
import { sfx } from './sfx.js';
import { comboLabel } from './keybinds.js';
import { placePanel } from './hud-layout.js';
import { CARDS_BY_ID, TAG_NAMES, ROLE_TAGS, PP } from '../../shared/game/personal-perks-data.js';
import { PROFESSIONS, DEFAULT_PROFESSION } from '../../shared/game/professions-data.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
};

const SLOT_NAMES = ['Role', 'Build', 'Wild'];
const KIND_NAMES = { role: 'Role', theme: 'Theme', combo: 'Combo', keystone: 'Keystone' };

/** Owned tag counts and stacks from a list of owned card ids (a stacked card repeats). */
export function buildSummary(owned = []) {
  const tags = {}, stacks = {}, keystones = [];
  for (const id of owned) {
    const c = CARDS_BY_ID[id];
    if (!c) continue;
    stacks[id] = (stacks[id] ?? 0) + 1;
    for (const t of c.tags) tags[t] = (tags[t] ?? 0) + 1;
    if (c.kind === 'keystone' && stacks[id] === 1) keystones.push(id);
  }
  return { tags, stacks, keystones };
}

/** One line on what a card builds on or needs, for the card's footer. */
export function comboHint(card, summary) {
  if (!card) return '';
  const rq = card.requires, bits = [];
  if (rq?.tags) for (const [t, n] of Object.entries(rq.tags)) bits.push(`${n} ${TAG_NAMES[t] ?? t}`);
  if (rq?.cards) for (const id of rq.cards) bits.push(CARDS_BY_ID[id]?.name ?? id);
  if (bits.length) return `Builds on ${bits.join(', ')}`;
  if (card.kind === 'keystone') return `Keystone ${summary.keystones.length + 1} of ${PP.keystoneCap}${card.excludes?.length ? ` · not with ${card.excludes.map((x) => CARDS_BY_ID[x]?.name ?? x).join(', ')}` : ''}`;
  const have = card.tags.filter((t) => summary.tags[t]).map((t) => `${TAG_NAMES[t]} ${summary.tags[t]}`);
  const stack = summary.stacks[card.id] ? ` · you have ${summary.stacks[card.id]} of ${card.maxStacks}` : card.maxStacks > 1 ? ` · stacks to ${card.maxStacks}` : '';
  return (have.length ? `You have ${have.join(', ')}` : 'A new direction') + stack;
}

export class PerksPanel {
  constructor(game) {
    this.g = game;
    this.state = { level: 1, xp: 0, next: PP.baseXp, owned: [], offer: [], queued: 0, rerolls: 0 };
    this.autoOpened = false;
    this.lastMode = null;
    this.back = h('div', 'pp-backdrop');
    this.back.hidden = true;
    this.panel = h('div', 'pp-panel sheet');
    this.back.append(this.panel);
    document.getElementById('hud').append(this.back);
    this.back.addEventListener('mousedown', (e) => { if (e.target === this.back) this.toggle(false); });
    this.onKey = (e) => this.key(e);
    window.addEventListener('keydown', this.onKey, true);
    // The XP strip: level, progress and a "perk ready" pip (click to open).
    this.strip = h('div', 'pp-strip');
    this.strip.hidden = true;
    this.stripLv = h('b', 'pp-strip-lv');
    this.stripBar = h('div', 'pp-strip-bar');
    this.stripFill = h('i');
    this.stripBar.append(this.stripFill);
    this.pip = h('span', 'pp-pip');
    this.strip.append(this.stripLv, this.stripBar, this.pip);
    this.strip.onclick = () => this.toggle();
    placePanel(this.strip, 'pperk-strip');
    this.renderStrip();
  }

  get isOpen() { return !this.back.hidden; }
  keyLabel() { return comboLabel(this.g.controls?.bindings?.perksPanel?.[0]) || 'K'; }

  toggle(on = this.back.hidden, auto = false) {
    if (on && this.g.mode !== 'soldier' && this.g.mode !== 'dead') return;
    this.back.hidden = !on;
    this.autoOpened = on && auto;
    if (on) { this.render(); if (!auto) sfx.ui(); }
  }

  /** Keys while the picker is open: 1/2/3 pick, R rerolls, Esc closes. Everything else goes on (Space still deploys). */
  key(e) {
    if (this.back.hidden || e.repeat) return;
    const n = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 }[e.code];
    let used = false;
    if (e.code === 'Escape') { this.toggle(false); used = true; }
    else if (n !== undefined && !e.ctrlKey && !e.altKey && !e.metaKey) { this.pick(n); used = true; }
    else if (e.code === 'KeyR' && !e.ctrlKey && !e.altKey && !e.metaKey) { this.reroll(); used = true; }
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  }

  onPerks(msg) {
    const { t, ...s } = msg;
    const was = this.state.queued;
    this.state = { ...this.state, ...s, owned: s.owned || this.state.owned, offer: s.offer || [] };
    if (this.state.queued > was && was === 0 && this.g.mode === 'soldier') this.g.hud?.toast?.(`Perk ready: press ${this.keyLabel()} to pick a card`, 'info', 2500);
    this.renderStrip();
    if (this.isOpen) this.render();
  }

  frame() {
    const mode = this.g.mode, show = mode === 'soldier' || mode === 'dead';
    if (this.strip.hidden === show) this.strip.hidden = !show;
    if (this.isOpen && !show) this.toggle(false);
    // The respawn screen: open the picker by itself while picks are waiting; close an auto-opened picker on deploy.
    if (mode !== this.lastMode) {
      if (mode === 'dead' && this.state.queued > 0 && !this.isOpen) this.toggle(true, true);
      else if (mode === 'soldier' && this.lastMode === 'dead' && this.autoOpened) this.toggle(false);
      this.lastMode = mode;
    }
  }

  pick(i) {
    const card = this.state.offer?.[i];
    if (!card || !(this.state.queued > 0)) return;
    this.g.net.send({ t: 'pperk', pick: i });
    sfx.buy?.() ?? sfx.ui();
    // Optimistic: hold the offer until the match answers so a double press does not pick twice.
    this.state = { ...this.state, offer: [], queued: this.state.queued - 1, owned: [...this.state.owned, card] };
    this.renderStrip();
    this.render();
    if (this.state.queued <= 0 && this.autoOpened) setTimeout(() => { if (this.state.queued <= 0 && this.autoOpened) this.toggle(false); }, 600);
  }

  reroll() {
    if (!(this.state.rerolls > 0) || !(this.state.queued > 0)) return;
    this.g.net.send({ t: 'pperkReroll' });
    sfx.ui();
  }

  renderStrip() {
    const s = this.state;
    this.stripLv.textContent = `Lv ${s.level}`;
    this.stripFill.style.width = `${s.next ? Math.min(100, (s.xp / s.next) * 100) : 100}%`;
    this.strip.title = s.next ? `Personal level ${s.level}: ${Math.round(s.xp)} / ${s.next} xp (${this.keyLabel()}: perks)` : `Personal level ${s.level} (top)`;
    const ready = s.queued > 0;
    this.strip.classList.toggle('ready', ready);
    this.pip.hidden = !ready;
    this.pip.textContent = ready ? `${s.queued > 1 ? `${s.queued} perks` : 'Perk'} ready (${this.keyLabel()})` : '';
  }

  card(id, i, summary) {
    const c = CARDS_BY_ID[id];
    const el = h('button', `pp-card r-${c?.rarity ?? 'common'} k-${c?.kind ?? 'role'}`);
    el.type = 'button';
    el.dataset.card = id;
    if (!c) { el.append(h('b', null, id)); return el; }
    const top = h('div', 'pp-card-top');
    top.append(h('span', 'pp-key', String(i + 1)), h('span', 'pp-slot', i === 1 && !Object.keys(summary.tags).length ? SLOT_NAMES[2] : SLOT_NAMES[i] ?? ''), h('span', 'pp-kind', c.rarity === 'rare' ? `Rare ${KIND_NAMES[c.kind].toLowerCase()}` : c.rarity === 'keystone' ? 'Keystone' : `Common ${KIND_NAMES[c.kind].toLowerCase()}`));
    const chips = h('div', 'pp-chips');
    for (const t of c.tags) chips.append(h('span', `pp-chip t-${t}${ROLE_TAGS.includes(t) ? ' role' : ''}${summary.tags[t] ? ' have' : ''}`, TAG_NAMES[t] ?? t));
    el.append(top, h('b', 'pp-card-name', c.name), chips, h('p', 'pp-card-desc', c.desc));
    if (c.action) el.append(h('span', 'pp-card-action', 'Adds an action'));
    el.append(h('small', 'pp-card-hint', comboHint(c, summary)));
    el.onclick = () => this.pick(i);
    return el;
  }

  render() {
    const s = this.state, p = this.panel, summary = buildSummary(s.owned);
    p.replaceChildren();
    const head = h('header');
    const role = (PROFESSIONS[this.g.roster?.get(this.g.myId)?.prof] ?? PROFESSIONS[DEFAULT_PROFESSION])?.role;
    head.append(h('h2', null, 'Personal perks'));
    const close = h('button', 'ghost small', `Close (${this.keyLabel()})`);
    close.onclick = () => this.toggle(false);
    head.append(close);
    p.append(head);

    const stat = h('div', 'pp-stat');
    const bar = h('div', 'pp-xp'), fill = h('i');
    fill.style.width = `${s.next ? Math.min(100, (s.xp / s.next) * 100) : 100}%`;
    bar.append(fill);
    stat.append(h('b', null, `Level ${s.level}`), bar, h('span', null, s.next ? `${Math.round(s.xp)} / ${s.next} xp` : 'top level'));
    stat.append(h('b', `pp-queue${s.queued > 0 ? ' has' : ''}`, s.queued > 0 ? `${s.queued} pick${s.queued === 1 ? '' : 's'} waiting` : `Next pick at level ${Math.min(PP.maxLevel, s.level + 1)}`));
    p.append(stat);

    const offer = h('div', 'pp-offer');
    if (s.queued > 0 && s.offer?.length) {
      s.offer.forEach((id, i) => offer.append(this.card(id, i, summary)));
    } else {
      offer.append(h('p', 'pp-empty', s.queued > 0 ? 'Drawing cards…' : 'No pick waiting. Earn XP from kills, assists, structure damage, healing, revives and alien kills; every level offers three cards.'));
    }
    p.append(offer);

    const tools = h('div', 'pp-tools');
    const rr = h('button', 'small pp-reroll', `Reroll (R) · ${s.rerolls} left`);
    rr.disabled = !(s.rerolls > 0 && s.queued > 0);
    rr.title = `Replace all three cards. One reroll every ${PP.rerollEvery} levels; unspent ones carry over.`;
    rr.onclick = () => this.reroll();
    tools.append(rr, h('span', 'pp-help', `Keys 1, 2, 3 pick · ${role ? `your role: ${TAG_NAMES[role]}` : ''} · perks last for this match`));
    p.append(tools);

    // The build so far.
    const build = h('section', 'pp-build');
    build.append(h('h3', null, `Your build (${s.owned.length} card${s.owned.length === 1 ? '' : 's'})`));
    const tagRow = h('div', 'pp-chips');
    const tags = Object.entries(summary.tags).sort((a, b) => b[1] - a[1]);
    if (!tags.length) tagRow.append(h('span', 'pp-help', 'No cards yet.'));
    for (const [t, n] of tags) tagRow.append(h('span', `pp-chip t-${t}${ROLE_TAGS.includes(t) ? ' role' : ''}`, `${TAG_NAMES[t] ?? t} ${n}`));
    build.append(tagRow);
    if (summary.keystones.length) build.append(h('p', 'pp-keys', `Keystones ${summary.keystones.length}/${PP.keystoneCap}: ${summary.keystones.map((id) => CARDS_BY_ID[id].name).join(', ')}`));
    const list = h('div', 'pp-owned');
    for (const [id, n] of Object.entries(summary.stacks)) {
      const c = CARDS_BY_ID[id];
      const row = h('span', `pp-own r-${c.rarity}`, n > 1 ? `${c.name} ×${n}` : c.name);
      row.title = c.desc;
      list.append(row);
    }
    build.append(list);
    p.append(build);
  }

  dispose() { window.removeEventListener('keydown', this.onKey, true); this.back.remove(); this.strip.remove(); }
}
