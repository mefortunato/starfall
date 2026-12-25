// Words of the training match (DESIGN §17.22; steps: shared/game/training-data.js). Keys come from the live bindings, so a
// rebound key reads right. `slot(id)` is the key of an action on the bar, or null.
import { keyOf, keysOf } from './onboarding-data.js';

export const TRAINING_UI = {
  skip: { code: 'F8', label: 'F8' },
  marker: { color: '#ffb84d', radius: 0.9, height: 60, opacity: 0.42, lift: 2.4, edge: 70 },   // the beam, and how close to the screen's edge its label may go (px)
  text: {
    step: (n, of) => `Training · ${n} of ${of}`,
    skip: 'Skip step',
    metres: (n) => `${n} m`,
    end: { win: 'TRAINING COMPLETE', sub: 'You have fought, built and led. The rest you learn in battle: the enemy fights back there.', again: 'Play a real battle' },
  },
  /** What the marker is called, per step. */
  mark: { move: 'Walk here', sprint: 'Run here', loot: 'Crate', siege: 'Stronghold' },
  done: ['Good.', 'Well done.', 'That is it.', 'Exactly.'],
};

export const TRAINING_TEXT = {
  move: (k) => ({ title: 'Walk to the light', text: `Look around with the mouse and move with ${keysOf(k, ['forward', 'strafeLeft', 'back', 'strafeRight'])}. Click the game if the mouse does not turn your head.` }),
  sprint: (k) => ({ title: 'Now run', text: `Hold ${keyOf(k, 'sprint')} to sprint to the next light. ${keyOf(k, 'jump')} jumps. Sprinting and guarding use the same breath, so save some for the fight.` }),
  strike: () => ({ title: 'Strike', text: 'Walk up to your sparring partner and swing with the left mouse button. A swing takes a moment to land, on whoever is in front of you.' }),
  guard: () => ({ title: 'Guard', text: 'Hold the right mouse button while facing your partner. Raise it just before the blow lands and they stand open for a moment: strike back.' }),
  break: (k, slot) => ({ title: 'Break a guard', text: `Your partner now hides behind a guard, and quick swings bounce off. Use Stagger${slot('melee.stagger') ? ` (${slot('melee.stagger')})` : ' from the action bar'} while they hold it: slower, but it breaks through.` }),
  duel: (k, slot) => ({ title: 'Win the fight', text: `For real this time. Guard, strike back while they are open${slot('melee.dash') ? `, and close the distance with Lunge (${slot('melee.dash')})` : ''}.` }),
  loot: (k) => ({ title: 'Take the loot', text: `Go to the crate and press ${keyOf(k, 'interact')} to pick up what is in it. ${keyOf(k, 'gear')} opens your gear, where you put it on.` }),
  chair: () => ({ title: 'Take command', text: 'Between lives you see this screen. Every team also has a commander who plays from above. Press "Take command of the team".' }),
  hire: () => ({ title: 'Hire a Hauler', text: 'This is your base, and flux (◆) pays for everything. Haulers fetch ore and put up buildings. Press B to hire one.' }),
  build: () => ({ title: 'Build an Armory', text: 'Press 2 (or click it below), then click open ground near your stronghold; R rotates it. Your Hauler walks over and builds it. An Armory unlocks better weapons and units for your soldiers.' }),
  order: () => ({ title: 'Give an order', text: 'Your soldiers go where you point. Right-click the ground to send them there. In a battle, right-click an enemy building to attack it.' }),
  leave: () => ({ title: 'Back to the ground', text: 'The base is in good shape, and the AI takes the chair when nobody sits in it. Press "Leave the chair (fight)" at the bottom.' }),
  deploy: () => ({ title: 'Deploy at the front', text: 'Your team has a Field Relay next to the enemy base, and you will start there. Look over your loadout, then press Deploy.' }),
  siege: () => ({ title: 'Destroy the stronghold', text: 'This wins every battle. Get past the guard and swing at the enemy stronghold until it falls. Here it is nearly down already.' }),
};
