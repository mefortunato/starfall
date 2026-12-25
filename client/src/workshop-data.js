// Workshop screen vocabulary (P6.3): mode names, texts and timings. Not balance: costs, ranges and results come from the server's
// preview (shared/game/workshop-data.js is the authority). tests/workshop-client.test.js keeps the endpoint names in step.

export const MODES = ['merge', 'fuse', 'reroll', 'salvage'];

export const MODE_INFO = {
  merge: { label: 'Merge', blurb: 'Combine two copies of the same item and tier into one a tier higher.', slots: [['a', 'First copy'], ['b', 'Second copy']], confirm: 'Merge' },
  fuse: { label: 'Fuse', blurb: 'Move one trait from a donor onto a target. The donor is used up.', slots: [['target', 'Target'], ['donor', 'Donor (used up)']], confirm: 'Fuse' },
  reroll: { label: 'Reroll', blurb: 'Roll one trait of an item again, anywhere in its range.', slots: [['item', 'Item']], confirm: 'Reroll' },
  salvage: { label: 'Salvage', blurb: 'Break an item into a catalyst of one of its families.', slots: [['item', 'Item (used up)']], confirm: 'Salvage' },
};

export const WORKSHOP_PATH = { preview: '/api/workshop/preview', action: (mode) => `/api/workshop/${mode}` };

/** Catalyst families in display order, with the wildcard last (names for the ones the stash reports). */
export const CATALYST_FAMILIES = ['assault', 'breach', 'precision', 'bulwark', 'support', 'hunter', 'field', 'mobility', 'command'];
export const CATALYST_NAMES = { assault: 'Assault', breach: 'Breach', precision: 'Precision', bulwark: 'Bulwark', support: 'Support', hunter: 'Hunter', field: 'Field', mobility: 'Mobility', command: 'Command' };

export const STASH_SLOTS = 60;      // used only when the server does not report `cap`
export const CATALYST_CAP = 99;     // the same
export const PREVIEW_DEBOUNCE_MS = 350;   // the server allows 60 workshop calls a minute, previews included
export const RATE_RETRY_MIN_MS = 1000;

export const WORKSHOP_TEXT = {
  title: 'Workshop',
  open: 'Workshop',
  signIn: 'Sign in',
  guest: 'Sign in to use the workshop. Your stash and catalysts belong to your account.',
  noAccounts: 'The workshop needs accounts, which are off on this server (guests only).',
  loading: 'Loading your stash...',
  loadFailed: 'Could not load your stash. Try again.',
  stashTitle: 'Stash',
  catalystTitle: 'Catalysts',
  empty: 'Your stash is empty. Win a draft pick to find gear.',
  emptySlot: 'Empty',
  pickHint: 'Pick items from your stash.',
  slotEmpty: 'Tap an item in your stash',
  clear: 'Clear',
  locked: 'In a running match',
  lockedNote: 'That item is in a running match. Try again when the match ends.',
  traitTitle: 'Trait',
  traitPick: 'Choose a trait.',
  keepTitle: (n) => `Keep ${n} trait${n === 1 ? '' : 's'}`,
  keepPick: (n) => `Too many traits for the new tier: choose exactly ${n} to keep.`,
  familyTitle: 'Pay with family',
  previewing: 'Checking...',
  working: 'Working...',
  notAffordable: (missing) => `Not affordable: missing ${missing}`,
  rate: (s) => `Too many requests: waiting ${s} s.`,
  network: 'Could not reach the server. Try again.',
  failed: 'That did not work. Try again.',
  back: 'Back',
  refresh: 'Refresh',
};
