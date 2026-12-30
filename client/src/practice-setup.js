// What the player last chose at the training dummy (systems/practice.js), kept in the browser. Pure.

import { parseSaved, STORAGE_KEY as ARMORY_KEY } from './armory.js';

export const PRACTICE_KEY = 'starfall.practice';
const storage = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** The saved setup; the first time, the gear is the solo armory's. The match checks every field (systems/practice.js). */
export function loadPracticeSetup(store = storage()) {
  let saved = null;
  try { saved = JSON.parse(store?.getItem(PRACTICE_KEY) ?? 'null'); } catch { saved = null; }
  const out = saved && typeof saved === 'object' ? { ...saved } : {};
  if (!out.gear) {
    let armory = null;
    try { armory = store?.getItem(ARMORY_KEY) ?? null; } catch { armory = null; }
    out.gear = { eq: parseSaved(armory).loadout.eq };
  }
  return out;
}

export function savePracticeSetup(setup, store = storage()) {
  try { store?.setItem(PRACTICE_KEY, JSON.stringify(setup)); } catch { /* private mode or full */ }
}
