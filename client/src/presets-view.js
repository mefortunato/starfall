// Loadout presets on the pre-deploy screen (P5.5): up to PRESET_LABELS.length buttons ("Last used", ...) that select the items of a
// loadout the account brought before. The list comes from GET /api/stash (`presets`, newest first). Items that left the stash or
// are locked in a running match are skipped, and so is whatever would break the budget (the server checks again at join).
// Guests and servers without a database have no presets, so no buttons.

import { PREDEPLOY } from './lobby-data.js';
import { bringModel } from './predeploy.js';

/** Buttons for the stash's presets: [{ label, uids, skipped, title }]; presets with nothing usable are left out. */
export function presetButtons(stash, budget) {
  if (!(budget > 0) || !Array.isArray(stash?.presets)) return [];
  const items = new Map((Array.isArray(stash.items) ? stash.items : []).map((it) => [it.uid, it]));
  const out = [];
  for (const [i, p] of stash.presets.slice(0, PREDEPLOY.presetLabels.length).entries()) {
    const wanted = Array.isArray(p?.uids) ? p.uids.filter((u) => typeof u === 'string') : [];
    const uids = [];
    for (const u of wanted) {
      const it = items.get(u);
      if (!it || it.locked === true || uids.includes(u)) continue;
      if (bringModel(stash, budget, [...uids, u]).error) continue; // over budget, a second relic or too many items: leave it out
      uids.push(u);
    }
    if (!uids.length) continue;
    const skipped = wanted.length - uids.length;
    out.push({ label: PREDEPLOY.presetLabels[i], uids, skipped, title: PREDEPLOY.presetTitle(uids.length, skipped) });
  }
  return out;
}

/** Renders the preset row into `box`; `onPick(uids)` replaces the current choice. Does nothing without usable presets. */
export function renderPresets(box, stash, budget, onPick) {
  const buttons = presetButtons(stash, budget);
  if (!buttons.length) return null;
  const row = document.createElement('div');
  row.className = 'pd-presets'; row.id = 'predeploy-presets';
  for (const b of buttons) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'ghost pd-preset'; btn.textContent = `${b.label} (${b.uids.length})`; btn.title = b.title;
    btn.onclick = () => onPick([...b.uids]);
    row.append(btn);
  }
  box.append(row);
  return row;
}
