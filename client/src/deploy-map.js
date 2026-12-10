// Maths of the deploy map (U.2): which spawn point is highlighted, where the map looks, how a label sits inside the round
// map. Pure functions, no DOM, so node tests cover them; client/src/deploy-ui.js draws with them.
//
// A spawn point here is { id, type, x, z } (the structure's data). Views are minimap.js views (cx, cz, span, angle,
// cos, sin, radius), so worldToMap / mapToWorld work on them unchanged.

import { alignAngle } from './minimap.js';
import { DEPLOY_MAP, DEPLOY_TEXT } from './deploy-map-data.js';

/** The highlighted spawn point id: what the player points at (hover or focus), else the chosen one, else the first. */
export function highlightedSpawn(points, chosen, hover) {
  const has = (id) => id != null && points.some((p) => p.id === id);
  if (has(hover)) return hover;
  if (has(chosen)) return chosen;
  return points[0]?.id ?? null;
}

/** Names for the spawn points: the structure's name, numbered when the same name appears more than once. `nameOf(type)` gives the base name. */
export function spawnNames(points, nameOf) {
  const count = new Map();
  for (const p of points) count.set(nameOf(p.type), (count.get(nameOf(p.type)) || 0) + 1);
  const seen = new Map(), out = new Map();
  for (const p of points) {
    const base = nameOf(p.type), n = (seen.get(base) || 0) + 1;
    seen.set(base, n);
    out.set(p.id, count.get(base) > 1 ? DEPLOY_TEXT.numbered(base, n) : base);
  }
  return out;
}

/** Whole metres between two world points. */
export const meters = (a, b) => Math.round(Math.hypot(a.x - b.x, a.z - b.z));

/**
 * The view that looks at `target` ({ x, z }) with your base at the bottom (like the fixed minimap), `zoom` times closer than
 * the whole battlefield, kept inside it.
 */
export function deployView({ target, radius, base, zoom = DEPLOY_MAP.zoom }) {
  const span = radius / Math.max(1, zoom);
  const angle = alignAngle(base.x, base.z, Math.PI / 2);
  const lim = zoom <= 1 ? 0 : Math.max(0, radius - span * 0.4);
  const d = Math.hypot(target.x, target.z), k = d > lim && d > 0 ? lim / d : 1;
  return { cx: target.x * k, cz: target.z * k, span, angle, cos: Math.cos(angle), sin: Math.sin(angle), radius };
}

/** Move view `cur` towards `goal` by `dt` seconds (exponential ease); `cur` null starts at the goal. */
export function easeView(cur, goal, dt, rate = DEPLOY_MAP.ease) {
  if (!cur) return { ...goal };
  const k = 1 - Math.exp(-Math.max(0, dt) * rate);
  const mix = (a, b) => a + (b - a) * k;
  const near = (a, b, eps) => Math.abs(a - b) < eps;
  const out = { ...goal, cx: mix(cur.cx, goal.cx), cz: mix(cur.cz, goal.cz), span: mix(cur.span, goal.span) };
  if (near(out.cx, goal.cx, 0.05)) out.cx = goal.cx;
  if (near(out.cz, goal.cz, 0.05)) out.cz = goal.cz;
  if (near(out.span, goal.span, 0.05)) out.span = goal.span;
  return out;
}

/** The nearest spawn point to a world point within `maxDist` metres, or null. */
export function nearestSpawn(points, x, z, maxDist = DEPLOY_MAP.pickRadius) {
  let best = null, bd = maxDist;
  for (const p of points) {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d <= bd) { bd = d; best = p; }
  }
  return best;
}

/** 0..1 phase of the marker's pulse ring at `seconds`. */
export const pulsePhase = (seconds, period) => ((seconds % period) + period) % period / period;

/**
 * Where a label box (w x h) goes for a marker at (x, y) on a round map N wide: centred above the marker (below when there
 * is no room), nudged so all four corners stay inside the circle. Returns { x, y, above } (top-left corner).
 */
export function labelBox(x, y, w, h, N, ring, gap) {
  const R = N / 2 - 2, c = N / 2;
  const inside = (bx, by) => [[bx, by], [bx + w, by], [bx, by + h], [bx + w, by + h]].every(([px, py]) => Math.hypot(px - c, py - c) <= R);
  let above = true, bx = x - w / 2, by = y - ring - gap - h;
  if (by < 2) { above = false; by = y + ring + gap; }
  bx = Math.max(2, Math.min(N - 2 - w, bx));
  by = Math.max(2, Math.min(N - 2 - h, by));
  for (let i = 0; i < 80 && !inside(bx, by); i++) { // slide towards the middle until the box fits the circle
    const dx = c - (bx + w / 2), dy = c - (by + h / 2), d = Math.hypot(dx, dy) || 1;
    bx += dx / d; by += dy / d;
  }
  return { x: bx, y: by, above };
}
