// Profession selection on the menu (soldier seat): a card grid grouped by role. Everything shown comes from
// shared/game/professions-data.js (name, role, blurb, passive stats, signature action names).

import { professionIcon } from './prof-icons-data.js';
import { PROFESSIONS, PROFESSION_IDS, DEFAULT_PROFESSION, ROLES, ACTION_BY_ID } from '../../shared/game/professions-data.js';

export const ROLE_LABEL = { tank: 'Tank', healer: 'Healer', support: 'Support', damage: 'Damage', pet: 'Summoner' };
export const ROLE_COLOR = { tank: '#6ab8ff', healer: '#5dffc8', support: '#ffe08a', damage: '#ff6a5a', pet: '#d69aff' };

const pct = (v) => `${v >= 1 ? '+' : '-'}${Math.round(Math.abs(v - 1) * 100)}%`;
const STAT_TEXT = {
  maxHp: (v) => `+${v} HP`,
  def: (v) => `${v >= 0 ? '+' : ''}${v} defence`,
  dmgTaken: (v) => `${pct(v)} damage taken`,
  speed: (v) => `${pct(v)} speed`,
  heal: (v) => `${pct(v)} healing`,
  regen: (v) => `${pct(v)} regen`,
  ar: (v) => `${pct(v)} aim`,
  crit: (v) => `+${Math.round(v * 100)}% crit`,
};

/** Short passive summary of a profession, e.g. "+35 HP · -10% damage taken · +2 defence". */
export function statSummary(p) {
  const out = [];
  for (const [k, v] of Object.entries(p.stats || {})) if (STAT_TEXT[k]) out.push(STAT_TEXT[k](v));
  if (p.attack?.close) out.push(`+${Math.round((p.attack.close.dmgMul - 1) * 100)}% damage under ${p.attack.close.range} m`);
  if (p.attack?.far) out.push(`+${Math.round((p.attack.far.dmgMul - 1) * 100)}% damage and aim over ${p.attack.far.range} m`);
  return out.join(' · ') || 'No passives';
}

/** The card text: the group heading already says the role, so a leading "Summoner: " is dropped from the blurb. */
export const cardBlurb = (p) => p.blurb.replace(/^[A-Za-z]+: /, (m) => (m.slice(0, -2).toLowerCase() === (ROLE_LABEL[p.role] || '').toLowerCase() ? '' : m)).replace(/^./, (c) => c.toUpperCase());

export const actionNames = (p) => p.actions.map((id) => ACTION_BY_ID[id]?.name || id);

export function createProfessionPicker(container, initial) {
  let current = PROFESSIONS[initial] ? initial : DEFAULT_PROFESSION;
  const buttons = new Map();
  const onChange = [];

  const head = document.createElement('h4');
  head.textContent = 'Profession';
  const groups = document.createElement('div');
  groups.className = 'prof-groups';
  container.replaceChildren(head, groups);

  for (const role of ROLES) {
    const ids = PROFESSION_IDS.filter((id) => PROFESSIONS[id].role === role);
    if (!ids.length) continue;
    const g = document.createElement('div');
    g.className = 'prof-group';
    g.style.setProperty('--rc', ROLE_COLOR[role]);
    g.style.setProperty('--n', String(ids.length)); // the menu lays the groups out in columns, one per card
    const label = document.createElement('div');
    label.className = 'prof-role';
    label.textContent = ROLE_LABEL[role];
    const grid = document.createElement('div');
    grid.className = 'prof-cards';
    for (const id of ids) {
      const p = PROFESSIONS[id];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'prof-card';
      b.dataset.prof = id;
      b.innerHTML = '<b></b><span class="pb"></span><span class="ps"></span><span class="pa"></span>';
      b.querySelector('b').innerHTML = professionIcon(id); b.querySelector('b').append(p.name);
      b.querySelector('.pb').textContent = cardBlurb(p);
      b.querySelector('.ps').textContent = statSummary(p);
      b.querySelector('.pa').textContent = `Actions: ${actionNames(p).join(', ')}`;
      b.addEventListener('click', () => select(id));
      grid.append(b);
      buttons.set(id, b);
    }
    g.append(label, grid);
    groups.append(g);
  }

  function select(id) {
    if (!PROFESSIONS[id]) return;
    current = id;
    for (const [k, b] of buttons) { b.classList.toggle('on', k === id); b.setAttribute('aria-pressed', k === id ? 'true' : 'false'); }
    for (const f of onChange) f(id);
  }
  select(current);

  return {
    get profession() { return current; },
    select,
    onChange: (f) => onChange.push(f),
    show(on) { container.hidden = !on; },
  };
}
