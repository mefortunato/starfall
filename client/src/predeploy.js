// Pre-deploy screen (P5.4): shown after the server accepted us into a lobby match and before we take a seat. It shows the
// match, its gear budget and, for a signed-in player, the stash (GET /api/stash) with the choice of gear to bring (P5.3):
// toggle items up to the match's budget (soldier gear and commander modules each count against it), see the budget used, and
// Deploy sends the ordinary `join` with `bring: [stash uids]`. The server checks all of it again. Leave sends `lobby leave`.

import { PREDEPLOY, OPTIONS, OPTION_TITLES } from './lobby-data.js';
import { BUDGETS } from './armory.js';
import { getBase, getTier } from '../../shared/game/items.js';
import { bringError } from '../../shared/game/systems/draft.js';
import { DRAFT } from '../../shared/game/draft-data.js';
import { loadoutRating } from '../../shared/game/items.js';
import { itemLabel } from './item-label.js';
import { renderPresets } from './presets-view.js';

const BRING_KEY = 'starfall.bring'; // the last chosen stash uids (a convenience: only still-valid ones are preselected)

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

/**
 * What the bring-gear list shows. stash: GET /api/stash body; budget: the match's gear rating per player (0 = none, Infinity = no
 * limit); selected: stash uids. Returns { fresh, max, count, rows: [{ uid, label, module, on, locked }], used: { gear, modules },
 * budget, error }. A row is `locked` when picking it would break a rule (it cannot be turned on); `error` is why the current
 * choice would be refused ('' when fine).
 */
export function bringModel(stash, budget, selected = []) {
  const items = (Array.isArray(stash?.items) ? stash.items : []).filter((it) => getBase(it.base));
  const chosen = new Set(selected);
  const asBring = (list) => list.map((it) => ({ suid: it.uid, base: it.base, tier: it.tier, traits: it.traits }));
  const on = items.filter((it) => chosen.has(it.uid));
  const isModule = (it) => getBase(it.base).kind === 'module';
  const rows = items.map((it) => ({
    uid: String(it.uid), label: itemLabel(it, 2), module: isModule(it), on: chosen.has(it.uid),
    locked: !chosen.has(it.uid) && (it.locked === true || bringError(asBring([...on, it]), budget) !== null), // it.locked: in a running match (P5.5)
  }));
  return {
    fresh: !(budget > 0), max: DRAFT.bring.maxItems, count: on.length, rows, budget,
    used: { gear: loadoutRating(on.filter((it) => !isModule(it))), modules: loadoutRating(on.filter(isModule)) },
    error: on.length ? bringError(asBring(on), budget) ?? '' : '',
  };
}

/** The uids to preselect: the last choice, kept only while it still fits the stash and the budget. */
export function remembered(stash, budget, store = globalThis.localStorage) {
  let ids = [];
  try { ids = JSON.parse(store?.getItem(BRING_KEY) || '[]'); } catch { /* none */ }
  if (!Array.isArray(ids)) return [];
  const have = new Set((stash?.items || []).filter((it) => it.locked !== true).map((it) => it.uid));
  const keep = ids.filter((id) => typeof id === 'string' && have.has(id));
  return bringModel(stash, budget, keep).error ? [] : keep;
}

// ---- screen

/** Mounts the screen into `host`. Returns { show(row, { account }), hide(), isOpen() }. */
export function mountPredeploy(host, { onDeploy, onLeave }) {
  let chosen = []; // stash uids toggled on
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
    chosen = [];
    deploy.onclick = () => { deploy.disabled = true; onDeploy([...chosen]); };
    leave.onclick = () => onLeave();
    actions.append(deploy, leave);
    sheet.append(actions);
    host.append(sheet);

    if (!account?.state().username) { stashBox.append(el('p', 'pd-note', PREDEPLOY.stashGuest)); return; }
    const res = await account.stash();
    if (mine !== serial) return; // a newer screen replaced this one
    if (!res.ok) { stashBox.append(el('p', 'status', res.error || PREDEPLOY.stashError)); return; }
    const m = stashModel(res.stash);
    stashBox.append(el('p', 'pd-count', m.cap ? `${m.count} of ${m.cap} items` : `${m.count} items`));
    if (!m.items.length) stashBox.append(el('p', 'pd-note', PREDEPLOY.stashEmpty));
    if (m.items.length) renderBring(stashBox, res.stash, budget.value);
    if (m.catalysts.length) stashBox.append(el('p', 'pd-note', `${PREDEPLOY.catalystsTitle}: ${m.catalysts.map(([f, n]) => `${f} ${n}`).join(', ')}`));
  }
  /** The gear choice: toggle buttons per stash item, a budget readout and the reason a choice is refused. */
  function renderBring(box, stash, budget) {
    const first = remembered(stash, budget);
    chosen = first;
    if (!(budget > 0)) { box.append(el('p', 'pd-note', PREDEPLOY.bringFresh)); return; }
    box.append(el('p', 'pd-note', PREDEPLOY.bringNote));
    const meter = el('p', 'pd-meter'); meter.id = 'predeploy-meter';
    const err = el('p', 'status pd-err'); err.id = 'predeploy-err';
    const list = el('div', 'pd-bring'); list.id = 'predeploy-bring';
    box.append(meter, err);
    // P5.5: the last brought loadouts; picking one replaces the choice (draw() below shows it and the budget).
    renderPresets(box, stash, budget, (uids) => { chosen = uids; try { localStorage.setItem(BRING_KEY, JSON.stringify(chosen)); } catch { /* private mode */ } draw(); });
    box.append(list);
    const draw = () => {
      const m = bringModel(stash, budget, chosen);
      meter.textContent = PREDEPLOY.meter(m.used, budget, m.count, m.max);
      err.textContent = m.error;
      list.replaceChildren();
      for (const r of m.rows) {
        const b = el('button', `pd-item${r.on ? ' on' : ''}`); b.type = 'button';
        b.dataset.uid = r.uid; b.setAttribute('aria-pressed', r.on ? 'true' : 'false');
        b.disabled = r.locked || (!r.on && m.count >= m.max);
        b.style.setProperty('--tier', r.label.color);
        b.append(el('b', null, r.label.name), el('span', null, `${r.label.tierName} · rating ${r.label.rating}${r.module ? ' · module' : ''}`));
        if (r.label.lines[0]) b.append(el('small', null, r.label.lines[0]));
        b.onclick = () => {
          chosen = r.on ? chosen.filter((x) => x !== r.uid) : [...chosen, r.uid];
          try { localStorage.setItem(BRING_KEY, JSON.stringify(chosen)); } catch { /* private mode */ }
          draw();
        };
        list.append(b);
      }
    };
    draw();
  }
  /** The server refused the gear (lobby err `bring`): say why on this screen and let the player change the choice. */
  function refused(text) {
    const err = host.querySelector('#predeploy-err');
    if (err) err.textContent = text;
    else host.querySelector('.pd-stash')?.append(el('p', 'status', text));
    const deploy = host.querySelector('#predeploy-deploy');
    if (deploy) deploy.disabled = false;
  }
  return { show, refused, hide() { serial++; host.hidden = true; host.replaceChildren(); }, isOpen: () => !host.hidden };
}
