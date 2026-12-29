// Match browser (P5.4): the list of running matches (GET /api/matches, polled while the screen is open), join by id and a
// create form with the settings the server validates (server/lobby-data.js). Joining or creating hands a `lobby` message
// to the caller (main.js), which opens the socket; the server's answers (`joined`, `err`) come back through
// `lobbyError` / the pre-deploy screen. Names in a listing are text: always set with textContent.
//
// The top half is DOM-free (validation, row models, error texts, the list fetch) for node tests.

import { OPTIONS, OPTION_TITLES, SIZE, NAME_MAX, DEFAULT_SETTINGS, LOBBY_UI, LOBBY_ERRORS } from './lobby-data.js';
import { BUDGETS } from './armory.js';

// ---- pure

/** Checks the create form. Returns { ok, name, settings, errors: { field: text } }; settings are exactly what the server accepts. */
export function validateCreate(form = {}) {
  const errors = {};
  const name = typeof form.name === 'string' ? form.name.trim() : '';
  if (name.length > NAME_MAX) errors.name = LOBBY_UI.errors.name;
  const size = Number(form.size ?? DEFAULT_SETTINGS.size);
  if (!Number.isInteger(size) || size < SIZE.min || size > SIZE.max) errors.size = LOBBY_UI.errors.size;
  const settings = { size };
  for (const [key, options] of Object.entries(OPTIONS)) {
    const v = String(form[key] ?? DEFAULT_SETTINGS[key]);
    if (options.some(([id]) => id === v)) settings[key] = key === 'fields' ? Number(v) : v;
    else errors[key] = LOBBY_UI.errors.option;
  }
  return { ok: Object.keys(errors).length === 0, name, settings, errors };
}

/** What a listing row shows: { title, meta (array of short facts), state, joinable }. */
export function rowModel(row) {
  const s = row.settings || {};
  const budget = BUDGETS.find((b) => b.id === s.budget);
  const humanSeats = (Number(row.seats) || 0) + 2; // soldier seats plus both commander seats (server canJoin)
  const full = (Number(row.connected) || 0) >= humanSeats;
  const state = LOBBY_UI.states[row.state] || row.state || '';
  return {
    id: row.id,
    title: String(row.name ?? ''),
    state,
    full,
    joinable: !full && row.state !== 'ended',
    watchable: row.state !== 'ended',
    meta: [
      LOBBY_UI.sizeLabel(s.size ?? '?'), OPTIONS.map.find(([id]) => id === s.map)?.[1] ?? '', budget ? budget.label : String(s.budget ?? ''), `${s.fields ?? '?'} fields`,
      `${row.players ?? 0} ${row.players === 1 ? 'player' : 'players'}`, row.watching > 0 ? LOBBY_UI.watching(row.watching) : '', state,
    ].filter(Boolean),
  };
}

/** Text for a lobby `err` message: the server's own sentence when it sent one, else ours by code. */
export function errorText(msg) {
  if (msg && typeof msg.m === 'string' && msg.m) return msg.m.slice(0, 200);
  return LOBBY_ERRORS[msg?.code] || LOBBY_UI.generic;
}

/** GET /api/matches -> { ok, matches, max } or { ok: false }. */
export async function fetchMatches(fetchFn = (...a) => globalThis.fetch(...a)) {
  try {
    const r = await fetchFn('/api/matches');
    if (!r.ok) return { ok: false };
    const j = await r.json();
    return Array.isArray(j?.matches) ? { ok: true, matches: j.matches, max: j.max ?? null, online: j.online !== false } : { ok: false };
  } catch { return { ok: false }; }
}

// ---- screen

/**
 * Mounts the browser into `host`. Callbacks: onJoin(id), onWatch(id), onCreate({ name, settings }), onBack().
 * Returns { open(), close(), isOpen(), setBusy(bool), setStatus(text), refresh() }.
 */
