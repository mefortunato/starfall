// Pre-deploy screen (P5.4): shown after the server accepted us into a lobby match and before we take a seat. It shows the
// match, its gear budget and, for a signed-in player, the stash (read only: GET /api/stash). Choosing gear to bring is
// the draft work package (P5.3); this is its placeholder. Deploy sends the ordinary `join`; Leave sends `lobby leave`.

import { PREDEPLOY, OPTIONS, OPTION_TITLES } from './lobby-data.js';
import { BUDGETS } from './armory.js';
import { getBase, getTier } from '../../shared/game/items.js';

// ---- pure

/** The budget line for a listing row's settings. */
export function budgetModel(settings) {
  const b = BUDGETS.find((x) => x.id === settings?.budget) || BUDGETS[1];
  return { id: b.id, label: b.label, value: b.value, text: PREDEPLOY.budgetLine(b.label, b.value) };
}

/** Short facts about the match for the screen: [[title, value]]. */
export function settingsModel(settings = {}) {
  const out = [['Team size', `${settings.size ?? '?'} v ${settings.size ?? '?'}`]];
  for (const key of Object.keys(OPTIONS)) {
    const o = OPTIONS[key].find(([id]) => id === String(settings[key]));
    out.push([OPTION_TITLES[key], o ? o[1] : String(settings[key] ?? '?')]);
  }
  return out;
}

/** The read-only stash view: { cap, count, items: [{ uid, name, tier }], catalysts: [[family, n]] }. */
export function stashModel(stash) {
  const items = (Array.isArray(stash?.items) ? stash.items : []).map((it) => ({
    uid: String(it.uid), name: getBase(it.base)?.name || String(it.base), tier: getTier(it.tier)?.name || `Tier ${it.tier}`,
  }));
  const catalysts = Object.entries(stash?.catalysts || {}).filter(([, n]) => n > 0);
  return { cap: stash?.cap ?? null, count: items.length, items, catalysts };
}

// ---- screen

/** Mounts the screen into `host`. Returns { show(row, { account }), hide(), isOpen() }. */
export function mountPredeploy(host, { onDeploy, onLeave }) {
  host.className = 'predeploy';
  host.hidden = true;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  let serial = 0;

  async function show(row, { account } = {}) {
    const mine = ++serial;
    host.replaceChildren();
    host.hidden = false;
    const sheet = el('div', 'lob-sheet');
    sheet.append(el('h2', null, `${PREDEPLOY.title}: ${row?.name ?? ''}`));
    const budget = budgetModel(row?.settings);
    sheet.append(el('p', 'pd-budget', budget.text));
    const facts = el('dl', 'pd-facts');
    for (const [k, v] of settingsModel(row?.settings)) facts.append(el('dt', null, k), el('dd', null, v));
    sheet.append(facts);

    const stashBox = el('div', 'pd-stash'); stashBox.id = 'predeploy-stash';
    stashBox.append(el('h3', null, PREDEPLOY.stashTitle));
    sheet.append(stashBox);
    const actions = el('div', 'pd-actions');
    const deploy = el('button', 'lob-go', PREDEPLOY.deploy); deploy.type = 'button'; deploy.id = 'predeploy-deploy';
    const leave = el('button', 'ghost', PREDEPLOY.leave); leave.type = 'button'; leave.id = 'predeploy-leave';
    deploy.onclick = () => { deploy.disabled = true; onDeploy(); };
    leave.onclick = () => onLeave();
    actions.append(deploy, leave);
    sheet.append(actions);
    host.append(sheet);

    if (!account?.state().username) { stashBox.append(el('p', 'pd-note', PREDEPLOY.stashGuest)); return; }
    stashBox.append(el('p', 'pd-note', PREDEPLOY.stashNote));
    const res = await account.stash();
    if (mine !== serial) return; // a newer screen replaced this one
    if (!res.ok) { stashBox.append(el('p', 'status', res.error || PREDEPLOY.stashError)); return; }
    const m = stashModel(res.stash);
    stashBox.append(el('p', 'pd-count', m.cap ? `${m.count} of ${m.cap} items` : `${m.count} items`));
    if (!m.items.length) stashBox.append(el('p', 'pd-note', PREDEPLOY.stashEmpty));
    const ul = el('ul', 'pd-items');
    for (const it of m.items) ul.append(el('li', null, `${it.name} (${it.tier})`));
    stashBox.append(ul);
    if (m.catalysts.length) stashBox.append(el('p', 'pd-note', `${PREDEPLOY.catalystsTitle}: ${m.catalysts.map(([f, n]) => `${f} ${n}`).join(', ')}`));
  }
  return { show, hide() { serial++; host.hidden = true; host.replaceChildren(); }, isOpen: () => !host.hidden };
}
