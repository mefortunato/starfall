// Personal perks panel (K): level, xp, unspent points and the perk lines with their ranks, fed by `pperks`
// messages (docs/contracts/combat.md, C.3). Buying sends `{ t: 'pperk', id }`; the match answers with a new
// `pperks`. The catalogue (lines and ranks) comes from shared/game/personal-perks-data.js once it exists; it is
// read defensively because that file is written by another work package.

import { sfx } from './sfx.js';

const h = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const dataModules = import.meta.glob('../../shared/game/personal-perks-data.js', { eager: true });

const LINE_IDS = ['breacher', 'marksman', 'medic', 'vanguard'];
const title = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

/** Turn whatever the data module exports into [{ id, name, desc, perks: [{ id, name, desc, cost, kind }] }]. */
export function normalizeCatalog(ns) {
  const lineOf = (id, v) => {
    const list = Array.isArray(v) ? v : v.perks || v.ranks || v.nodes || v.list || [];
    const perks = list.map((p, i) => (typeof p === 'string' ? { id: p } : p)).filter(Boolean).map((p, i) => ({
      id: p.id || `${id}.${i + 1}`, name: p.name || title(String(p.id || i + 1).split('.').pop()), desc: p.desc || p.blurb || '', cost: p.cost ?? p.points ?? 1,
      kind: p.kind || p.type || (p.action ? 'unlocks action' : 'passive'), rank: p.rank ?? i + 1,
    }));
    return { id, name: (!Array.isArray(v) && v.name) || title(id), desc: (!Array.isArray(v) && (v.desc || v.blurb)) || '', perks };
  };
  for (const m of Object.values(ns || {})) {
    for (const v of [m.LINES, m.PERK_LINES, m.PPERK_LINES, m.PERSONAL_PERKS, m.default, ...Object.values(m)]) {
      if (v && typeof v === 'object' && !Array.isArray(v) && LINE_IDS.some((k) => k in v)) return LINE_IDS.filter((k) => k in v).map((k) => lineOf(k, v[k]));
      if (Array.isArray(v) && v.length && v.every((l) => l && typeof l === 'object' && l.id && (l.perks || l.ranks))) return v.map((l) => lineOf(l.id, l));
    }
  }
  return [];
}

export class PerksPanel {
  constructor(game) {
    this.g = game;
    this.state = { level: 1, xp: 0, next: 0, points: 0, owned: [] };
    this.lines = normalizeCatalog(dataModules);
    this.back = h('div', 'pp-backdrop');
    this.back.hidden = true;
    this.panel = h('div', 'pp-panel sheet');
    this.back.append(this.panel);
    document.getElementById('hud').append(this.back);
    this.back.addEventListener('mousedown', (e) => { if (e.target === this.back) this.toggle(false); });
    this.onKey = (e) => { if (!this.back.hidden && e.code === 'Escape') { this.toggle(false); e.preventDefault(); e.stopImmediatePropagation(); } };
    window.addEventListener('keydown', this.onKey, true);
    // A small badge on the bar tools shows unspent points.
    this.badge = h('div', 'pp-badge');
    this.badge.hidden = true;
    this.badge.title = 'Unspent personal perk points (K)';
    this.badge.onclick = () => this.toggle();
    document.getElementById('hud').append(this.badge);
  }

  setCatalog(lines) { this.lines = lines; this.render(); }

  get isOpen() { return !this.back.hidden; }

  toggle(on = this.back.hidden) {
    if (on && this.g.mode !== 'soldier' && this.g.mode !== 'dead') return;
    this.back.hidden = !on;
    if (on) { this.render(); sfx.ui(); }
  }

  onPerks(msg) {
    const { t, ...s } = msg;
    this.state = { ...this.state, ...s, owned: s.owned || this.state.owned };
    this.badge.hidden = !(this.state.points > 0) || this.g.mode !== 'soldier';
    this.badge.textContent = `Perk points: ${this.state.points} (K)`;
    if (this.isOpen) this.render();
  }

  frame() {
    const show = this.state.points > 0 && this.g.mode === 'soldier';
    if (this.badge.hidden === show) this.badge.hidden = !show;
    if (this.isOpen && this.g.mode !== 'soldier' && this.g.mode !== 'dead') this.toggle(false);
  }

  buy(id) {
    this.g.net.send({ t: 'pperk', id });
    sfx.ui();
  }

  render() {
    const s = this.state, owned = new Set(s.owned || []);
    const p = this.panel;
    p.replaceChildren();
    const head = h('header');
    head.append(h('h2', null, 'Personal perks'));
    const close = h('button', 'ghost small', 'Close (K)');
    close.onclick = () => this.toggle(false);
    head.append(close);
    p.append(head);
    const stat = h('div', 'pp-stat');
    stat.append(h('b', null, `Level ${s.level}`));
    const bar = h('div', 'pp-xp'), fill = h('i');
    fill.style.width = `${s.next ? Math.min(100, (s.xp / s.next) * 100) : 0}%`;
    bar.append(fill);
    stat.append(bar, h('span', null, s.next ? `${Math.round(s.xp)} / ${s.next} xp` : `${Math.round(s.xp)} xp`), h('b', `pp-points${s.points > 0 ? ' has' : ''}`, `${s.points} point${s.points === 1 ? '' : 's'} to spend`));
    p.append(stat, h('p', 'pp-help', 'Earn xp from kills, assists, structure damage, healing and alien kills. Perks last for this match.'));
    if (!this.lines.length) {
      p.append(h('p', 'pp-help', owned.size ? `Owned: ${[...owned].join(', ')}` : 'No perks owned yet.'));
      return;
    }
    const cols = h('div', 'pp-cols');
    for (const line of this.lines) {
      const col = h('section', `pp-line pp-${line.id}`);
      col.append(h('h3', null, line.name), ...(line.desc ? [h('small', null, line.desc)] : []));
      for (const perk of line.perks) {
        const has = owned.has(perk.id), can = !has && s.points >= perk.cost;
        const row = h('div', `pp-perk${has ? ' owned' : can ? ' can' : ''}`);
        const name = h('div', 'pp-name');
        name.append(h('b', null, perk.name));
        if (perk.kind) name.append(h('em', null, perk.kind));
        row.append(h('span', 'pp-rank', has ? '✓' : String(perk.rank)), name);
        if (!has) {
          const b = h('button', 'small', can ? `Buy (${perk.cost})` : `Needs ${perk.cost}`);
          b.disabled = !can;
          b.onclick = () => this.buy(perk.id);
          row.append(b);
        }
        if (perk.desc) row.append(h('small', null, perk.desc));
        col.append(row);
      }
      cols.append(col);
    }
    p.append(cols);
  }

  dispose() { window.removeEventListener('keydown', this.onKey, true); this.back.remove(); this.badge.remove(); }
}
