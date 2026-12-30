// Lobby numbers and allowed values (P5.2, DESIGN §5 and §13): what a match's settings may be, their defaults, and the
// caps on how many matches a server holds. Balance and ops numbers live here, not in lobby.js. Every cap can be
// overridden by an environment variable (see config.js and docs/DEPLOY.md).

/**
 * Settings a match can be created with. Each key maps public ids (what travels in messages and listings) to the value
 * the Match gets. `gearBudget` Infinity (Unlimited) cannot travel in JSON, so the public id is 'unlimited'.
 */
export const SETTING_OPTIONS = {
  budget: { fresh: 0, skirmish: 8, veteran: 24, unlimited: Infinity },           // gear rating per player (DESIGN §5)
  skill: { recruit: 0.25, veteran: 0.5, elite: 0.8 },                            // bot skill 0..1
  fields: { 3: 3, 5: 5, auto: true },                                            // Control Fields; 'auto' = the seed picks (the default public match)
  pressure: { low: 'low', normal: 'normal', high: 'high' },                      // alien escalation speed
  map: { passes: 'passes', braid: 'braid' },                                     // the lane layout (shared/game/lanes-data.js MAPS)
};
// 'auto' fields is for the server's default match only; a creator picks 3 or 5.
export const CREATOR_FIELDS = ['3', '5'];

export const SIZE = { min: 2, max: 10 };   // soldiers per team (humans and bots)

/** Defaults for a created match (DESIGN §5). */
export const SETTING_DEFAULTS = {
  budget: 'skirmish', size: 5, skill: 'veteran', fields: '5', pressure: 'normal', map: 'passes',
};

/**
 * Settings that older clients still send (C.1 removed the economy and construction options: there is one of each; `combat` chose between Tab combat and aiming). They are
 * accepted and ignored, so an old client's create message is not refused.
 */
export const RETIRED_SETTINGS = ['economy', 'construction', 'combat'];

/** Fields a create message may carry besides `settings`. Anything else is ignored. */
export const NAME = { max: 24, fallback: 'Match' };

/** Ops numbers. Overridable: MAX_MATCHES, LOBBY_GUEST_CREATE, MATCHES_PER_ADDRESS, EMPTY_CLOSE_SECONDS, ENDED_CLOSE_SECONDS. */
export const LOBBY = {
  maxMatches: 4,              // matches held at once, the default public match included
  guestCreate: true,          // may a guest (no account) create a match
  perAddressMatches: 1,       // live matches one address (or account) may have created at once
  createBurst: 3,             // match creations one address may attempt at once...
  createPerMin: 3,            // ...then this many per minute
  emptyCloseSeconds: 60,      // a non-default match with nobody connected is closed after this long (also the rejoin grace)
  endedCloseSeconds: 30,      // a non-default finished match is closed this long after it ended (the end screen)
  messageBurst: 8,            // lobby messages per socket: a burst...
  messagesPerSec: 2,          // ...then this many per second (a lobby screen polls about once every 3 s)
  tickBudgetMs: 40,           // one scheduler pass runs matches until this much time has passed (a tick period is 50 ms)
  maxOwedTicks: 3,            // ticks a starved match may owe; more are dropped (it runs slower than real time, never in a burst)
  listMax: 50,                // rows in a listing
  draftMaxSeconds: 400,       // a finished match whose draft is still running after this long is drafted out with automatic picks and saved
};

/**
 * Spectators (server/spectate.js, DESIGN §17.23). Two limits keep what they see out of the battle: the stream runs `delay`
 * seconds behind the match once a person plays in it, and whoever has seen a played match cannot take a seat in it.
 * Overridable: SPECTATE_DELAY_SECONDS (0 = live), MAX_SPECTATORS (0 = no watching), SPECTATE_ADDRESS_LOCK (0 = accounts only).
 */
export const SPECTATE = {
  delay: 60,            // seconds behind the match
  perMatch: 8,          // people watching one match
  addressLock: true,    // guests are recognised by their address; off: housemates may watch and play the same match (and so may cheats)
  keyEvery: 2,          // seconds between the full states a stream can start from
  chatBurst: 3, chatPerSec: 0.25,   // what one spectator may say to everybody: a few lines at once, then one every 4 s
  chatSlow: 'You are writing too fast. Wait a few seconds.',
};

// Saved battles (server/replays.js, DESIGN §17.24). The recording itself: shared/game/replay-data.js.
export const REPLAYS = {
  keep: 40,             // battles; the oldest go first (REPLAYS_KEEP, 0 = save nothing)
  maxMb: 400,           // all of them together (REPLAYS_MAX_MB); one is about 1 MB per 8 minutes
  listMax: 40,
  burst: 12, perMin: 12, // downloads per address
};

/** Texts the client shows for a lobby `err` (field `code`). */
export const LOBBY_TEXT = {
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

/** What the people in a match are told while an update waits for them (lobby.js drain, config drainMinutes). */
export const DRAIN_TEXT = {
  waiting: 'A game update is ready. The server will restart after this match.',
  over: 'The server restarts for the game update in about half a minute.',
};
