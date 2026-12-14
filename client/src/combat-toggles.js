// The two permanent combat buttons (DESIGN §16.8, replacing H.1's three): Combat (shows Idle or the fighting target's name;
// engages, switches or leaves like the Q key) and Chain (chain combat on / off). They are HUD buttons beside the action bar
// (actionbar.js), not hotbar actions: they take no slot and cannot be removed. Each reads and writes the one source of truth
// (game.engaged / game.targeting for combat, game.combatOptions for chain), and has a key command in keybinds.js (Q, U by
// default). Pure data and small functions, so they can be tested without a browser.

import { CHAIN_OPTION } from './systems/auto-attack.js';

export const COMBAT_TOGGLES = [
  {
    id: 'combat', cmd: 'attack', label: 'Combat', name: 'Combat',
    desc: 'Engage your aim (or, with none, the closest enemy in sight); with another target aimed while fighting, switch to it; otherwise leave combat.',
    isOn: (g) => !!g.engaged,
    state: (g) => (g.engaged ? g.targeting?.describe?.(g.engaged)?.name || 'Engaged' : 'Idle'),
    flip: (g) => g.targeting.engageKey(),
  },
  {
    id: 'chain', cmd: 'chain', label: 'Chain', name: CHAIN_OPTION.name, desc: CHAIN_OPTION.desc,
    isOn: (g) => !!g.combatOptions?.chain,
    state: (g) => (g.combatOptions?.chain ? 'ON' : 'OFF'),
    flip: (g) => { if (!g.inputMode?.noTabCombat) g.combatOptions.toggle(); },   // aim mode: Chain does nothing
  },
];

/** The toggle a key command stands for, or null. */
export const toggleForCommand = (cmd) => COMBAT_TOGGLES.find((t) => t.cmd === cmd) || null;
