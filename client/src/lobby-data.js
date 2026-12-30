// Account, lobby and pre-deploy numbers and texts for the client (P5.4). The allowed values mirror server/lobby-data.js
// and server/account-data.js (the server is the authority and re-checks everything; tests/lobby-client.test.js keeps
// the two in step). Nothing here is balance: it is the menu's vocabulary.

export const SESSION_KEY = 'starfall.session';   // { token, username, expiresAt } in localStorage; guests have none

export const USERNAME = { min: 3, max: 20, pattern: /^[A-Za-z0-9][A-Za-z0-9_-]*$/ };
export const PASSWORD = { min: 10, max: 128 };

export const ACCOUNT_TEXT = {
  guestsOnly: 'Accounts are off on this server: guests only.',
  signedOut: 'Playing as a guest.',
  signedIn: (name) => `Signed in as ${name}`,
  why: 'An account keeps the gear you win online, and the workshop to improve it. No email needed. Solo works without one.',
  expired: 'Your session has ended. You are playing as a guest.',
  username: `Username: ${USERNAME.min}-${USERNAME.max} letters, digits, - or _`,
  password: `Password: at least ${PASSWORD.min} characters`,
  badUsername: `Usernames are ${USERNAME.min}-${USERNAME.max} letters, digits, - or _, starting with a letter or digit.`,
  badPassword: `Passwords need ${PASSWORD.min} to ${PASSWORD.max} characters.`,
  network: 'Could not reach the server. Try again.',
  failed: 'That did not work. Try again.',
};

export const OPTIONS = {
  map: [['passes', 'The Passes', 'Four lanes'], ['braid', 'The Braid', 'Back doors']],
  budget: [['fresh', 'Fresh', 'No gear'], ['skirmish', 'Skirmish', 'A few pieces'], ['veteran', 'Veteran', 'A full kit'], ['unlimited', 'Unlimited', 'Anything goes']],
  skill: [['recruit', 'Recruit', 'Forgiving'], ['veteran', 'Veteran', 'Fair fight'], ['elite', 'Elite', 'Sharp']],
  fields: [['3', 'Three', 'Short match'], ['5', 'Five', 'Full map']],
  pressure: [['low', 'Low', 'Slow aliens'], ['normal', 'Normal', 'Standard'], ['high', 'High', 'Fast aliens']],
};
export const OPTION_TITLES = { map: 'Map', budget: 'Gear budget', skill: 'Bot skill', fields: 'Control Fields', pressure: 'Alien pressure' };
export const SIZE = { min: 2, max: 10 };
export const NAME_MAX = 24;
export const DEFAULT_SETTINGS = { budget: 'skirmish', size: 5, skill: 'veteran', fields: '5', pressure: 'normal', map: 'passes' };

export const LOBBY_UI = {
  pollMs: 3000,
  title: 'Match browser',
  empty: 'No matches yet. Create one.',
  offline: 'Could not load the match list.',
  states: { waiting: 'Waiting', playing: 'Playing', ended: 'Ended' },
  nameLabel: 'Match name (optional)',
  sizeLabel: (n) => `${n} v ${n}`,
  fullText: 'Full',
  watch: 'Watch',
  watchTitle: 'Watch without a seat, and chat as a spectator. Once people play in a match you see it about a minute late, and you cannot join it afterwards.',
  watching: (n) => `${n} watching`,
  waiting: (s) => `The broadcast runs behind the battle. It starts in ${s} s.`,
  spectatorEnded: 'That battle is over.',
  errors: {
    name: `Match names are at most ${NAME_MAX} characters.`,
    size: `Team size is a whole number from ${SIZE.min} to ${SIZE.max}.`,
    option: 'Pick a value for every setting.',
    unknown: 'Something about those settings is not allowed.',
  },
  generic: 'The lobby could not do that. Try again.',
  lost: 'The match you were in is gone.',
};
// Texts for a lobby `err` code the server sends without its own wording (the server's `m` wins when present).
export const LOBBY_ERRORS = {
  busy: 'The server is hosting as many matches as it can. Join one from the list, or try again in a few minutes.',
  limit: 'You already have a match running. Join it or wait for it to close.',
  rate: 'Too many lobby requests. Slow down a little.',
  guest: 'Sign in to create a match.',
  invalid: 'Those match settings are not allowed.',
  unknown: 'That match does not exist any more.',
  full: 'That match is full.',
  closed: 'That match has closed.',
  busyself: 'Leave your current match first.',
  bad: 'That request makes no sense.',
  bring: 'Your gear could not be brought.',
  kicked: 'You were removed from that match, so you cannot rejoin it for a while.',
  watched: 'You have watched this battle, so you cannot join it. You can play in the next one, or in another match.',
  playing: 'You are playing in this battle, so you cannot watch it. If somebody else on your network is playing, their seat blocks this too.',
  crowded: 'That match has all the spectators it can take.',
  nowatch: 'Watching is off on this server.',
  updating: 'The server is about to restart for an update, so no new match can start. Try again in a few minutes, or play solo.',
};

export const PREDEPLOY = {
  title: 'Pre-deploy',
  budgetLine: (label, value) => (value === Infinity ? `Gear budget: ${label} (no limit)` : `Gear budget: ${label} (rating ${value})`),
  stashTitle: 'Your stash',
  bringNote: 'Pick gear to bring: win and you keep it; lose and it is gone, unless you bank it in the Vault. Leaving early counts as a loss.',
  bringFresh: 'This match starts everyone without gear: you cannot bring any. Everything you find can be drafted if your team wins.',
  meter: (used, budget, n, max) => `Gear ${used.gear} of ${budget === Infinity ? 'no limit' : budget} | modules ${used.modules} of ${budget === Infinity ? 'no limit' : budget} | ${n} of ${max} items`,
  presetLabels: ['Last used', 'Before that', 'Earlier'],
  presetTitle: (n, skipped) => `Select these ${n} item${n === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped: gone, in use or over budget)` : ''}`,
  stashGuest: 'Guests have no stash. Sign in to keep what you win.',
  stashEmpty: 'Your stash is empty.',
  stashError: 'Could not load your stash.',
  catalystsTitle: 'Catalysts',
  deploy: 'Deploy',
  leave: 'Leave match',
};
