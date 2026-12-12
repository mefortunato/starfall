// The stamina step (N.7): one pure function the match (people and bots) and the client's movement prediction both call, so
// the sprint gate is the same on both sides. No randomness, no time source: dt is passed in. Numbers: stamina-data.js.

import { STAMINA, STAMINA_MODS } from './stamina-data.js';

export const NEUTRAL_MODS = Object.freeze({ drain: 1, regen: 1, standRegen: 1, delay: 1, max: 1 });

/** The combined modifiers of a profession and a race (ids may be unknown: neutral). */
export function modsFor(prof, race) {
  const out = { ...NEUTRAL_MODS };
  for (const m of [STAMINA_MODS.prof[prof], STAMINA_MODS.race[race]]) if (m) for (const k of Object.keys(m)) out[k] *= m[k];
  return out;
}

export const maxOf = (mods = NEUTRAL_MODS) => STAMINA.max * mods.max;

/** A full meter. v = points, sprinting = the sprint gear is on, idle = seconds since the last sprint (regen waits for the delay). */
export function newStamina(mods = NEUTRAL_MODS) {
  return { v: maxOf(mods), sprinting: false, idle: 1e9 };
}

/** The fraction of the meter that is full (0..1). */
export const fraction = (st, mods = NEUTRAL_MODS) => st.v / maxOf(mods);

/** Whether a sprint is possible now for a soldier who wants one: it starts at `startMin` and runs until the meter is empty. */
export function canSprint(st, want, mods = NEUTRAL_MODS) {
  if (!want) return false;
  return st.sprinting ? st.v > 0 : st.v >= STAMINA.startMin * maxOf(mods);
}

/**
 * Advances a meter dt seconds. want: the sprint key is held (and gear allows it); moving: the soldier is actually moving.
 * Mutates st and returns st.sprinting: whether this step ran in the sprint gear (physics runs at SPRINT_SPEED when true).
 */
export function stepStamina(st, want, moving, dt, mods = NEUTRAL_MODS) {
  const max = maxOf(mods);
  if (st.v > max) st.v = max;
  const sprint = canSprint(st, want, mods) && moving;
  if (sprint) {
    st.v = Math.max(0, st.v - STAMINA.drain * mods.drain * dt);
    st.idle = 0;
    st.sprinting = st.v > 0; // auto-stops at 0 (this step still counted as a sprint)
    return true;
  }
  st.sprinting = false;
  st.idle += dt;
  const wait = STAMINA.regenDelay * mods.delay;
  if (st.idle > wait) {
    const rate = moving ? STAMINA.regen * mods.regen : STAMINA.regenStanding * mods.standRegen;
    // Only the part of the step after the delay counts.
    st.v = Math.min(max, st.v + rate * Math.min(dt, st.idle - wait));
  }
  return false;
}
