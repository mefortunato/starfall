// Pure part of the movable HUD windows (U.2, DESIGN §17.15): snapping, clamping, overlap resolution, anchors and the saved
// layout format. No DOM here so it can be tested (tests/hud-windows.test.js); hud-windows.js measures and applies it.
// A rect is { l, t, r, b } in viewport px.

import { LAYOUT_VERSION, VIEW_CLASS } from './hud-windows-data.js';

export const rect = (l, t, w, h) => ({ l, t, r: l + w, b: t + h });
export const width = (r) => r.r - r.l;
export const height = (r) => r.b - r.t;
const shift = (r, dx, dy) => ({ l: r.l + dx, t: r.t + dy, r: r.r + dx, b: r.b + dy });

/** Do two rects share area (more than `eps` px each way)? Rects that touch or keep a gap do not overlap. */
export function overlaps(a, b, eps = 0.5) {
  return Math.min(a.r, b.r) - Math.max(a.l, b.l) > eps && Math.min(a.b, b.b) - Math.max(a.t, b.t) > eps;
}

/** 'desktop', 'phone-landscape' or 'phone-portrait': the key a saved layout is stored under. */
export function viewportClass(w, h, coarse = false) {
  const phone = w <= VIEW_CLASS.phoneMaxWidth || (coarse && h <= VIEW_CLASS.phoneMaxCoarseHeight);
  if (!phone) return 'desktop';
  return w >= h ? 'phone-landscape' : 'phone-portrait';
}

/** The snap distance in px (a finger is less exact than a mouse). */
export const snapDistance = (dist, coarse, touchScale) => (coarse ? dist * touchScale : dist);

/** The area windows may stand in: the viewport less the edge padding. */
export const boundsOf = (vw, vh, pad) => ({ l: pad, t: pad, r: vw - pad, b: vh - pad });

/** Moves a rect inside the bounds (a rect bigger than the bounds keeps its top-left corner). */
export function clampRect(r, bounds) {
  const w = width(r), h = height(r);
  const l = Math.max(bounds.l, Math.min(r.l, bounds.r - w));
  const t = Math.max(bounds.t, Math.min(r.t, bounds.b - h));
  return rect(w > bounds.r - bounds.l ? bounds.l : l, h > bounds.b - bounds.t ? bounds.t : t, w, h);
}

/** A size kept between the minimum and what fits from the rect's top-left corner to the bounds. */
export function clampSize(w, h, min, from, bounds) {
  const maxW = Math.max(min.minW, bounds.r - from.l), maxH = Math.max(min.minH, bounds.b - from.t);
  return { w: Math.max(min.minW, Math.min(w, maxW)), h: Math.max(min.minH, Math.min(h, maxH)) };
}

// Snap candidates for one axis. `axis` 'x' compares the rect's l and r with vertical lines; 'y' its t and b with horizontal ones.
// Targets: { l, t, r, b, kind } with kind 'win' (another window: align edges or attach flush with the gap) or 'region'
// (a layout region: align edges only). The viewport bounds always count (edges align, no gap).
function bestOnAxis(r, targets, bounds, o, axis) {
  const x = axis === 'x';
  const lo = x ? 'l' : 't', hi = x ? 'r' : 'b', plo = x ? 't' : 'l', phi = x ? 'b' : 'r';
  let best = null;
  const consider = (edge, line, target, flush) => {
    const delta = line - r[edge];
    if (Math.abs(delta) > o.dist) return;
    if (!best || Math.abs(delta) < Math.abs(best.delta) - 1e-9 || (Math.abs(Math.abs(delta) - Math.abs(best.delta)) < 1e-9 && flush && !best.flush)) best = { delta, line, target, flush };
  };
  consider(lo, bounds[lo], null, false);
  consider(hi, bounds[hi], null, false);
  for (const t of targets) {
    const span = Math.max(t[plo] - r[phi], r[plo] - t[phi]); // < 0: the spans overlap on the other axis
    if (span > o.reach) continue;
    consider(lo, t[lo], t, false);
    consider(hi, t[hi], t, false);
    if (t.kind !== 'win') continue;
    consider(lo, t[hi] + o.gap, t, true);   // attach after the target
    consider(hi, t[lo] - o.gap, t, true);   // attach before it
  }
  return best;
}

/**
 * Where a dragged rect snaps. o: { dist, gap, reach }. Returns { dx, dy, guides, targets } to add to the rect; guides are
 * lines to draw: { axis: 'x'|'y', pos, from, to }, and targets the rects that were snapped to (for a highlight).
 */
