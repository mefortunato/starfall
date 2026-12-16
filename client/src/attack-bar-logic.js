// Pure state and option helpers for the A.6 attack timing bar (no DOM).
// Timings come directly from shared/game/arsenal.js, combat-data.js, data.js and aim.js's nextAt.

import { WEAPONS } from '../../shared/game/data.js';
import { WEAPON_COMBAT } from '../../shared/game/combat-data.js';
import { magSize } from '../../shared/game/arsenal.js';
import { ATTACK_BAR_OPTION } from './attack-bar-data.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const defaultStore = () => { try { return globalThis.localStorage || null; } catch { return null; } };

/** Saved visibility toggle (default on). */
export function loadAttackBarOption(store = defaultStore()) {
  try {
    const raw = store?.getItem(ATTACK_BAR_OPTION.key);
    if (raw === null || raw === undefined) return true;
    return raw !== '0' && raw !== 'false';
  } catch {
    return true;
  }
}

export function saveAttackBarOption(on, store = defaultStore()) {
  try { store?.setItem(ATTACK_BAR_OPTION.key, on ? '1' : '0'); } catch { /* private mode */ }
}

/** Effective attack interval (s) for weapon id with the arsenal's fireRate stat. */
export function shotInterval(id, arsenal) {
  const base = WEAPON_COMBAT[id]?.interval ?? 0.5;
  const rate = arsenal?.stats?.fireRate ?? 1;
  return base / Math.max(0.05, rate);
}

/** Effective reload duration (s) for weapon id with the arsenal's reload stat. */
export function reloadDuration(id, arsenal) {
  const base = WEAPONS[id]?.reload ?? 1.5;
  const mul = arsenal?.stats?.reload ?? 1;
  return Math.max(0.05, base * mul);
}

/**
 * Computes the attack timing bar's visual state from live arsenal and mode state.
 * All time arguments (`now`, `aimNextAt`, `shotStart`, `shotEnd`, `pulseUntil`) are in seconds on the soldier clock.
 */
export function computeAttackBarState({
  enabled = true,
  mode = 'soldier',
  alive = false,
  arsenal = null,
  now = 0,
  aimOn = false,
  aimNextAt = 0,
  aimLookOk = true,
  aimPending = false,
  engaged = false,
  targetInRange = true,
  targetLos = true,
  shotStart = 0,
  shotEnd = 0,
  pulseUntil = 0,
} = {}) {
  const cur = arsenal?.cur;
  if (!enabled || mode !== 'soldier' || !alive || !arsenal || !cur) {
    return { visible: false, state: 'ready', progress: 1, ammo: 0, mag: 0, finite: false, reloading: false, paused: false, pulse: false, inactive: false, pauseReason: '' };
  }

  const reloading = arsenal.reloading === cur && now < (arsenal.reloadUntil ?? 0);
  const ammo = arsenal.ammo?.[cur];
  const finite = Number.isFinite(ammo);
  const mag = magSize(arsenal, cur) ?? WEAPONS[cur]?.count ?? 0;

  const readyAt = aimOn ? Math.max(aimNextAt || 0, arsenal.nextFire || 0) : (arsenal.nextFire || 0);
  const cooling = !reloading && now < readyAt;
  const pulse = now < (pulseUntil || 0);
  const paused = !aimOn && !!engaged && (!targetInRange || !targetLos);
  const pauseReason = !paused ? '' : !targetInRange ? 'range' : 'los';

  const visible = !!(aimOn || engaged || reloading || cooling || pulse);
  if (!visible) {
    return { visible: false, state: 'ready', progress: 1, ammo: finite ? ammo : Infinity, mag, finite, reloading: false, paused: false, pulse: false, inactive: false, pauseReason: '' };
  }

  let state = 'ready';
  let progress = 1;

  if (reloading) {
    state = 'reloading';
    const dur = reloadDuration(cur, arsenal);
    progress = clamp01(1 - (arsenal.reloadUntil - now) / dur);
  } else if (finite && ammo <= 0) {
    state = 'empty';
    progress = 0;
  } else if (paused) {
    state = 'paused';
    if (cooling) {
      const span = shotEnd > shotStart && Math.abs(readyAt - shotEnd) < 0.05 ? (shotEnd - shotStart) : shotInterval(cur, arsenal);
      progress = clamp01(1 - (readyAt - now) / Math.max(0.01, span));
    } else {
      progress = 1;
    }
  } else if (cooling) {
    state = 'cooling';
    const span = shotEnd > shotStart && Math.abs(readyAt - shotEnd) < 0.05 ? (shotEnd - shotStart) : shotInterval(cur, arsenal);
    progress = clamp01(1 - (readyAt - now) / Math.max(0.01, span));
  }

  const inactive = !!(aimOn && (!aimLookOk || aimPending));

  return {
    visible: true,
    state,
    progress,
    ammo: finite ? ammo : Infinity,
    mag,
    finite,
    reloading,
    paused,
    pulse,
    inactive,
    pauseReason,
  };
}
