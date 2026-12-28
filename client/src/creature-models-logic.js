// Pure helpers of the creature models (Q.7): which model and clip stand for which creature and state, and the time-scale
// arithmetic that lines a clip up with our own timings (attack wind-up and strike, death, walk speed). No three.js and no
// DOM, so tests import it directly. Presentation only: nothing here touches hit boxes, hp, damage or attack timing.

import { CREATURE_MODELS, CREATURE_VIEW, CLIP_STATES } from './creature-models-data.js';

/** The model entry of a creature kind ('skitter', 'beast', ...), or null (keep the procedural creature). */
export function creatureSpec(kind) { return CREATURE_MODELS[kind] ?? null; }

/**
 * Clip name for a state ('idle' | 'walk' | 'run' | 'attack' | 'hit' | 'death') of a spec, with the fallbacks the rig uses:
 * run -> walk -> idle, an attack kind with no clip of its own -> the spec's plain attack. null = no clip (a missing hit
 * clip is just the flash; a missing death clip is the old shrink).
 */
export function clipFor(spec, state, kind = null) {
  const c = spec.clips;
  if (state === 'attack') return (kind && spec.attackBy?.[kind]) || c.attack || null;
  if (state === 'run') return c.run || c.walk || c.idle || null;
  if (state === 'walk') return c.walk || c.idle || null;
  return c[state] || null;
}

/** Time scale that makes a clip of `clipDur` seconds last `targetDur` seconds (clamped, so a bad number never freezes it). */
export function fitTimeScale(clipDur, targetDur, lo = 0.2, hi = 6) {
  if (!(clipDur > 0) || !(targetDur > 0)) return 1;
  return Math.min(hi, Math.max(lo, clipDur / targetDur));
}

/**
 * Locomotion for a ground speed (m/s): which clip and at what time scale, so the feet cover `spec.stride` metres per
 * cycle (no sliding at the speeds the match really moves them at).
 *   { state: 'idle' | 'walk' | 'run', scale }
 */
export function locomotion(spec, speed, clipDurs) {
  if (!(speed > CREATURE_VIEW.moveThreshold)) return { state: 'idle', scale: 1 };
  const run = !!spec.clips.run && speed >= (spec.runSpeed ?? Infinity);
  const state = run ? 'run' : 'walk';
  const dur = clipDurs?.[clipFor(spec, state)] ?? 1;
  const stride = (run ? spec.runStride : spec.stride) ?? spec.stride ?? 1;
  const cyclesPerSecond = speed / Math.max(0.05, stride);
  return { state, scale: Math.min(CREATURE_VIEW.walkScaleMax, Math.max(CREATURE_VIEW.walkScaleMin, cyclesPerSecond * dur)) };
}

/**
 * How a one-shot attack plays. `windup` is the seconds of telegraph that precede the strike when the game shows the wind-up
 * pose before the attack message arrives (the Hive Tyrant's slam); 0 for attacks that are announced at the strike.
 *   tell:   the clip plays up to `strike` of its length over `windup` seconds and holds there (a wind-up that never moves
 *           early or late, however long the game keeps the pose);
 *   strike: the clip's remaining part plays in `atkDur` seconds, ending with the clip.
 * Without a wind-up the whole clip is fitted to `atkDur` with the strike landing at its `strike` fraction.
 */
export function attackPlan(spec, clipDur, atkDur, windup = 0) {
  const strike = Math.min(0.95, Math.max(0.05, spec.strike ?? 0.5));
  if (windup > 0) {
    return {
      tell: { from: 0, to: strike * clipDur, scale: fitTimeScale(strike * clipDur, windup) },
      strike: { from: strike * clipDur, scale: fitTimeScale((1 - strike) * clipDur, atkDur) },
    };
  }
  return { tell: null, strike: { from: 0, scale: fitTimeScale(clipDur, atkDur) } };
}

/** 'full' (mixer runs every frame), 'slow' (every few frames), or 'frozen' (not updated) for a squared distance. */
export function mixerRate(d2, view = CREATURE_VIEW) {
  if (d2 <= view.mixerFullRange * view.mixerFullRange) return 'full';
  if (d2 <= view.mixerSlowRange * view.mixerSlowRange) return 'slow';
  return 'frozen';
}

/** Every kind in `kinds` has a model entry whose clips cover the states the rig plays; returns the list of problems (empty = ok). */
export function checkSpecs(specs, kinds) {
  const bad = [];
  for (const k of kinds) {
    const s = specs[k];
    if (!s) { bad.push(`${k}: no model entry`); continue; }
    if (!s.model) bad.push(`${k}: no model`);
    for (const st of CLIP_STATES) {
      if (st === 'idle' || st === 'walk' || st === 'attack') { if (!clipFor(s, st)) bad.push(`${k}: no clip for ${st}`); }
    }
    if (!(s.height > 0)) bad.push(`${k}: no height`);
    if (!(s.stride > 0)) bad.push(`${k}: no stride`);
  }
  return bad;
}

/** True when `?proccreatures` is in a query string. */
export function procCreaturesRequested(search) { return /(^|[?&])proccreatures(=|&|$)/.test(search || ''); }

/**
 * Gives the blue parts of an image the owner's colour, keeping their light and shade (see `paint` in creature-models-data.js).
 * px: RGBA bytes, changed in place; accent: [r, g, b] bytes. Returns how many pixels changed.
 */
export function repaint(px, accent, { over, full, bright }) {
  let n = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    if (b < 40 || b <= g || b <= r * over) continue;
    const k = Math.min(1, (b / Math.max(1, r) - over) / (full - over)), light = b / 255 / bright;
    for (let c = 0; c < 3; c++) {
      const v = light <= 1 ? accent[c] * light : accent[c] + (255 - accent[c]) * Math.min(1, light - 1);
      px[i + c] = Math.round(px[i + c] * (1 - k) + v * k);
    }
    n++;
  }
  return n;
}
