// The rules behind the health bars (hpbars.js): pure and importable in node for tests.
import { HPBARS } from './hpbars-data.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Which targeted state a character is in: 'fight' (the fighting target; wins when it is also the aim), 'aim', or null. */
export function targetState(id, aim, engaged) {
  if (typeof id !== 'string' || !id) return null;
  if (id === engaged) return 'fight';
  if (id === aim) return 'aim';
  return null;
}

/** 'me', 'friend', 'enemy' or 'neutral' (team null: aliens, which are hostile to everyone, shown amber). */
export function relationOf({ team = null, myTeam, me = false }) {
  if (me) return 'me';
  if (team === null || team === undefined) return 'neutral';
  return team === myTeam ? 'friend' : 'enemy';
}

/** 1 up to range x (1 - fadeFrac), then a straight fade to 0 at range; 0 beyond. */
export function distanceAlpha(dist, range, fadeFrac = HPBARS.fadeFrac) {
  if (!(dist < range)) return 0;
  const start = range * (1 - fadeFrac);
  return dist <= start ? 1 : 1 - (dist - start) / Math.max(1e-6, range - start);
}

/** Scale of a plain bar: refDist / dist, kept inside [minScale, maxScale] so it stays readable up close and far. */
export function distanceScale(dist, cfg = HPBARS.bar) {
  return clamp(cfg.refDist / Math.max(0.01, dist), cfg.minScale, cfg.maxScale);
}

/** 0 healthy, 1 low, 2 critical. */
export function hpStage(frac, low = HPBARS.lowHp, crit = HPBARS.critHp) {
  return frac <= crit ? 2 : frac <= low ? 1 : 0;
}

export const barColor = (relation, stage) => (HPBARS.colors[relation] || HPBARS.colors.neutral)[stage];

/** Hp as 0..1: unknown hp (null/undefined) counts as full. */
export function hpFraction(hp, max) {
  if (hp === null || hp === undefined || !(max > 0)) return 1;
  return clamp(hp / max, 0, 1);
}

/** Opacity of a plain bar: the distance fade, dimmer while the character is unhurt. */
export function barAlpha(dist, range, frac) {
  const a = distanceAlpha(dist, range);
  return frac >= 0.999 ? a * HPBARS.fullHpAlpha : a;
}

/** Is a projected point (NDC x, y; inFront: it is in front of the camera) on screen? */
export function onScreen(ndcX, ndcY, inFront, margin = HPBARS.cullMargin) {
  return !!inFront && ndcX >= -1 - margin && ndcX <= 1 + margin && ndcY >= -1 - margin && ndcY <= 1 + margin;
}

/**
 * The weapon-range badge of a targeted plate: 'in' (the equipped weapon reaches it and it is in sight), 'far' (in sight,
 * past the weapon's range), 'los' (no line of sight) or null (no badge: no measurement for this target yet, myself, no
 * weapon with a range, or a friend that the weapon cannot heal or repair). info: Targeting.measure() of this target
 * ({ id, dist to its edge, los, hostile, me }); weapon: the WEAPON_COMBAT record of the weapon in hand. Same test as the
 * match's canAttack (distance from the eye to the target's edge against the weapon's range, then line of sight).
 */
export function rangeState(info, id, weapon) {
  if (!info || info.id !== id || info.me || !(weapon?.range > 0)) return null;
  if (!info.hostile && !weapon.heal) return null;
  if (!info.los) return 'los';
  return info.dist > weapon.range ? 'far' : 'in';
}

/** Sorts a list of { dist } nearest first and drops the rest past `max` (in place, returns the list). */
export function keepNearest(list, max = HPBARS.maxBars) {
  if (list.length > max) { list.sort((a, b) => a.dist - b.dist); list.length = max; }
  return list;
}

// ---------------------------------------------------------------- the saved options

/** { on, range }: anything unusable falls back to the defaults (on, Medium). */
export function normalizePrefs(raw) {
  const d = HPBARS.defaults;
  const on = typeof raw?.on === 'boolean' ? raw.on : d.on;
  const range = HPBARS.ranges.some((r) => r.m === raw?.range) ? raw.range : d.range;
  return { on, range };
}

export function loadPrefs(storage) {
  try { return normalizePrefs(JSON.parse(storage?.getItem(HPBARS.storageKey))); } catch { return normalizePrefs(null); }
}

export function savePrefs(storage, prefs) {
  try { storage?.setItem(HPBARS.storageKey, JSON.stringify(normalizePrefs(prefs))); } catch { /* private mode */ }
}
