// Race x profession pairing, as the menu picker and the in-match profession panel show it (DESIGN §17.8). The effects
// are always plain numbers straight from shared/game/synergies-data.js; nothing here knows a number. Pure model
// (`pairingModel`) plus a small DOM renderer, so the text is testable without a browser.

import { describeSynergy } from '../../shared/game/synergies.js';

export const TIER_LABEL = { core: 'Natural fit', niche: 'Specialist', neutral: 'Balanced' };
export const TIER_HINT = {
  core: "Always on, about +10% in this profession's job.",
  niche: 'One signature trick, strong when you play to it.',
  neutral: 'Small flat bonus, no trick, no cost.',
};

/** What to show for a pairing (or a description from welcome.sys.professions.syn): { tier, tierLabel, name, lines, warn } or null. */
export function pairingModel(raceOrDesc, prof) {
  const d = raceOrDesc && typeof raceOrDesc === 'object' ? raceOrDesc : describeSynergy(raceOrDesc, prof);
  if (!d) return null;
  const lines = [d.text];
  if (d.trick) lines.push(`Trick: ${d.trick}.`);
  if (d.cost && !d.text.includes(d.cost)) lines.push(`Cost: ${d.cost}`);
  return { tier: d.tier, tierLabel: TIER_LABEL[d.tier] || d.tier, hint: TIER_HINT[d.tier] || '', name: d.name, lines, warn: d.mismatch ? d.warn : null };
}

/** Fill `el` (cleared first) with the pairing; hides it when there is none. */
export function renderPairing(el, model) {
  el.replaceChildren();
  el.hidden = !model;
  if (!model) return;
  el.dataset.tier = model.tier;
  const head = document.createElement('div');
  head.className = 'pair-head';
  const label = document.createElement('span');
  label.className = 'pair-label';
  label.textContent = 'Pairing';
  const name = document.createElement('b');
  name.textContent = model.name;
  const badge = document.createElement('i');
  badge.className = 'pair-badge';
  badge.textContent = model.tierLabel;
  badge.title = model.hint;
  head.append(label, name, badge);
  el.append(head);
  for (const l of model.lines) {
    const p = document.createElement('p');
    p.className = 'pair-text';
    p.textContent = l;
    el.append(p);
  }
  if (model.warn) {
    const w = document.createElement('p');
    w.className = 'pair-warn';
    w.textContent = `Warning: ${model.warn}`;
    el.append(w);
  }
}
