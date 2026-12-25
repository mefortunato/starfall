// HUD layout (Track U, DESIGN §17.15): named regions instead of per-panel pixel offsets.
// The regions are containers inside #hud (hud-layout.css puts them on a grid); a panel is one element with a stable id
// registered in hud-layout-data.js. Panels stack by flow inside their region, so two cannot overlap, and a column
// that runs out of room folds its lowest-priority panel (hud-layout-logic.js decides, this file measures and applies).
// A new panel: add it to PANELS, then `placePanel(el, id)` (or give it a `sel` when it is in index.html). Never give a
// panel its own position, top, left, right, bottom or transform.
// The stylesheet (hud-layout.css) is imported by game.js.

import { HL, REGIONS, COLUMN_REGIONS, PANELS, BREAKS } from './hud-layout-data.js';
import { planColumn, placeFor, FULL, TITLE } from './hud-layout-logic.js';

const entries = new Map();      // id -> { id, def, el, region, h, titleH }
const regions = new Map();      // region name -> element
const placedFns = [];           // callbacks for newly placed panels (the movable windows, U.2)
let floatEl = null;
let layout = null, mode = 'soldier', ro = null, queued = false;

const schedule = () => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; relayout(); });
};

/** Builds the region containers inside #hud (once) and moves the panels that already exist in index.html. */
export function initHudLayout(hud = document.getElementById('hud')) {
  if (!hud) return;
  layout = hud.querySelector(':scope > #hud-layout');
  if (!layout) {
    layout = document.createElement('div');
    layout.id = 'hud-layout';
    for (const name of REGIONS) {
      const r = document.createElement('div');
      r.className = 'hl-region';
      r.dataset.hudRegion = name;
      for (const order of BREAKS[name] || []) {
        const br = document.createElement('i');
        br.className = 'hl-break';
        br.style.order = order;
        r.append(br);
      }
      layout.append(r);
    }
    floatEl = document.createElement('div'); // where windows the player moved stand (hud-windows.js); same box as the HUD
    floatEl.className = 'hl-float';
    layout.append(floatEl);
    hud.prepend(layout);
    addEventListener('resize', schedule);
    if (typeof ResizeObserver !== 'undefined') ro = new ResizeObserver((list) => onResize(list));
  }
  for (const r of layout.children) if (r.dataset.hudRegion) regions.set(r.dataset.hudRegion, r);
  for (const [id, def] of Object.entries(PANELS)) {
    if (!def.sel) continue;
    const el = document.querySelector(def.sel);
    if (el) placePanel(el, id);
  }
  schedule();
}

/** Puts a panel element into the region its id declares in PANELS. Calling it again for an id replaces the element. */
export function placePanel(el, id) {
  const def = PANELS[id];
  if (!def) throw new Error(`hud-layout: unknown panel "${id}" (declare it in hud-layout-data.js)`);
  if (!layout) initHudLayout();
  const old = entries.get(id);
  if (old && old.el !== el) ro?.unobserve(old.el);
  const ent = { id, def, el, region: null, h: 0, titleH: def.titleH ?? 0, floating: old?.floating ?? false };
  entries.set(id, ent);
  el.classList.add('hl-panel');
  el.dataset.hudPanel = id;
  put(ent);
  ro?.observe(el);
  for (const fn of placedFns) fn(ent);
  schedule();
  return el;
}

function put(ent) {
  const { region, order } = placeFor(ent.def, mode);
  ent.el.style.order = order;
  if (ent.floating && floatEl) { // moved by the player: stands in the float layer, out of its region's flow
    if (ent.el.parentElement !== floatEl) floatEl.append(ent.el);
    delete ent.el.dataset.hl;
    ent.region = 'float';
    return;
  }
  const host = regions.get(region);
  if (host && ent.el.parentElement !== host) host.append(ent.el);
  ent.region = region;
}

/** The game mode changed (soldier, commander ...): panels with a per-mode place move. */
export function setHudMode(next) {
  if (next === mode) return;
  mode = next;
  for (const ent of entries.values()) if (ent.def.modes) put(ent);
  schedule();
}

/** U.2: a panel leaves its region for the float layer (on) or goes back to its place in the region (off). */
export function floatPanel(id, on) {
  const ent = entries.get(id);
  if (!ent || ent.floating === !!on) return;
  ent.floating = !!on;
  put(ent);
  schedule();
}

/** U.2: calls fn for every panel placed from now on and for those already placed. */
export function onPanelPlaced(fn) {
  placedFns.push(fn);
  for (const ent of entries.values()) fn(ent);
}

/** U.2: boxes of the layout regions (top, left, centre, right, bottom), for windows that snap to region edges. */
export function regionRects() {
  const out = {};
  for (const [name, el] of regions) {
    const b = el.getBoundingClientRect();
    if (b.width && b.height) out[name] = { l: b.left, t: b.top, r: b.right, b: b.bottom };
  }
  return out;
}

/** Boxes of every panel by id, for the movable windows (U.2) and the overlap tool. */
export function panelRects() {
  const out = {};
  for (const [id, ent] of entries) {
    if (!ent.el.isConnected || ent.el.hidden) continue;
    const b = ent.el.getBoundingClientRect();
    if (b.width && b.height) out[id] = { region: ent.region, left: b.left, top: b.top, right: b.right, bottom: b.bottom };
  }
  return out;
}

function onResize(list) {
  for (const e of list) {
    const ent = entries.get(e.target.dataset.hudPanel);
    if (!ent || e.target.dataset.hl === 'hide') continue;
    const h = e.target.offsetHeight;
    if (!h) continue;
    if (e.target.dataset.hl === TITLE) ent.titleH = h; else ent.h = h;
  }
  schedule();
}

/** Measures the columns and folds what does not fit. */
export function relayout() {
  if (!layout) return;
  for (const name of COLUMN_REGIONS) {
    const host = regions.get(name);
    if (!host) continue;
    const items = [];
    for (const ent of entries.values()) {
      if (ent.region !== name || !ent.el.isConnected) continue;
      const st = ent.el.dataset.hl;
      if (ent.el.hidden) { delete ent.el.dataset.hl; continue; }
      if (st === 'hide') { // a hidden panel has no size: use the last full height
        if (ent.h) items.push({ id: ent.id, h: ent.h, priority: ent.def.priority, steps: ent.def.steps, titleH: ent.titleH, hideH: ent.el.offsetHeight, order: ent.def.order });
        continue;
      }
      if (!st || st === FULL) ent.h = ent.el.offsetHeight;
      if (!ent.h) continue;
      items.push({ id: ent.id, h: ent.h, priority: ent.def.priority, steps: ent.def.steps, titleH: ent.titleH, order: ent.def.order });
    }
    const plan = planColumn(items, host.clientHeight, HL.gap);
    for (const it of items) {
      const ent = entries.get(it.id), st = plan.get(it.id);
      if (st === FULL) delete ent.el.dataset.hl; else ent.el.dataset.hl = st;
    }
  }
}
