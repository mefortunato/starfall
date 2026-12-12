// The player's choice of gait look (M.3e): 'sprinter' (look A, the physics-true gait) or 'runner' (look B, feet stay down
// longer). Saved in the browser as `starfall.gait`; sprinter until the owner has chosen. Pure apart from the storage handed in.

import { GAIT_LOOKS, DEFAULT_GAIT } from './anim-data.js';

export const GAIT_KEY = 'starfall.gait';

export function normalizeGait(v) { return GAIT_LOOKS.includes(v) ? v : DEFAULT_GAIT; }

const defaultStore = () => { try { return globalThis.localStorage || null; } catch { return null; } };

export function loadGait(store = defaultStore()) {
  try { return normalizeGait(store?.getItem(GAIT_KEY)); } catch { return DEFAULT_GAIT; }
}

export function saveGait(look, store = defaultStore()) {
  try { store?.setItem(GAIT_KEY, normalizeGait(look)); } catch { /* private mode */ }
}
