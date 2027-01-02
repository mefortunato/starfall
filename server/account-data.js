// Tunables for accounts, sessions, rate limits and the stash (DESIGN §2, §11). Balance and policy live here,
// not in the logic. STASH_CAP is repeated in migration 002's trigger as a second line of defence; a test checks they match.

export const STASH_CAP = 60;       // items per account
export const PRESETS = { max: 3 }; // loadout presets kept per account (P5.5, DESIGN §5)
export const CATALYST_CAP = 99;    // of each family
export const CATALYST_FAMILIES = ['assault', 'breach', 'precision', 'bulwark', 'support', 'hunter', 'field', 'mobility', 'command'];

export const FRIENDS = {
  max: 100,            // friends and requests you have sent, together
  maxIncoming: 50,     // requests waiting on one account; more are refused
  onlineMs: 90e3,      // seen this recently (the menu asks every FRIENDS_UI.pollMs) counts as online
  maxTracked: 20000,   // accounts whose last visit is remembered (in memory)
  limit: { max: 20, windowMs: 10 * 60e3, lockMs: 60e3, maxLockMs: 15 * 60e3 }, // requests sent and removals, per account
};

export const PARTY = {
  max: 5,              // members and open invites, together
  maxWaiting: 5,       // invites waiting on one account from different parties
  inviteMs: 5 * 60e3,  // an invite nobody answers runs out
  onlineMs: 90e3,      // asked this recently counts as around (a seat is kept for them)
  dropMs: 5 * 60e3,    // not heard from this long, and in no battle: out of the party
  sweepMs: 5e3,
  seatHoldMs: 90e3,    // after the first member takes a seat, how long seats beside them are kept for the rest
  splitText: "Your party's side is full, so you are on the other one.",
  maxChat: 200, chatKept: 30,
  inviteLimit: { max: 15, windowMs: 5 * 60e3, lockMs: 60e3, maxLockMs: 10 * 60e3 },
  chatLimit: { max: 8, windowMs: 10e3, lockMs: 5e3, maxLockMs: 60e3 },
};

export const USERNAME = { min: 3, max: 20, pattern: /^[A-Za-z0-9][A-Za-z0-9_-]*$/, reserved: ['admin', 'administrator', 'root', 'system', 'server', 'moderator', 'mod', 'staff', 'bot', 'guest', 'starfall', 'commander'] };
export const PASSWORD = { min: 10, max: 128, common: ['password12', 'password123', '1234567890', '0123456789', 'qwertyuiop', 'iloveyou12', 'letmein1234', 'starfall123', 'passw0rd123'] };

// scrypt: N=2^14, r=8, p=1 is 16 MiB per hash, under Node's default 32 MiB maxmem. The parameters are stored in each
// hash string, so they can be raised later and old hashes still verify.
export const SCRYPT = { N: 16384, r: 8, p: 1, keyLen: 64, saltLen: 16 };

export const SESSION = {
  ttlMs: 30 * 24 * 3600 * 1000, // fixed lifetime, no sliding window: stolen tokens always die
  maxPerAccount: 10,            // the oldest is dropped beyond this
  tokenBytes: 32,
  cookie: 'sf_session',
};

// Rate limits are in memory and per process. `max` failures (or attempts) inside `windowMs` lock the key out
// for `lockMs`, doubling on each repeat up to `maxLockMs`.
export const LIMITS = {
  loginIp: { max: 20, windowMs: 15 * 60e3, lockMs: 60e3, maxLockMs: 15 * 60e3 },
  loginUser: { max: 8, windowMs: 15 * 60e3, lockMs: 60e3, maxLockMs: 15 * 60e3 },
  registerIp: { max: 5, windowMs: 3600e3, lockMs: 10 * 60e3, maxLockMs: 3600e3 },
  maxTrackedKeys: 20000,
};

// Account bans and the admin's report screen (server/bans.js).
export const BANS = { maxDays: 3650, maxReason: 200, reportsShown: 100 };