export function mountLobby(host, { onJoin, onWatch, onCreate, onBack }) {
  host.className = 'lobby';
  host.hidden = true;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  const sheet = el('div', 'lob-sheet');
  const head = el('div', 'lob-head');
  const back = el('button', 'lob-back', 'Back'); back.type = 'button';
  head.append(el('h2', null, LOBBY_UI.title), back);
  const list = el('div', 'lob-list'); list.id = 'lobby-list';
  const status = el('p', 'status lob-status'); status.id = 'lobby-status';
  const createBox = el('form', 'lob-create'); createBox.id = 'lobby-create'; createBox.noValidate = true;
  sheet.append(head, list, el('p', 'lob-note', LOBBY_UI.watchTitle), status, createBox);
  host.append(sheet);

  const form = { ...DEFAULT_SETTINGS, name: '' };
  let timer = null, busy = false;

  // -- create form
  createBox.append(el('h3', null, 'Create a match'));
  const nameLabel = el('label', 'lob-field');
  nameLabel.append(el('span', null, LOBBY_UI.nameLabel));
  const nameIn = el('input'); nameIn.name = 'name'; nameIn.maxLength = NAME_MAX; nameIn.autocomplete = 'off'; nameIn.placeholder = 'Match';
  nameIn.oninput = () => { form.name = nameIn.value; };
  nameLabel.append(nameIn);
  createBox.append(nameLabel);

  const sizeLabel = el('label', 'lob-field');
  const sizeText = el('span'); const sizeIn = el('input'); sizeIn.type = 'range'; sizeIn.name = 'size'; sizeIn.min = SIZE.min; sizeIn.max = SIZE.max; sizeIn.step = 1; sizeIn.value = form.size;
  const sizeShow = () => { sizeText.textContent = `Team size ${LOBBY_UI.sizeLabel(form.size)}`; };
  sizeIn.oninput = () => { form.size = Number(sizeIn.value); sizeShow(); };
  sizeShow();
  sizeLabel.append(sizeText, sizeIn);
  createBox.append(sizeLabel);

  const groups = {};
  for (const [key, options] of Object.entries(OPTIONS)) {
    const g = el('div', 'lob-field'); g.dataset.key = key;
    g.append(el('span', null, OPTION_TITLES[key]));
    const box = el('div', 'opts'); box.id = `lob-${key}`;
    g.append(box); createBox.append(g);
    groups[key] = { box, options };
  }
  function renderOptions() {
    for (const [key, { box, options }] of Object.entries(groups)) {
      box.replaceChildren();
      for (const [id, label, sub] of options) {
        const b = el('button', `opt ${String(form[key]) === id ? 'on' : ''}`); b.type = 'button'; b.dataset.value = id;
        b.append(el('b', null, label), el('span', null, sub));
        b.onclick = () => { form[key] = id; renderOptions(); };
        box.append(b);
      }
    }
  }
  renderOptions();

  const err = el('p', 'status lob-form-err'); err.id = 'lobby-form-err';
  const go = el('button', 'lob-go', 'Create and join'); go.type = 'submit'; go.id = 'lobby-create-go';
  createBox.append(err, go);
  createBox.onsubmit = (e) => {
    e.preventDefault();
    if (busy) return;
    const v = validateCreate(form);
    err.textContent = v.ok ? '' : Object.values(v.errors)[0];
    if (!v.ok) return;
    onCreate({ name: v.name, settings: v.settings });
  };
  back.onclick = () => onBack();

  // -- list
  function renderList(rows) {
    list.replaceChildren();
    if (!rows.length) { list.append(el('p', 'lob-empty', LOBBY_UI.empty)); return; }
    for (const row of rows) {
      const m = rowModel(row);
      const r = el('div', 'lob-row'); r.dataset.id = m.id;
      const text = el('div', 'lob-text');
      text.append(el('b', null, m.title), el('small', null, m.meta.join(' · ')));
      const join = el('button', 'lob-join', m.full ? LOBBY_UI.fullText : 'Join'); join.type = 'button';
      join.disabled = busy || !m.joinable;
      join.onclick = () => onJoin(m.id);
      const watch = el('button', 'lob-watch ghost', LOBBY_UI.watch); watch.type = 'button';
      watch.title = LOBBY_UI.watchTitle;
      watch.disabled = busy || !m.watchable;
      watch.onclick = () => onWatch(m.id);
      r.append(text, watch, join);
      list.append(r);
    }
  }
  let lastRows = [];
  async function refresh() {
    const r = await fetchMatches();
    if (host.hidden) return;
    if (!r.ok) { status.textContent = LOBBY_UI.offline; return; }
    if (status.textContent === LOBBY_UI.offline) status.textContent = '';
    lastRows = r.matches;
    renderList(lastRows);
  }
  function applyBusy() {
    go.disabled = busy;
    for (const b of list.querySelectorAll('button')) b.disabled = busy || b.textContent === LOBBY_UI.fullText;
  }

  return {
    open() { host.hidden = false; status.textContent = ''; err.textContent = ''; refresh(); clearInterval(timer); timer = setInterval(refresh, LOBBY_UI.pollMs); },
    close() { host.hidden = true; clearInterval(timer); timer = null; },
    isOpen: () => !host.hidden,
    setBusy(b) { busy = b; applyBusy(); },
    setStatus(text) { status.textContent = text || ''; },
    refresh,
  };
}
