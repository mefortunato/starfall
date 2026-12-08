// Pure logic of the client half of vision and the fog of war (B.2, DESIGN §17.13): which sources the team sees with, the
// fog circles, which enemy bodies are hidden, last-seen ghosts, and whether a Scout Beacon may go at the aimed point. No DOM, no
// three.js, so node tests cover it (tests/vision-ui.test.js). The radii and rules come from welcome.sys.vision and
// shared/game/vision.js; numbers of the client alone are in vision-ui-data.js.

import { VISION as V, SCOUT as S, SCOUT_TEXT } from '../../shared/game/vision-data.js';
import { pointVisible, placementError } from '../../shared/game/vision.js';
import { VISION_UI as U } from './vision-ui-data.js';

/** The radii the match reported (welcome.sys.vision.r), with the shared defaults for anything missing. */
export function radiiOf(data) {
  const r = data?.r ?? {};
  return {
    soldier: r.soldier ?? V.radius.soldier,
    pet: r.pet ?? V.radius.pet,
    beacon: r.beacon ?? S.reveal,
    structure: { ...(r.structure ?? {}) },
    fallback: V.radius.structure,
  };
}

/**
 * The team's vision sources [{ x, z, r }] from plain lists of its own things: soldiers [{ x, z }] (living), structures
 * [{ x, z, type, hp? }], beacons [{ x, z }], pets [{ x, z }]. The commander has no sources of their own.
 */
export function visionSources({ soldiers = [], structures = [], beacons = [], pets = [] }, radii) {
  const out = [];
  for (const q of soldiers) out.push({ x: q.x, z: q.z, r: radii.soldier });
  for (const s of structures) { if (s.hp !== undefined && s.hp <= 0) continue; out.push({ x: s.x, z: s.z, r: radii.structure[s.type] ?? radii.fallback }); }
  for (const b of beacons) out.push({ x: b.x, z: b.z, r: radii.beacon });
  for (const e of pets) out.push({ x: e.x, z: e.z, r: radii.pet });
  return out;
}

/** Is (x, z) in vision? `pad` widens each source (a structure's own radius, for a structure on the edge). */
export const seenAt = (sources, x, z, pad = 0) => pointVisible(sources, x, z, pad);

/** The sources as circles on a fog image `N` pixels across for a map of radius `R`: [{ x, y, r }] in pixels. */
export function fogCircles(sources, R, N) {
  const k = N / (2 * R);
  return sources.map((s) => ({ x: (s.x + R) * k, y: (s.z + R) * k, r: s.r * k }));
}

/** A key of the sources (rounded), so the fog is redrawn only when something moved by a noticeable amount. */
export function sourcesKey(sources, step = 4) {
  let h = sources.length;
  for (const s of sources) h = (h * 31 + Math.round(s.x / step) * 7 + Math.round(s.z / step) * 13 + Math.round(s.r)) | 0;
  return h;
}

/**
 * Is an enemy soldier's body hidden? Only enemies, only when the match filters (`on`), only while alive (a corpse stays for its
 * fall), and when no snapshot row has carried it for `hideAfter` seconds (`seenMs`, `nowMs`: milliseconds on one clock).
 */
export function bodyHidden({ on, enemy, alive, seenMs, nowMs }, hideAfter = U.hideAfter) {
  if (!on || !enemy || !alive) return false;
  return !(nowMs - seenMs <= hideAfter * 1000);
}

/** Opacity (0..1) of a ghost `age` seconds after the last sighting. */
export function ghostAlpha(age, life = U.ghostSeconds, fade = U.ghostFade) {
  if (!(age >= 0) || age >= life) return 0;
  const k = age <= life - fade ? 1 : (life - age) / fade;
  return U.ghostAlpha * k;
}

/** Last-seen positions of enemy soldiers: noted while seen, shown faded for a few seconds once they leave vision. */
export class Ghosts {
  constructor() { this.m = new Map(); }
  /** An enemy is in vision at (x, z) now (seconds). */
  seen(id, x, z, t) { this.m.set(id, { x, z, t, gone: false }); }
  /** It left vision (hidden): the ghost starts to age from now. */
  lost(id, t) { const g = this.m.get(id); if (g && !g.gone) { g.gone = true; g.t = t; } }
  /** It died or the seat was freed: no ghost. */
  drop(id) { this.m.delete(id); }
  /** Faded ghosts [{ id, x, z, alpha }] at time `t`; expired ones are forgotten. */
  list(t, life = U.ghostSeconds, fade = U.ghostFade) {
    const out = [];
    for (const [id, g] of this.m) {
      if (!g.gone) continue;
      const a = ghostAlpha(t - g.t, life, fade);
      if (a <= 0) { this.m.delete(id); continue; }
      out.push({ id, x: g.x, z: g.z, alpha: a });
    }
    return out;
  }
  clear() { this.m.clear(); }
}

/** Move (x, z) to within `range` of the soldier (flat), keeping the direction. */
export function clampToRange(x, z, from, range) {
  const d = Math.hypot(x - from.x, z - from.z);
  if (!(d > range) || d === 0) return { x, z, clamped: false };
  const k = range / d;
  return { x: from.x + (x - from.x) * k, z: from.z + (z - from.z) * k, clamped: true };
}

/**
 * May a Scout Beacon go at the aimed point? ctx: { at: [x, z], from: { x, z } (the soldier), heightAt, blocked(x, y, z), sea,
 * radius (arena), own: [{ x, z }] the team's beacons, carried, placeRange }. The point is first brought within the place range
 * (the ghost shows where it would really go). Returns { ok, why, text, x, y, z }.
 */
export function scoutPlacement(ctx) {
  const range = ctx.placeRange ?? S.placeRange;
  const [ax, az] = ctx.at ?? [ctx.from.x, ctx.from.z];
  const { x, z } = clampToRange(ax, az, ctx.from, range);
  const y = ctx.heightAt(x, z);
  if ((ctx.carried ?? 0) < 1) return { ok: false, why: 'none', text: SCOUT_TEXT.none, x, y, z };
  const own = ctx.own ?? [];
  const why = placementError({ x, z, y, sea: ctx.sea, radius: ctx.radius, blocked: !!ctx.blocked?.(x, y + 0.3, z), own, teamCount: own.length });
  return { ok: !why, why, text: why ? (SCOUT_TEXT[why] ?? SCOUT_TEXT.blocked) : '', x, y, z };
}

/** The hp bar fill (0..1) and whether it is low. */
export function barOf(hp, max) {
  const f = max > 0 ? Math.max(0, Math.min(1, hp / max)) : 0;
  return { frac: f, low: f <= U.beacon.bar.lowAt };
}
