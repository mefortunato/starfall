// Attack timing bar (A.6): constants, option metadata and storage key.
// Pure logic lives in attack-bar-logic.js; DOM/HUD integration in attack-bar.js.

export const ATTACK_BAR_OPTION = {
  key: 'starfall.attackBar',
  name: 'Attack timing bar',
  desc: 'Show a small weapon cooldown and reload bar below the crosshair in tab and aim mode.',
};

export const ATTACK_BAR = {
  pulseSec: 0.16, // s the bar flashes after each attack
};
