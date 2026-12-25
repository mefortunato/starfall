// First-run tips and the "How to play" text (R0.4). Pure data and functions, importable in node for tests; the DOM is in
// onboarding.js. Key names come from the live bindings, so a rebound key shows correctly. Copy is short and plain.

import { comboLabel, defaultBindings } from './keybinds.js';
import { SLOT_NAMES } from './controls-data.js';

export const TIPS_KEY = 'starfall.tips';
export const SEATS = ['soldier', 'commander'];

/** The first key of a command that has one ("W"), or "?" if it is unbound. */
export function keyOf(bindings, cmd) {
  for (const combo of bindings?.[cmd] || []) if (combo) return comboLabel(combo);
  return '?';
}

/** Several commands as one string: "W A S D". */
export const keysOf = (bindings, cmds, sep = ' ') => cmds.map((c) => keyOf(bindings, c)).join(sep);

/** The action-bar keys: "1-9" when the digits are on their defaults, otherwise each key; then the letter slots. */
export function slotKeys(bindings) {
  const digits = SLOT_NAMES.filter((n) => /^\d$/.test(n)), letters = SLOT_NAMES.filter((n) => !/^\d$/.test(n));
  const def = defaultBindings();
  const stock = digits.every((n) => bindings?.[`slot.${n}`]?.[0] === def[`slot.${n}`][0]);
  const d = stock ? `${digits[0]}-${digits[digits.length - 1]}` : digits.map((n) => keyOf(bindings, `slot.${n}`)).join(' ');
  return [d, ...letters.map((n) => keyOf(bindings, `slot.${n}`))].join(' ');
}

/** Tips for the soldier seat. `k` is the bindings, `touch` selects the wording for a touch screen. */
export function soldierTips(k, touch = false) {
  const move = keysOf(k, ['forward', 'strafeLeft', 'back', 'strafeRight']);
  const mark = keyOf(k, 'targetNext'), friend = keyOf(k, 'friendNext'), e = keyOf(k, 'interact');
  return [
    { id: 'move', title: 'Move and look', text: touch
      ? 'Best on a keyboard and mouse. On a touch screen, tap the buttons and enemies on screen; the minimap and action bar are tappable.'
      : `Move with ${move}; ${keyOf(k, 'sprint')} sprints and ${keyOf(k, 'jump')} jumps. The mouse looks around; Esc lets go of it.` },
    { id: 'fight', title: 'Fight', text: touch
      ? 'Fighting needs a mouse: the left button attacks where you look, the right button guards.'
      : 'The left mouse button attacks where you look; hold it to keep swinging. Hold the right button to guard: a blow you guard staggers whoever struck it, but Stagger, on the action bar, breaks a guard.' },
    { id: 'target', title: 'Mark a target', text: `Press ${mark} to mark an enemy, ${friend} to mark a friend. Heals and orders to your pets go to the marked target; everything else goes where you look.` },
    { id: 'actions', title: 'Actions', text: `${slotKeys(k)} use the actions on the bar. Open the action book (${keyOf(k, 'actionBook')}) to move them, and the gear window (${keyOf(k, 'gear')}) for your items.` },
    { id: 'services', title: 'Loadout and services', text: `Stand next to your own stronghold and press ${e} for Stronghold services: change your loadout and spend the credits you earn. ${e} also opens crates and picks up loot.` },
    { id: 'goal', title: 'Map and goal', text: `${keyOf(k, 'minimapTurn')} turns the minimap and ${keyOf(k, 'minimapZoom')} zooms it. Destroy the enemy stronghold to win the match; ${keyOf(k, 'keybinds')} opens the key bindings.` },
  ];
}

/** Tips for the commander seat (its keys are fixed, see client/src/commander.js). */
export function commanderTips() {
  return [
    { id: 'build', title: 'Place buildings', text: 'Press 1-9 or 0 to pick a building, click the ground to place it and R to rotate it. Shift+click keeps building.' },
    { id: 'flux', title: 'Spend flux', text: 'Buildings cost flux. Claim the glowing flux wells with extractors and hire Haulers (B). Select a building to research, upgrade or train there; starfalls drop rich ore for whoever gets there first.' },
    { id: 'orders', title: 'Give orders', text: 'Right-click orders your soldiers. Drag a box around your own units (or press N) and right-click to attack, escort or advance. Q, X, Y and U call powers, M launches an assault from a forward outpost.' },
    { id: 'view', title: 'Switch the view', text: 'W and S pan, A and D turn the camera, Z and C strafe, the wheel zooms, Space returns to your base. "Leave the chair" puts you on the ground as a soldier.' },
  ];
}

export const tipsFor = (seat, k, touch = false) => (seat === 'commander' ? commanderTips() : soldierTips(k, touch));

/** The text of the How to play panel: the goal, then every tip sequence. */
export function howToPlay(k, touch = false) {
  return [
    { title: 'The match', paras: ['Each side has a commander who builds the base from above and soldiers who fight in first person. Destroy the enemy stronghold to win. Empty seats are filled by AI, commander included.'] },
    { title: 'As a soldier', tips: soldierTips(k, touch) },
    { title: 'As the commander', tips: commanderTips() },
  ];
}

// ---------------------------------------------------------------- once-only storage

/** The seats whose tips were already shown: { soldier: 1, ... }. A broken or missing record counts as none. */
export function seenTips(store) {
  try {
    const v = JSON.parse(store?.getItem(TIPS_KEY) ?? 'null');
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}

export const shouldShowTips = (store, seat) => SEATS.includes(seat) && !seenTips(store)[seat];

export function markTipsSeen(store, seat) {
  try { store?.setItem(TIPS_KEY, JSON.stringify({ ...seenTips(store), [seat]: 1 })); } catch { /* private mode or full */ }
}

/** "Show tips again": forget what was seen. */
export function resetTips(store) {
  try { store?.removeItem(TIPS_KEY); } catch { /* ignore */ }
}

/** A step cursor over a tip list: next/back clamp, `done` once next is pressed on the last step. */
export function tipCursor(count) {
  let i = 0, done = count === 0;
  return {
    get index() { return i; },
    get done() { return done; },
    get last() { return i === count - 1; },
    next() { if (i >= count - 1) done = true; else i++; return i; },
    back() { if (i > 0) i--; return i; },
    skip() { done = true; },
  };
}