export function snapRect(r, targets, bounds, o) {
  const fx = bestOnAxis(r, targets, bounds, o, 'x');
  let cur = shift(r, fx ? fx.delta : 0, 0);
  const fy = bestOnAxis(cur, targets, bounds, o, 'y');
  cur = shift(cur, 0, fy ? fy.delta : 0);
  let sx = fx;
  if (!sx && fy) { // the vertical snap may have brought another window within reach on the other axis
    sx = bestOnAxis(cur, targets, bounds, o, 'x');
    if (sx) cur = shift(cur, sx.delta, 0);
  }
  const guides = [], hit = [];
  if (sx) {
    guides.push({ axis: 'x', pos: sx.line, from: Math.min(cur.t, sx.target?.t ?? cur.t), to: Math.max(cur.b, sx.target?.b ?? cur.b) });
    if (sx.target) hit.push(sx.target);
  }
  if (fy) {
    guides.push({ axis: 'y', pos: fy.line, from: Math.min(cur.l, fy.target?.l ?? cur.l), to: Math.max(cur.r, fy.target?.r ?? cur.r) });
    if (fy.target) hit.push(fy.target);
  }
  return { dx: cur.l - r.l, dy: cur.t - r.t, guides, targets: hit };
}

/**
 * A rect that overlaps none of the obstacles: the dragged one if it is clear, else the nearest flush position beside an
 * obstacle (inside the bounds), else the nearest free spot on an 8 px grid, else the clamped rect.
 */
export function resolveOverlap(r, obstacles, bounds, gap) {
  const clear = (c) => !obstacles.some((o) => overlaps(c, o));
  const start = clampRect(r, bounds);
  if (clear(start)) return start;
  let best = null, bestCost = Infinity;
  const test = (c) => {
    c = clampRect(c, bounds);
    if (!clear(c)) return;
    const cost = Math.abs(c.l - start.l) + Math.abs(c.t - start.t);
    if (cost < bestCost) { best = c; bestCost = cost; }
  };
  for (const o of obstacles) {
    if (!overlaps(start, o)) continue;
    test(shift(start, o.l - gap - start.r, 0));
    test(shift(start, o.r + gap - start.l, 0));
    test(shift(start, 0, o.t - gap - start.b));
    test(shift(start, 0, o.b + gap - start.t));
  }
  if (best) return best;
  const w = width(start), h = height(start);
  for (let y = bounds.t; y + h <= bounds.b + 0.01; y += 8) for (let x = bounds.l; x + w <= bounds.r + 0.01; x += 8) test(rect(x, y, w, h));
  return best || start;
}

/** A rect as offsets from the nearest viewport edges: { ax: 'l'|'r', ox, ay: 't'|'b', oy }. */
export function toAnchor(r, vw, vh) {
  const ax = (r.l + r.r) / 2 < vw / 2 ? 'l' : 'r', ay = (r.t + r.b) / 2 < vh / 2 ? 't' : 'b';
  return { ax, ox: Math.round(ax === 'l' ? r.l : vw - r.r), ay, oy: Math.round(ay === 't' ? r.t : vh - r.b) };
}

/** The rect an anchor gives for a window of size w x h in a viewport (not clamped). */
export function fromAnchor(a, w, h, vw, vh) {
  return rect(a.ax === 'l' ? a.ox : vw - a.ox - w, a.ay === 't' ? a.oy : vh - a.oy - h, w, h);
}

const num = (v, lo, hi) => (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v) : undefined);

/** One saved window entry, or null when it holds nothing usable. Unknown fields are dropped. */
export function sanitizeEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const out = {};
  if ((e.ax === 'l' || e.ax === 'r') && (e.ay === 't' || e.ay === 'b')) {
    const ox = num(e.ox, -4000, 8000), oy = num(e.oy, -4000, 8000);
    if (ox !== undefined && oy !== undefined) Object.assign(out, { ax: e.ax, ox, ay: e.ay, oy });
  }
  const w = num(e.w, 20, 4000), h = num(e.h, 20, 4000);
  if (w !== undefined) out.w = w;
  if (h !== undefined) out.h = h;
  if (e.fold === 1 || e.fold === true) out.fold = 1;
  return Object.keys(out).length ? out : null;
}

/** The saved layout from whatever was stored: { v, classes: { <class>: { <window id>: entry } } }. Never throws. */
export function sanitizeStore(raw) {
  const out = { v: LAYOUT_VERSION, classes: {} };
  let data = raw;
  if (typeof raw === 'string') { try { data = JSON.parse(raw); } catch { return out; } }
  if (!data || typeof data !== 'object' || !data.classes || typeof data.classes !== 'object') return out;
  for (const [cls, wins] of Object.entries(data.classes)) {
    if (!wins || typeof wins !== 'object') continue;
    const kept = {};
    for (const [id, e] of Object.entries(wins)) { const s = sanitizeEntry(e); if (s) kept[id] = s; }
    if (Object.keys(kept).length) out.classes[cls] = kept;
  }
  return out;
}

/** The store with one window's entry set (null removes it); empty classes disappear. Returns a new store. */
export function withEntry(store, cls, id, entry) {
  const classes = { ...store.classes };
  const wins = { ...(classes[cls] || {}) };
  if (entry) wins[id] = entry; else delete wins[id];
  if (Object.keys(wins).length) classes[cls] = wins; else delete classes[cls];
  return { ...store, classes };
}

/** The store with one class cleared (Reset layout). */
export function withoutClass(store, cls) {
  const classes = { ...store.classes };
  delete classes[cls];
  return { ...store, classes };
}
