// Movable HUD windows (Track U.2, DESIGN §17.15): drag the optional panels (combat log, team window, Control Fields list,
// chat, kill feed) by their title bar; they snap to other windows, region edges and the viewport edges, stay inside the
// screen and clear of the bottom row, and remember where they stand per viewport class (localStorage `starfall.hudlayout`).
// A moved window leaves its region (hud-layout.js floatPanel) and the region re-flows what is left. Holding Alt turns
// snapping off; Esc cancels a drag; on touch screens windows move only after "Unlock layout" (Controls screen).
// Which panels move and every number: hud-layout-data.js (`movable`) and hud-windows-data.js; the maths: hud-windows-logic.js.
// Windows are independent (no groups): snapping only decides where a window lands on release.

import { SNAP, WINDOWS, LAYOUT_KEY, TOUCH, TEXT } from './hud-windows-data.js';
import * as L from './hud-windows-logic.js';
import { onPanelPlaced, floatPanel, panelRects, regionRects } from './hud-layout.js';

const wins = new Map();            // id -> { id, el, wdef, floating, w, h }
let store = null, cls = 'desktop', hudEl = null, drag = null, inited = false, unlocked = false, relock = 0, ro = null, queued = 0;
const guideEls = [];

const coarse = () => !!globalThis.matchMedia?.('(pointer: coarse)').matches;
const vw = () => globalThis.innerWidth, vh = () => globalThis.innerHeight;
const pad = () => (cls === 'desktop' ? SNAP.edgePad : SNAP.edgePadPhone);
const bounds = () => L.boundsOf(vw(), vh(), pad());
const canMove = () => !coarse() || unlocked;
const toRect = (b) => ({ l: b.left, t: b.top, r: b.right, b: b.bottom });

function loadStore() {
  try { return L.sanitizeStore(globalThis.localStorage?.getItem(LAYOUT_KEY)); } catch { return L.sanitizeStore(null); }
}
function saveStore() {
  try { globalThis.localStorage?.setItem(LAYOUT_KEY, JSON.stringify(store)); } catch { /* private mode */ }
}
const entryOf = (id) => store.classes[cls]?.[id] || null;
function setEntry(id, entry) { store = L.withEntry(store, cls, id, entry && L.sanitizeEntry(entry)); saveStore(); }

/** Called by the layout for every placed panel: makes the movable ones windows. */
function decorate(ent) {
  if (!ent.def.movable) return;
  const wdef = WINDOWS[ent.id];
  if (!wdef) return;
  const old = wins.get(ent.id);
  if (old?.el === ent.el) return;
  if (old) ro?.unobserve(old.el);
  const win = { id: ent.id, el: ent.el, wdef, floating: false, w: undefined, h: undefined };
  wins.set(ent.id, win);
  const el = ent.el;
  el.classList.add('hw-win');
  el.dataset.hw = ent.id;
  el.dataset.hwTitle = wdef.title;
  el.addEventListener('pointerdown', (e) => onDown(e, win));
  el.addEventListener('dblclick', (e) => { if (wdef.fold && inHandle(e, win) && canMove()) { e.preventDefault(); toggleFold(win); } });
  if (wdef.resize) {
    const grip = document.createElement('div');
    grip.className = 'hw-resize';
    grip.title = TEXT.resize;
    grip.addEventListener('pointerdown', (e) => onDown(e, win, 'size'));
    el.append(grip);
  }
  if (wdef.foldBtn) {
    const head = el.querySelector(wdef.handle);
    if (head) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ghost small hw-fold';
      b.textContent = '-';
      b.title = TEXT.fold;
      b.addEventListener('click', () => toggleFold(win));
      head.insertBefore(b, head.lastElementChild);
    }
  }
  ro?.observe(el);
  restore(win);
}

function inHandle(e, win) {
  const el = win.el;
  if (win.wdef.handle === 'self') return e.target === el;
  const h = e.target.closest?.(win.wdef.handle);
  return !!h && el.contains(h) && !e.target.closest('button, input, a, textarea, select');
}

// ------------------------------------------------------------------ applying a saved entry

