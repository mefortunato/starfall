// Workshop screen logic (P6.3), DOM-free so node tests can run it. The client holds no workshop rules: it picks items, sends
// the request body to /api/workshop/preview (debounced) and shows what the server says; confirming sends the real action and
// shows the stash from the response. Everything a rule decides (cost, what is possible, errors) is the server's answer.

import { getBase, getTier, getTrait } from '../../shared/game/items.js';
import { itemLabel } from './item-label.js';
import {
  MODES, MODE_INFO, WORKSHOP_PATH, CATALYST_FAMILIES, CATALYST_NAMES, STASH_SLOTS, CATALYST_CAP, PREVIEW_DEBOUNCE_MS, RATE_RETRY_MIN_MS, WORKSHOP_TEXT as T,
} from './workshop-data.js';

// ---- text helpers

export const familyName = (f) => CATALYST_NAMES[f] || (f ? f[0].toUpperCase() + f.slice(1) : '');
const num = (n) => String(Number(Number(n).toFixed(3)));
const roll2 = (r) => Number(r).toFixed(2);
const list = (xs) => xs.join(', ');

/** "Precision 2, Bulwark 1" for a { family: n } map ('' when empty). */
export function amountsText(map) {
  return list(Object.entries(map || {}).filter(([, n]) => n > 0).map(([f, n]) => `${familyName(f)} ${n}`));
}

/** One trait of an item for display: { id, name, family, familyName, roll }. Unknown ids keep their id as the name. */
export function traitInfo(t) {
  const def = getTrait(t.id);
  return { id: t.id, name: def?.name || String(t.id), family: def?.family || null, familyName: def ? familyName(def.family) : '', roll: t.roll, drawback: Boolean(def?.drawback) };
}
export const traitText = (t) => { const i = traitInfo(t); return `${i.name} ${roll2(i.roll)}`; };

/** The server's error sentence, or ours by status. */
export function errorMessage(res) {
  if (res?.json && typeof res.json.error === 'string' && res.json.error) return res.json.error;
  if (res?.status === 0) return T.network;
  if (res?.status === 429) return T.rate(res.retryAfter || 1);
  return T.failed;
}

// ---- stash models

/** Catalyst chips: [{ family, name, n, cap, full }] in display order (families the stash reports, then the rest of the list). */
export function catalystModel(stash) {
  const have = stash?.catalysts || {};
  const cap = stash?.catalystCap ?? CATALYST_CAP;
  const order = [...CATALYST_FAMILIES, ...Object.keys(have).filter((f) => !CATALYST_FAMILIES.includes(f))];
  return order.filter((f) => f in have || CATALYST_FAMILIES.includes(f)).map((f) => ({ family: f, name: familyName(f), n: have[f] ?? 0, cap, full: (have[f] ?? 0) >= cap }));
}

/** An item card: { uid, item, name, tierName, tier, color, rating, kind, traits: [{ text, family, ... }] }. */
export function cardModel(item) {
  const l = itemLabel(item, 0);
  return {
    uid: String(item.uid), item, name: l.name, tierName: l.tierName, tier: l.tier, color: l.color, rating: l.rating, kind: l.kind,
    traits: (item.traits || []).map((t) => ({ ...traitInfo(t), text: traitText(t) })),
  };
}

/**
 * The stash grid: `cap` cells, items first (stash order), then empty places. A cell is { empty: true } or
 * { card, slot (the pick slot it fills or null), locked }. `locked` is a Set of uids the server refused as in a running match
 * (an item may also carry `locked: true`).
 */
export function gridModel(stash, sel, locked = new Set()) {
  const cap = stash?.cap ?? STASH_SLOTS;
  const items = (Array.isArray(stash?.items) ? stash.items : []).filter((it) => getBase(it.base));
  const bySlot = new Map(Object.entries(sel?.picks || {}).map(([slot, uid]) => [uid, slot]));
  const cells = items.map((it) => ({ card: cardModel(it), slot: bySlot.get(it.uid) ?? null, locked: Boolean(it.locked) || locked.has(it.uid) }));
  while (cells.length < cap) cells.push({ empty: true });
  return { cap, count: items.length, cells };
}

// ---- selection

export function newSelection(mode = 'merge') { return { mode, picks: {}, trait: null, keep: [], family: null }; }
const slotsOf = (mode) => MODE_INFO[mode].slots.map(([id]) => id);

