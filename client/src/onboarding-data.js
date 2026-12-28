// First-run tips and the "How to play" text (R0.4). Pure data and functions, importable in node for tests; the DOM is in
// onboarding.js. Key names come from the live bindings, so a rebound key shows correctly. Copy is short and plain.

import { comboLabel, defaultBindings } from './keybinds.js';
import { SLOT_NAMES } from './controls-data.js';
import { PROFESSIONS } from '../../shared/game/professions-data.js';
import { ROLE_LABEL, cardBlurb } from './profession-picker.js';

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
      : `Move with ${move}; ${keyOf(k, 'sprint')} sprints and ${keyOf(k, 'jump')} jumps. The mouse looks around and its wheel zooms out to third person; Esc lets go of it.` },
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
    { title: 'The match', paras: ['Each side has a commander who builds the base from above and soldiers who fight on foot, in first or third person. Destroy the enemy stronghold to win. Empty seats are filled by AI, commander included.'] },
    { title: 'As a soldier', tips: soldierTips(k, touch) },
    { title: 'As the commander', tips: commanderTips() },
  ];
}

/** The How to play page of the menu: longer than the panel, for reading before a battle. Keys come from `k`, the bindings. */
export function guide(k) {
  return {
    goal: 'Two teams, two bases, one rule: the team whose soldiers destroy the enemy stronghold wins. Every seat on both sides can be a person or the AI, so a battle is always full.',
    battle: [
      ['Deploy', 'Pick a unit and a place to start. Better units cost credits, which you earn by fighting, and buildings your commander puts up.'],
      ['Grow', 'The commander spends flux on buildings. Extractors on glowing wells and Haulers fetching ore bring more of it.'],
      ['Take ground', 'Hold the Control Fields, clear the beasts\' camps for gear, and meet the enemy on the lanes between the bases.'],
      ['Break through', 'Gather the team, get past the turrets and walls, and bring the stronghold down.'],
    ],
    seats: [
      { title: 'Soldier', text: 'On foot, in first or third person, with a blade in hand. You fight, find gear, level up, and pick a profession that decides what else you can do.' },
      { title: 'Commander', text: 'From above. You build the base, research, train units of your own and tell the soldiers where to go. One per team; the AI does it if nobody wants to.' },
    ],
    duel: [
      ['A guard stops a swing', 'Raise it just in time and whoever struck you stands open for a moment.'],
      ['Stagger breaks a guard', 'It is slow, but a guard does not help against it.'],
      ['A swing stops a Stagger', 'Hit first, while they wind up, and it never lands.'],
    ],
    professions: Object.values(PROFESSIONS).map((p) => ({ name: p.name, role: ROLE_LABEL[p.role], text: cardBlurb(p) })),
    keys: [
      { title: 'Soldier', rows: [
        [keysOf(k, ['forward', 'strafeLeft', 'back', 'strafeRight']), 'Move'], [keyOf(k, 'sprint'), 'Sprint'], [keyOf(k, 'jump'), 'Jump'],
        ['Left mouse', 'Attack'], ['Right mouse', 'Guard (hold)'], ['Wheel', 'First or third person'], [slotKeys(k), 'Actions on the bar'], [keyOf(k, 'interact'), 'Pick up, open, use'],
        [keyOf(k, 'targetNext'), 'Mark an enemy'], [keyOf(k, 'gear'), 'Your gear'], [keyOf(k, 'perksPanel'), 'Your perks'], [keyOf(k, 'actionBook'), 'All your actions'],
      ] },
      { title: 'Commander', rows: [
        ['1-9 0', 'Pick a building'], ['Left mouse', 'Place it, select'], ['R', 'Rotate it'], ['B', 'Hire a Hauler'], ['Right mouse', 'Order soldiers or units'],
        ['W S', 'Pan'], ['A D', 'Turn the view'], ['Wheel', 'Zoom'], ['Space', 'Back to your base'],
      ] },
    ],
  };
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

// ---------------------------------------------------------------- the training match and the first visit

export const TRAINING_KEY = 'starfall.training';
/** What a browser that has played before holds; any of them means "not new". */
const PLAYED_KEYS = ['starfall.name', 'starfall.soloSeed', 'starfall.role', 'starfall.team', TIPS_KEY];

/** How far this browser's player got with training: null (never asked), 'later', 'started' or 'done'. */
export function trainingState(store) {
  try {
    const v = JSON.parse(store?.getItem(TRAINING_KEY) ?? 'null');
    return ['later', 'started', 'done'].includes(v) ? v : null;
  } catch { return null; }
}

/** Remember it; 'done' stays done. A finished training also covers the first-run tips of both seats. */
export function setTraining(store, value) {
  if (trainingState(store) === 'done') return;
  try { store?.setItem(TRAINING_KEY, JSON.stringify(value)); } catch { /* private mode or full */ }
  if (value === 'done') for (const seat of SEATS) markTipsSeen(store, seat);
}

/** Is this the first time the game is opened here? Then the page offers the training before anything else. */
export function firstVisit(store) {
  try { return trainingState(store) === null && PLAYED_KEYS.every((k) => !store?.getItem(k)); } catch { return false; }
}