function clearPlace(el) { for (const p of ['left', 'right', 'top', 'bottom']) el.style[p] = ''; }
function setPos(el, l, t) { el.style.left = `${l}px`; el.style.top = `${t}px`; el.style.right = 'auto'; el.style.bottom = 'auto'; }
function applyAnchor(win, a) {
  const s = win.el.style;
  s.left = a.ax === 'l' ? `${a.ox}px` : 'auto';
  s.right = a.ax === 'r' ? `${a.ox}px` : 'auto';
  s.top = a.ay === 't' ? `${a.oy}px` : 'auto';
  s.bottom = a.ay === 'b' ? `${a.oy}px` : 'auto';
}
function applySize(win, w, h) {
  const r = win.wdef.resize, el = win.el;
  win.w = w; win.h = h;
  if (!r) return;
  el.style.width = w ? `${w}px` : '';
  if (r.heightEl) { // the window's height follows a child (the chat log); CSS reads --hw-h
    if (h) { el.style.setProperty('--hw-h', `${h}px`); el.dataset.hwH = '1'; } else { el.style.removeProperty('--hw-h'); delete el.dataset.hwH; }
  } else el.style.height = h ? `${h}px` : '';
}
function setFloating(win, on) {
  win.floating = on;
  if (on) win.el.dataset.hwFloating = '1'; else delete win.el.dataset.hwFloating;
  floatPanel(win.id, on);
  queueFit(); // the region re-flowed
}
function setFold(win, on) {
  if (on) win.el.dataset.hwFold = '1'; else delete win.el.dataset.hwFold;
  const b = win.el.querySelector('.hw-fold');
  if (b) { b.textContent = on ? '+' : '-'; b.title = on ? TEXT.unfold : TEXT.fold; }
}

/** Puts a window where the saved layout of the current viewport class says (or back in its region). */
function restore(win) {
  const e = entryOf(win.id);
  setFold(win, !!e?.fold && !!win.wdef.fold);
  if (e?.ax) {
    const r = win.wdef.resize;
    applySize(win, r ? (e.w ?? r.defW) : undefined, r ? (e.h ?? r.defH ?? undefined) : undefined);
    setFloating(win, true);
    applyAnchor(win, e);
    queueFit();
  } else {
    setFloating(win, false);
    clearPlace(win.el);
    applySize(win, undefined, undefined);
  }
}

function toggleFold(win) {
  const on = !win.el.dataset.hwFold;
  setFold(win, on);
  const e = { ...(entryOf(win.id) || {}) };
  if (on) e.fold = 1; else delete e.fold;
  setEntry(win.id, e);
  queueFit();
}

// ------------------------------------------------------------------ keeping windows on screen

function queueFit() {
  if (queued) return;
  queued = requestAnimationFrame(() => { queued = 0; refit(); });
}

/** Viewport or class changed, or the layout re-flowed: load the class's layout, then keep every floating window on screen and clear of other panels. Not saved: a bigger screen brings the saved place back. */
function refit() {
  if (drag) return; // endDrag fits again
  const next = L.viewportClass(vw(), vh(), coarse());
  if (next !== cls) { cls = next; for (const win of wins.values()) restore(win); }
  for (const win of wins.values()) if (win.floating) fitOne(win);
}

function fitOne(win) {
  const b = win.el.getBoundingClientRect();
  if (!b.width || !b.height) return;
  const r0 = toRect(b);
  const obstacles = others(win.id).map(({ l, t, r, b: bt }) => ({ l, t, r, b: bt }));
  const r = L.resolveOverlap(L.clampRect(r0, bounds()), obstacles, bounds(), SNAP.gap);
  if (Math.abs(r.l - r0.l) < 0.5 && Math.abs(r.t - r0.t) < 0.5) return;
  applyAnchor(win, L.toAnchor(r, vw(), vh()));
}

// ------------------------------------------------------------------ dragging

