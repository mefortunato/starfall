// Tunables and button layouts of controller support (gamepad.js). Buttons are the browser's "standard" gamepad mapping,
// named as on an Xbox pad (PlayStation: A = cross, B = circle, X = square, Y = triangle, LB/RB = L1/R1, LT/RT = L2/R2).

export const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right'];

// Windows on top of the ones that already free the mouse (AIM_UI.panels): while one is open the pad moves the pointer.
export const EXTRA_PANELS = ['.pr-sheet', '.so-back'];

export const PAD = {
  deadzone: 0.16,          // stick travel ignored around the centre
  press: 0.4,              // a trigger counts as pressed past this
  lookYaw: 3.2,            // rad/s the view turns at full right stick (times the player's sensitivity)
  lookPitch: 2.0,
  lookCurve: 1.8,          // exponent on the stick: fine aim near the centre
  cursorSpeed: 900,        // px/s of the pointer at full left stick
  scrollSpeed: 900,        // px/s at full right stick in menus and windows
  panSpeed: 1.1,           // commander: camera pan per second, as a share of the camera's height (as the keys)
  turnSpeed: 1.6,          // commander: rad/s on LB / RB
  zoomSpeed: 1.2,          // commander: height doubles or halves in about this many seconds on LT / RT
  zooms: [0, 3.5, 7],      // soldier: camera distances R3 steps through (0 = first person)
  sensitivity: { min: 0.4, max: 2, step: 0.1, def: 1 },
};

// Soldier: a button does a key-binding command (keybinds.js ids, so remapped keys follow), or one of the pad's own things
// (fire, guard, sprint, zoom, pointer, menu).
export const SOLDIER = {
  A: 'jump', B: 'clearTarget', X: 'interact', Y: 'targetNext', LT: 'guard', RT: 'fire',
  L3: 'sprint', R3: 'zoom', Back: 'pointer', Start: 'menu',
  Up: 'healNext', Down: 'gear', Left: 'commandMenu', Right: 'markFocus',
};
// Held LB or RB turns the face buttons and the d-pad into the action bar.
export const CHORD_ORDER = ['A', 'B', 'X', 'Y', 'Up', 'Right', 'Down', 'Left'];
export const CHORDS = {
  LB: ['slot.1', 'slot.2', 'slot.3', 'slot.4', 'slot.5', 'slot.6', 'slot.7', 'slot.8'],
  RB: ['slot.9', 'slot.R', 'slot.F', 'slot.V', 'slot.B', 'slot.G', 'markSquad', 'scores'],
};

// Text of the Controls screen: [button(s), what it does].
export const HELP = {
  'On foot': [
    ['Left stick', 'Move (click: sprint until you stop)'], ['Right stick', 'Look (click: first / third person)'],
    ['RT / LT', 'Attack / guard'], ['A / B', 'Jump / clear the mark'], ['X / Y', 'Interact / mark the next enemy'],
    ['D-pad', 'Up: weakest teammate. Down: gear. Left: team command. Right: team focus'],
    ['Hold d-pad left, then A / B', 'Pick a team command; let go to send it'],
    ['LB + A B X Y, d-pad', 'Action slots 1 to 8'], ['RB + A B X Y, d-pad', 'Slots 9 R F V B G, squad mark, scoreboard (hold)'],
    ['Back / Start', 'Pointer for the HUD / game menu'],
  ],
  'Menus and windows': [
    ['Left stick', 'Move the pointer'], ['D-pad', 'Jump to the next button'], ['A / B', 'Click / close or back'],
    ['Right stick', 'Scroll'], ['X', 'Right click (clear a slot, drop an item); deploys while waiting'],
    ['D-pad left / right on a list or slider', 'Change it'], ['LB / RB, Y (dead or watching)', 'Change who you watch, follow or fly'],
  ],
  Commander: [
    ['Left stick', 'Pointer (the screen edge pans)'], ['Right stick', 'Pan'], ['LB / RB', 'Turn'], ['LT / RT', 'Zoom out / in'],
    ['A / X', 'Select or place / order'], ['B', 'Cancel'], ['Y', 'Back to the stronghold'], ['L3 / R3', 'Clear order / rotate building'],
    ['D-pad', 'Jump to the build and power buttons'],
  ],
};

export const PAD_HELP_LINE = 'RT attack · LT guard · LB/RB + buttons: actions · Y mark · X use · Back pointer · Start menu';
