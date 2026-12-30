// Public-play limits and ops numbers (R0.7, R0.8). Defaults are small on purpose; every one can be overridden by an
// environment variable (see loadConfig in config.js and docs/DEPLOY.md). Numbers live here, not in the server logic.

export const LIMITS = {
  maxPlayers: 20,          // people in the match (bots fill the rest); MAX_PLAYERS
  maxConnections: 40,      // open sockets, joined or not; MAX_CONNECTIONS
  perAddressConnections: 6, // open sockets from one address (kept in memory only)
  connectBurst: 8,         // new connections one address may open at once...
  connectPerMin: 20,       // ...then this many per minute
  messageBurst: 120,       // per socket: a burst of messages...
  messagesPerSec: 60,      // ...then this many per second (a client sends about 20 movement updates a second)
  dropsBeforeKick: 200,    // messages dropped for rate before the socket is closed
  maxMessageBytes: 8192,   // largest message the server reads (ws closes the socket with code 1009 beyond it)
  wsCompression: true,     // permessage-deflate with ws defaults (context takeover): ~87% less snapshot traffic for ~0.2% of a core and ~250 KB per socket; WS_COMPRESSION=0 turns it off
  idleMs: 10000,           // ping interval; a socket that misses one pong is dropped
  shutdownMs: 4000,        // clean shutdown: wait this long for sockets to close before forcing it
  drainMinutes: 0,         // wait for matches on SIGTERM; off unless the host waits too (deploy/compose.yaml sets 45); DRAIN_MINUTES
  drainPollMs: 500,        // how often a waiting server looks whether the matches are done
  logEveryMs: 60000,       // connection-count summary line
};

export const FEEDBACK = {
  dir: 'data',              // FEEDBACK_DIR; holds feedback.jsonl and its rotated copies
  file: 'feedback.jsonl',
  maxFileBytes: 1_000_000,  // rotate when the file would pass this
  keepFiles: 5,             // feedback.jsonl, .1 ... .4: about 5 MB at most
  maxBodyBytes: 16_384,     // largest POST body
  maxText: 2000,
  maxContact: 120,
  maxErrors: 20, maxErrorLen: 300,
  maxNotes: 5, maxNoteLen: 120,
  maxUa: 200,
  perAddress: 5,            // reports one address may send...
  perAddressWindowMs: 600_000, // ...in this window
  perHour: 200,             // all addresses together
  categories: ['bug', 'idea', 'other'],
};

/** Texts the client shows when the server refuses a connection (message `refused`, field `reason`). */
export const REFUSED_TEXT = {
  off: 'Online is off on this server. Play solo instead.',
  closed: 'The server is restarting. Try again in a minute, or play solo.',
  full: 'The server is full right now. Try again in a few minutes, or play solo.',
  busy: 'Too many connections from your network. Wait a minute and try again, or play solo.',
  rate: 'You are sending too fast. Reload the page to reconnect.',
};

/** Workshop actions and previews per account (P6.2): `max` calls inside `windowMs` lock the account out for `lockMs` (doubling, up to `maxLockMs`). */
export const WORKSHOP_LIMIT = { max: 60, windowMs: 60e3, lockMs: 20e3, maxLockMs: 5 * 60e3 };