function guideLayer() { return hudEl?.querySelector('.hl-float') || hudEl; }
function drawGuides(res) {
  const layer = guideLayer();
  if (!layer) return;
  const items = [];
  for (const g of res?.guides || []) items.push({ cls: 'hw-guide', ...(g.axis === 'x' ? { l: g.pos, t: g.from, w: 0, h: g.to - g.from } : { l: g.from, t: g.pos, w: g.to - g.from, h: 0 }) });
  for (const t of res?.targets || []) items.push({ cls: 'hw-target', l: t.l, t: t.t, w: t.r - t.l, h: t.b - t.t });
  while (guideEls.length < items.length) { const d = document.createElement('div'); guideEls.push(d); }
  guideEls.forEach((d, i) => {
    const it = items[i];
    if (!it) { d.remove(); return; }
    d.className = it.cls;
    d.style.cssText = `left:${it.l}px;top:${it.t}px;width:${it.w}px;height:${it.h}px`;
    if (d.parentElement !== layer) layer.append(d);
  });
}

function onDown(e, win, kind = 'move') {
  if (drag || e.button > 0 || !canMove()) return;
  if (kind === 'move' && !inHandle(e, win)) return;
  e.preventDefault();
  e.stopPropagation();
  drag = { win, kind, x0: e.clientX, y0: e.clientY, active: false, rect0: toRect(win.el.getBoundingClientRect()), pid: e.pointerId };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onCancel);
  addEventListener('keydown', onKey, true);
}

function startDrag() {
  const { win, rect0 } = drag;
  drag.active = true;
  const wdef = win.wdef;
  if (!win.floating) {                    // leaving the region: freeze what the region gave it
    if (wdef.resize && wdef.widthOnFloat) win.el.style.width = `${Math.round(L.width(rect0))}px`;
    if (wdef.resize && !wdef.resize.heightEl && wdef.resize.defH && !win.el.dataset.hwFold) win.el.style.height = `${Math.round(L.height(rect0))}px`;
    if (wdef.resize) { win.w = Math.round(L.width(rect0)); if (!wdef.resize.heightEl && wdef.resize.defH) win.h = Math.round(L.height(rect0)); }
    setFloating(win, true);
  }
  drag.before = { w: win.w, h: win.h };
  setPos(win.el, rect0.l, rect0.t);
  const live = toRect(win.el.getBoundingClientRect());
  drag.size = { w: L.width(live), h: L.height(live) };
  if (drag.kind === 'size') {
    const he = wdef.resize.heightEl ? win.el.querySelector(wdef.resize.heightEl) : win.el;
    drag.w0 = L.width(live);
    drag.h0 = he.getBoundingClientRect().height;
    drag.base = live;
  }
  win.el.classList.add('hw-dragging');
}

const others = (id) => Object.entries(panelRects()).filter(([k]) => k !== id).map(([k, p]) => ({ id: k, l: p.left, t: p.top, r: p.right, b: p.bottom, kind: 'win', region: p.region }));

function onMove(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.active) { if (Math.hypot(dx, dy) < SNAP.dragStart) return; startDrag(); }
  const { win } = drag, b = bounds();
  if (drag.kind === 'size') {
    const r = win.wdef.resize;
    const s = L.clampSize(drag.w0 + dx, drag.h0 + dy, r, drag.base, b);
    applySize(win, Math.round(s.w), Math.round(s.h));
    return;
  }
  const raw = L.rect(drag.rect0.l + dx, drag.rect0.t + dy, drag.size.w, drag.size.h);
  let res = null, at = raw;
  if (SNAP.on && !e.altKey) {
    const targets = others(win.id);
    for (const [name, r] of Object.entries(regionRects())) if (name !== 'bottom') targets.push({ ...r, kind: 'region' });
    res = L.snapRect(raw, targets, b, { dist: L.snapDistance(SNAP.dist, coarse(), SNAP.touchScale), gap: SNAP.gap, reach: SNAP.reach });
    at = L.rect(raw.l + res.dx, raw.t + res.dy, drag.size.w, drag.size.h);
  }
  at = L.clampRect(at, b);
  setPos(win.el, at.l, at.t);
  drawGuides(res);
}

function endDrag() {
  removeEventListener('pointermove', onMove);
  removeEventListener('pointerup', onUp);
  removeEventListener('pointercancel', onCancel);
  removeEventListener('keydown', onKey, true);
  drawGuides(null);
  drag?.win.el.classList.remove('hw-dragging');
  drag = null;
  queueFit();
  if (coarse() && unlocked) armRelock();
}

