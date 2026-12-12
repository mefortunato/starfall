// Minimap maths (U.1): pure functions, no DOM, so node tests cover them. The HUD (hud.js) draws with these.
//
// A view says how the world is placed on the square map: the world point (cx, cz) is at the middle, the map turns by
// `angle` (so `cos`/`sin` are stored), and `span` world units reach from the middle to the edge. Map pixels run 0..N
// with y down, like a canvas. Rotation is the one the old HUD used: lx = dx cos a - dz sin a, lz = dx sin a + dz cos a.
//
// A soldier facing yaw looks along (-sin yaw, -cos yaw) in world x/z (the convention of the soldier and camera).

import { ZOOMS, ORIENTS, DEFAULTS, PREF_KEY, SIZES, PULSE, CONE } from './minimap-data.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Rotation that turns world direction (vx, vz) to point along screen angle `target` (0 = right, clockwise, y down). */
export const alignAngle = (vx, vz, target) => target - Math.atan2(vz, vx);

/** Forward vector of a yaw. */
export const forwardOf = (yaw) => [-Math.sin(yaw), -Math.cos(yaw)];

export const clampZoom = (z) => (Number.isInteger(z) ? clamp(z, 0, ZOOMS.length - 1) : DEFAULTS.zoom);
export const nextZoom = (z) => (clampZoom(z) + 1) % ZOOMS.length;
export const toggleOrient = (o) => (o === 'rotate' ? 'fixed' : 'rotate');

/**
 * Build a view. `orient`: 'fixed' (your base at the bottom) or 'rotate' (your facing at the top). `zoom` is an index into ZOOMS.
 * `base` is your base {x, z}, `pos` the marker's world position, `yaw` its facing, `radius` the map radius.
 */
export function makeView({ orient = 'fixed', zoom = 0, radius, base, pos, yaw = 0 }) {
  const zi = clampZoom(zoom);
  const span = radius / ZOOMS[zi];
  let angle;
  if (orient === 'rotate') { const [fx, fz] = forwardOf(yaw); angle = alignAngle(fx, fz, -Math.PI / 2); } else angle = alignAngle(base.x, base.z, Math.PI / 2);
  let cx = 0, cz = 0;
  if (orient === 'rotate' || zi > 0) {
    // Centre on the marker; in a fixed zoomed map keep the view inside the battlefield.
    const lim = orient === 'rotate' ? radius : Math.max(0, radius - span * 0.4);
    const d = Math.hypot(pos.x, pos.z), k = d > lim && d > 0 ? lim / d : 1;
    cx = pos.x * k; cz = pos.z * k;
  }
  return { cx, cz, span, angle, cos: Math.cos(angle), sin: Math.sin(angle), radius };
}

/** World (x, z) to map pixels for a map N pixels wide. */
export function worldToMap(x, z, v, N) {
  const dx = x - v.cx, dz = z - v.cz;
  const lx = dx * v.cos - dz * v.sin, lz = dx * v.sin + dz * v.cos;
  return [(lx / v.span + 1) / 2 * N, (lz / v.span + 1) / 2 * N];
}

/** Map pixels back to world (x, z): the inverse of worldToMap (minimap clicks). */
export function mapToWorld(px, py, v, N) {
  const lx = (px / N * 2 - 1) * v.span, lz = (py / N * 2 - 1) * v.span;
  return [v.cx + lx * v.cos + lz * v.sin, v.cz - lx * v.sin + lz * v.cos];
}

/** Screen angle (canvas radians, 0 = right, clockwise) of a facing yaw on this view. Straight up is -PI/2. */
export function yawToArrow(yaw, v) {
  const [fx, fz] = forwardOf(yaw);
  return Math.atan2(fx * v.sin + fz * v.cos, fx * v.cos - fz * v.sin);
}

/** Horizontal field of view from the vertical one (radians) and the aspect ratio. */
export const horizontalFov = (vfov, aspect) => 2 * Math.atan(Math.tan(vfov / 2) * aspect);

/** Half-angle of the view cone for a horizontal field of view (radians), kept within drawable limits. */
export function coneHalf(hfov) {
  return Number.isFinite(hfov) && hfov > 0 ? clamp(hfov / 2, CONE.minHalf, CONE.maxHalf) : CONE.fallbackHalf;
}

/** Marker sizes grow when the map is displayed small: canvas units per css pixel, and a boost for tiny maps. */
export function markScale(canvasPx, displayPx) {
  const d = displayPx > 0 ? displayPx : canvasPx;
  const boost = clamp(SIZES.minMapPx / d, 1, SIZES.maxBoost);
  return (canvasPx / d) * boost;
}

/** Spawn pulse rings at `elapsed` seconds since the marker appeared: [{ r (0..1 of max radius), alpha }]. */
export function pulseRings(elapsed) {
  const out = [];
  if (!(elapsed >= 0)) return out;
  for (let i = 0; i < PULSE.rings; i++) {
    const t = (elapsed - i * PULSE.gap) / PULSE.seconds;
    if (t > 0 && t < 1) out.push({ r: t, alpha: 1 - t });
  }
  return out;
}

/**
 * Unit direction from the map centre to a map point when the point is at or past the rim, else null (used for the
 * arrow that points home on a turned or zoomed map).
 */
export function rimDirection(mx, my, N) {
  const dx = mx - N / 2, dy = my - N / 2, d = Math.hypot(dx, dy);
  return d > N / 2 - 6 ? [dx / d, dy / d] : null;
}

// ---------------------------------------------------------------- options

/** Read the saved options from a storage-like object ({ getItem }); anything odd falls back to the defaults. */
export function loadPrefs(store) {
  try {
    const p = JSON.parse(store?.getItem(PREF_KEY) ?? 'null') || {};
    return { orient: ORIENTS.includes(p.orient) ? p.orient : DEFAULTS.orient, zoom: clampZoom(p.zoom) };
  } catch { return { ...DEFAULTS }; }
}

export function savePrefs(store, prefs) {
  try { store?.setItem(PREF_KEY, JSON.stringify({ orient: prefs.orient, zoom: prefs.zoom })); } catch { /* private mode: not saved */ }
}

/**
 * The targeted entities to mark on the map: the fighting target (`fight`, drawn strongest) and the aim (`aim`) when it is a
 * different one. An id that is both is one `fight` mark. Ids that are not strings are ignored.
 */
export function targetMarks(aim, engaged) {
  const ok = (id) => typeof id === 'string' && id.length > 0;
  const out = [];
  if (ok(engaged)) out.push({ id: engaged, kind: 'fight' });
  if (ok(aim) && aim !== engaged) out.push({ id: aim, kind: 'aim' });
  return out;
}

/** 0..1 pulse phase of the fighting-target ring at `seconds`, repeating every `period`. */
export const targetPulse = (seconds, period) => ((seconds % period) + period) % period / period;