/** Toggle an item: remove it when picked, else fill the first empty slot (the last slot is replaced when all are full). */
export function pickItem(sel, uid) {
  const slots = slotsOf(sel.mode);
  const had = Object.entries(sel.picks).find(([, u]) => u === uid);
  const picks = { ...sel.picks };
  if (had) delete picks[had[0]];
  else picks[slots.find((s) => !picks[s]) ?? slots[slots.length - 1]] = uid;
  return { ...sel, picks, trait: null, keep: [], family: null };
}
export function clearSlot(sel, slot) {
  const picks = { ...sel.picks }; delete picks[slot];
  return { ...sel, picks, trait: null, keep: [], family: null };
}
/** Drop picks that left the stash; drop a trait choice the item no longer has. */
export function pruneSelection(sel, stash) {
  const have = new Set((stash?.items || []).map((it) => it.uid));
  const picks = Object.fromEntries(Object.entries(sel.picks).filter(([, u]) => have.has(u)));
  const out = { ...sel, picks };
  if (Object.keys(picks).length !== Object.keys(sel.picks).length) return { ...out, trait: null, keep: [], family: null };
  const t = traitChoices(out, stash);
  if (out.trait && !t.some((x) => x.id === out.trait)) out.trait = null;
  return out;
}
export const setTrait = (sel, id) => ({ ...sel, trait: sel.trait === id ? null : id });
export const toggleKeep = (sel, id) => ({ ...sel, keep: sel.keep.includes(id) ? sel.keep.filter((k) => k !== id) : [...sel.keep, id] });
export const setFamily = (sel, f) => ({ ...sel, family: sel.family === f ? null : f, keep: sel.keep });
export const setMode = (sel, mode) => (MODES.includes(mode) ? newSelection(mode) : sel);

export function itemOf(stash, uid) { return (stash?.items || []).find((it) => it.uid === uid) || null; }

/** Traits that can be chosen in this mode: the donor's (fuse) or the item's (reroll). */
export function traitChoices(sel, stash) {
  const uid = sel.mode === 'fuse' ? sel.picks.donor : sel.mode === 'reroll' ? sel.picks.item : null;
  const it = uid ? itemOf(stash, uid) : null;
  return it ? it.traits.map(traitInfo) : [];
}

/** The request body for the picks so far, or null while something is still missing. `keepCount` is the number of traits to keep, as the last preview said (null when none is needed). */
export function requestBody(sel, keepCount = null) {
  const p = sel.picks;
  if (sel.mode === 'merge') {
    if (!p.a || !p.b) return null;
    const body = { a: p.a, b: p.b };
    if (sel.family) body.family = sel.family;
    if (sel.keep.length && keepCount && sel.keep.length === keepCount) body.keep = [...sel.keep]; // a partial list would only earn a bad_keep
    return body;
  }
  if (sel.mode === 'fuse') return p.target && p.donor && sel.trait ? { target: p.target, donor: p.donor, trait: sel.trait } : null;
  if (sel.mode === 'reroll') return p.item && sel.trait ? { item: p.item, trait: sel.trait } : null;
  return p.item ? { item: p.item } : null;
}

// ---- preview and result text

const namesOf = (stash, uids) => (uids || []).map((u) => { const it = itemOf(stash, u); return it ? itemLabel(it, 0).name : 'item'; });

/**
 * What the preview panel shows for a server preview: { lines: [text], cost: text, spend: text, affordable: bool|null, problem: text|'' }.
 * Random parts show as ranges or lists, exactly as the server gave them.
 */