function onUp(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  const d = drag, { win } = d;
  endDrag();
  if (!d.active) return;
  const obstacles = others(win.id).map(({ l, t, r, b }) => ({ l, t, r, b }));
  const b = bounds();
  let cur = toRect(win.el.getBoundingClientRect());
  if (d.kind === 'size') {
    if (obstacles.some((o) => L.overlaps(cur, o))) { applySize(win, d.before.w, d.before.h); cur = toRect(win.el.getBoundingClientRect()); } // it would cover something
    commit(win, L.clampRect(cur, b));
    return;
  }
  const final = L.resolveOverlap(L.clampRect(cur, b), obstacles, b, SNAP.gap);
  if (obstacles.some((o) => L.overlaps(final, o))) { restore(win); return; } // no room anywhere near: it goes back where it was
  commit(win, final);
}

/** Saves a window's place: offsets from the nearest viewport edges, plus its size when it has one. */
function commit(win, r) {
  const a = L.toAnchor(r, vw(), vh());
  applyAnchor(win, a);
  const e = { ...a };
  if (win.wdef.resize) { if (win.w) e.w = win.w; if (win.h) e.h = win.h; }
  if (win.el.dataset.hwFold) e.fold = 1;
  setEntry(win.id, e);
}

function onCancel() {
  if (!drag) return;
  const { win } = drag;
  endDrag();
  restore(win);
}

function onKey(e) {
  if (e.code !== 'Escape') return;
  e.preventDefault();
  e.stopImmediatePropagation();
  onCancel();
}

// ------------------------------------------------------------------ touch lock

function armRelock() { clearTimeout(relock); relock = setTimeout(() => setUnlocked(false), TOUCH.relockMs); }
export function setUnlocked(on) {
  unlocked = !!on;
  clearTimeout(relock);
  if (unlocked && coarse()) armRelock();
  hudEl?.classList.toggle('hw-unlocked', unlocked);
}

// ------------------------------------------------------------------ public

/** Forgets the saved layout of the current viewport class: every window goes back to its default place. */
export function resetHudLayout() {
  if (drag) onCancel();
  store = L.withoutClass(store || L.sanitizeStore(null), cls);
  saveStore();
  for (const win of wins.values()) restore(win);
}

/** Builds the window layer once (called after initHudLayout). */
export function initHudWindows(hud = document.getElementById('hud')) {
  if (inited || !hud) return;
  inited = true;
  hudEl = hud;
  store = loadStore();
  cls = L.viewportClass(vw(), vh(), coarse());
  if (coarse()) hud.classList.add('hw-touch');
  if (typeof ResizeObserver !== 'undefined') ro = new ResizeObserver((list) => { if (list.some((e) => wins.get(e.target.dataset.hw)?.floating)) queueFit(); });
  addEventListener('resize', queueFit);
  addEventListener('orientationchange', queueFit);
  onPanelPlaced(decorate);
}

/** For tests and the overlap tool: a point on a window's title bar that starts a drag, or null while it is not shown. */
function handlePoint(id) {
  const win = wins.get(id);
  if (!win || win.el.hidden) return null;
  const b = win.el.getBoundingClientRect();
  if (!b.width || !b.height) return null;
  if (win.wdef.handle === 'self') return { x: win.wdef.tab === 'right' ? b.right - 24 : b.left + 6, y: b.top + 6 };
  const h = win.el.querySelector(win.wdef.handle)?.getBoundingClientRect();
  return h ? { x: h.left + 8, y: h.top + h.height / 2 } : null;
}

export const hudWindows = {
  reset: resetHudLayout,
  setUnlocked,
  get unlocked() { return unlocked; },
  get touch() { return coarse(); },
  get viewportClass() { return cls; },
  handlePoint,
  ids() { return [...wins.keys()]; },
  isFloating(id) { return !!wins.get(id)?.floating; },
  saved() { return store; },
  /** Boxes of every other visible panel (l, t, r, b, region), for the overlap tool. */
  rects(exceptId) { return Object.fromEntries(others(exceptId).map((o) => [o.id, o])); },
  bounds,
  rectOf(id) { const w = wins.get(id); return w && !w.el.hidden ? toRect(w.el.getBoundingClientRect()) : null; },
};
