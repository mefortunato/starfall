// The three permanent combat toggles (H.1): Auto-attack, Persistent auto-attack and Auto-target closest. They are HUD buttons
// beside the action bar (actionbar.js), not hotbar actions: they take no slot and cannot be removed. Each reads and writes the
// one source of truth (game.attackOn / game.targeting for auto-attack, game.autoAttack for the two options), and has a key
// command in keybinds.js (Q, J, U by default). Pure data and small functions, so they can be tested without a browser.

import { AUTO_OPTIONS } from './systems/auto-attack.js';

const option = (key) => AUTO_OPTIONS.find((o) => o.key === key);

export const COMBAT_TOGGLES = [
  {
    id: 'attack', cmd: 'attack', label: 'Attack', name: 'Auto-attack',
    desc: 'Start or stop attacking your target with the weapon in hand.',
    isOn: (g) => !!g.attackOn,
    flip: (g) => g.targeting.toggleAttack(),
  },
  {
    id: 'persist', cmd: 'persistAttack', label: 'Persist', name: option('persist').name, desc: option('persist').desc,
    isOn: (g) => !!g.autoAttack?.persist,
    flip: (g) => g.autoAttack.toggle('persist'),
  },
  {
    id: 'auto', cmd: 'autoTarget', label: 'Closest', name: option('auto').name, desc: option('auto').desc,
    isOn: (g) => !!g.autoAttack?.auto,
    flip: (g) => g.autoAttack.toggle('auto'),
  },
];

/** The toggle a key command stands for, or null. */
export const toggleForCommand = (cmd) => COMBAT_TOGGLES.find((t) => t.cmd === cmd) || null;