export function previewModel(mode, data, stash) {
  if (!data) return null;
  const lines = [];
  if (mode === 'merge') {
    lines.push(`Result: tier ${data.tier} ${getTier(data.tier)?.name || ''}, ${data.slots} trait slot${data.slots === 1 ? '' : 's'}`.replace(/ ,/, ','));
    if (data.traits?.length) lines.push(`Traits: ${list(data.traits.map(traitText))}`);
    if (data.needsKeep) lines.push(T.keepPick(data.keepCount));
    if (data.add) lines.push(`Plus one random trait: ${data.add.possible.length} possible, roll ${roll2(data.add.roll.min)} to ${roll2(data.add.roll.max)}`);
    else if (!data.needsKeep) lines.push('No free slot: no random trait is added');
  } else if (mode === 'fuse') {
    if (data.moved) lines.push(`Moves ${traitText(data.moved)} onto the target`);
    if (data.traits?.length) lines.push(`Target traits after: ${list(data.traits.map(traitText))}`);
  } else if (mode === 'reroll') {
    lines.push(`Now: roll ${roll2(data.roll)}, value ${num(data.value)}`);
    lines.push(`New roll lands anywhere from ${num(data.range.min)} to ${num(data.range.max)}`);
  } else if (mode === 'salvage') {
    const fams = data.gain?.families || [];
    lines.push(`Gives ${data.gain?.n ?? 1} catalyst of ${fams.length > 1 ? 'one of' : ''} ${list(fams.map(familyName))}${fams.length > 1 ? ' (random)' : ''}`.replace(/ {2,}/g, ' '));
  }
  const used = namesOf(stash, data.consumes);
  if (used.length) lines.push(`Uses up: ${list(used)}`);
  const cost = amountsText(data.cost) || 'free';
  const missing = data.missing ? amountsText(data.missing) : '';
  return {
    lines, cost: `Cost: ${cost}`, spend: data.spend && amountsText(data.spend) !== amountsText(data.cost) ? `Pays with: ${amountsText(data.spend)}` : '',
    affordable: data.affordable ?? null, problem: data.affordable === false ? T.notAffordable(missing || 'catalysts') : '',
  };
}

/** The one-line result of a finished action, from the server response and the choices made (`ctx.trait`: the rerolled trait id). */
export function resultLine(mode, resp, ctx = {}) {
  const nameOf = (it) => (it ? itemLabel(it, 0).name : 'item');
  if (mode === 'merge') {
    const r = resp.result;
    const add = resp.added ? ` and a new trait: ${traitText(resp.added)}` : '';
    return `Merge: ${nameOf(r)} is now tier ${r?.tier} ${getTier(r?.tier)?.name || ''}${add}`.replace(/ {2,}/g, ' ');
  }
  if (mode === 'fuse') {
    const donorTrait = resp.result?.traits?.[resp.result.traits.length - 1];
    return `Fuse: ${donorTrait ? traitText(donorTrait) : 'a trait'} moved onto ${nameOf(resp.result)}`;
  }
  if (mode === 'reroll') {
    const i = ctx.trait ? traitInfo({ id: ctx.trait, roll: resp.after }) : null;
    const name = i ? `${i.name} (${i.familyName})` : 'Trait';
    return `Reroll: ${name} ${roll2(resp.before)} → ${roll2(resp.after)}`;
  }
  const g = resp.gain || {};
  const now = resp.stash?.catalysts?.[g.family];
  return `Salvage: +1 ${familyName(g.family)} catalyst${now !== undefined ? ` (now ${now})` : ''}`;
}

// ---- controller

/**
 * The screen's state machine. `api` = { stash(): Promise<{ ok, stash, error }>, post(path, body): Promise<{ ok, status, json, retryAfter }> }
 * (the account controller). `onChange(state)` is called after every change. Timers are injectable for tests.
 * state also holds keepCount / keepOptions (the merge's keep choice, from the preview that asked for it).
 * state: { loaded, error, stash, sel, preview: { status: 'idle'|'loading'|'ok'|'error', data, model, error }, busy, result, locked: Set }
 */
