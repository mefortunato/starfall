// The words and the key of the practice yard's dummy mode (systems/practice.js). Its numbers: shared/game/practice-data.js.

export const PRACTICE_UI = {
  key: 'F9', keyLabel: 'F9',
  name: 'Training dummy',
  setup: 'Setup and gear', actions: 'Action book', duel: 'Duel a rival', close: 'Close',
  help: 'Try your actions on the dummy. N arranges your hotbar (saved for this profession), F9 changes profession and gear, Esc opens the menu.',
  meter: (hp, max, last, total) => `${hp} / ${max} hp · last hit ${last} · ${total} in 10 s`,
  soldier: 'Your soldier', profession: 'Profession', rank: 'Extra moves', ranks: ['None', 'Rank I', 'Rank II', 'Rank III'], unit: 'Unit', gun: 'Gun', mender: 'Nano Mender', grenades: 'Grenades',
  yesNo: [{ value: 0, text: 'No' }, { value: 1, text: 'Yes' }],
  dummy: 'The dummy', guard: 'Guard', guards: [{ value: 0, text: 'Stands open' }, { value: 1, text: 'Holds its guard up' }], gap: 'Distance', metres: (n) => `${n} m`,
  gear: 'Gear', tier: 'Catalog tier', nothing: 'Nothing', stash: 'Your stash', catalog: (tier) => `Catalog (free, ${tier})`,
  slots: { head: 'Head', shoulders: 'Shoulders', chest: 'Chest', hands: 'Hands', legs: 'Legs', feet: 'Feet', cortex: 'Cortex', optic: 'Optic', spine: 'Spine', mod: 'Weapon mod', program: 'Program', utility: 'Utility' },
  signIn: 'Sign in on the menu to wear items from your workshop stash.', emptyStash: 'Your workshop stash is empty.', noStash: 'Could not load your stash.',
};