export function createWorkshopController({ api, onChange = () => {}, schedule = (f, ms) => setTimeout(f, ms), cancel = (t) => clearTimeout(t), debounceMs = PREVIEW_DEBOUNCE_MS }) {
  const state = {
    loaded: false, error: '', stash: null, sel: newSelection('merge'), preview: { status: 'idle', data: null, model: null, error: '' },
    busy: false, result: '', locked: new Set(), keepCount: null, keepOptions: [],
  };
  let timer = null, serial = 0;
  const emit = () => onChange(state);
  const setPreview = (p) => { state.preview = { status: 'idle', data: null, model: null, error: '', ...p }; };

  async function load() {
    state.error = '';
    const r = await api.stash();
    if (!r.ok) { state.error = r.error || T.loadFailed; emit(); return false; }
    state.stash = r.stash; state.loaded = true;
    state.sel = pruneSelection(state.sel, state.stash);
    emit();
    schedulePreview();
    return true;
  }

  function schedulePreview(ms = debounceMs) {
    serial++;
    if (timer) { cancel(timer); timer = null; }
    const body = requestBody(state.sel, state.keepCount);
    if (!body) { setPreview({}); emit(); return; }
    setPreview({ status: 'loading', data: state.preview.data && state.preview.data.action === state.sel.mode ? state.preview.data : null });
    emit();
    timer = schedule(() => { timer = null; previewNow(); }, ms);
  }

  async function previewNow() {
    const mine = ++serial;
    const body = requestBody(state.sel, state.keepCount);
    if (!body) { setPreview({}); emit(); return; }
    const mode = state.sel.mode;
    const res = await api.post(WORKSHOP_PATH.preview, { action: mode, ...body });
    if (mine !== serial) return; // the picks changed while this was out
    if (res.ok && res.json?.ok) {
      if (res.json.needsKeep && res.json.keepCount) { state.keepCount = res.json.keepCount; state.keepOptions = res.json.traits || []; } // once a keep list is sent, `traits` holds only the kept ones: keep the full choice
      setPreview({ status: 'ok', data: res.json, model: previewModel(mode, res.json, state.stash) });
    } else if (res.status === 429) {
      const wait = Math.max(RATE_RETRY_MIN_MS, (res.retryAfter || 1) * 1000);
      setPreview({ status: 'error', error: T.rate(Math.ceil(wait / 1000)) });
      emit();
      if (timer) cancel(timer);
      timer = schedule(() => { timer = null; schedulePreview(0); }, wait);
      return;
    } else {
      setPreview({ status: 'error', error: errorMessage(res), code: res.json?.code });
      if (res.status === 409 && res.json?.code === 'locked') await markLocked(mine);
    }
    emit();
  }

  /** The server does not say which of two items is locked: ask about each pick alone (a salvage preview checks locks first). */
  async function markLocked(mine) {
    const uids = Object.values(state.sel.picks);
    for (const uid of uids) {
      const r = await api.post(WORKSHOP_PATH.preview, { action: 'salvage', item: uid });
      if (mine !== undefined && mine !== serial) return;
      if (r.status === 409 && r.json?.code === 'locked') state.locked.add(uid);
    }
  }

  const change = (sel, resetKeep = true) => { state.sel = sel; state.result = ''; if (resetKeep) { state.keepCount = null; state.keepOptions = []; } schedulePreview(); };
  const selectMode = (mode) => { if (state.busy) return; state.preview = { status: 'idle', data: null, model: null, error: '' }; change(setMode(state.sel, mode)); };
  const pick = (uid) => {
    if (state.busy) return;
    if (state.locked.has(uid) || itemOf(state.stash, uid)?.locked) { state.preview = { status: 'error', data: null, model: null, error: T.lockedNote }; emit(); return; }
    state.preview = { ...state.preview, data: null, model: null }; change(pickItem(state.sel, uid));
  };
  const clear = (slot) => { if (!state.busy) { state.preview = { status: 'idle', data: null, model: null, error: '' }; change(clearSlot(state.sel, slot)); } };
  const chooseTrait = (id) => { if (!state.busy) change(setTrait(state.sel, id), false); };
  const chooseKeep = (id) => { if (!state.busy) change(toggleKeep(state.sel, id), false); };
  const chooseFamily = (f) => { if (!state.busy) change(setFamily(state.sel, f)); };

  /** True when Confirm may be pressed. */
  const canConfirm = () => !state.busy && state.preview.status === 'ok' && state.preview.data?.affordable === true && !state.preview.data?.needsKeep;

  async function confirm() {
    if (!canConfirm()) return { ok: false };
    const mode = state.sel.mode, body = requestBody(state.sel, state.keepCount);
    if (!body) return { ok: false };
    serial++; if (timer) { cancel(timer); timer = null; }
    state.busy = true; state.result = ''; emit();
    const res = await api.post(WORKSHOP_PATH.action(mode), body);
    state.busy = false;
    if (res.ok && res.json?.ok) {
      state.stash = res.json.stash;
      state.result = resultLine(mode, res.json, { trait: state.sel.trait });
      state.sel = pruneSelection(state.sel, state.stash); state.keepCount = null; state.keepOptions = [];
      if (mode === 'merge' || mode === 'salvage' || mode === 'fuse') state.sel = { ...state.sel, keep: [], family: null };
      setPreview({});
      emit();
      schedulePreview();
      return { ok: true, resp: res.json };
    }
    setPreview({ status: 'error', error: errorMessage(res), code: res.json?.code });
    if (res.status === 409 && res.json?.code === 'locked') await markLocked();
    emit();
    return { ok: false, res };
  }

  return { state, load, selectMode, pick, clear, chooseTrait, chooseKeep, chooseFamily, confirm, canConfirm, previewNow, schedulePreview };
}
