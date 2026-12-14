// Q.4b: what a player may choose for how their soldier looks to everyone. The client's `join` may carry
// `look: { body: 'm' | 'f', helm: <helm id> }`; the match keeps only the values on these lists (never trust client input), the roster
// entry carries the result, and a field that is missing or unknown falls back to the client's seeded pick (client/src/q-race-data.js pickLook).
// The helm ids must be the ones the client can draw (Q_HELMS); tests/look.test.js keeps the two lists in step with Q_RACE_LOOK.

export const LOOK_BODIES = ['m', 'f'];

/** Per race: the helm ids a player may pick (a closed and an open one at least). */
export const LOOK_HELMS = {
  terran: ['closed', 'open'],
  graven: ['brute', 'bruteOpen'],
  lumen: ['node', 'nodeClosed'],
  kestrel: ['scout', 'scoutOpen'],
};

/** The validated look of a join message: { body?, helm? } with only allowed values, or null when nothing valid was sent. */
export function cleanLook(raceId, look) {
  if (!look || typeof look !== 'object' || Array.isArray(look)) return null;
  const out = {};
  if (typeof look.body === 'string' && LOOK_BODIES.includes(look.body)) out.body = look.body;
  const helms = Object.hasOwn(LOOK_HELMS, raceId) ? LOOK_HELMS[raceId] : null;
  if (helms && typeof look.helm === 'string' && helms.includes(look.helm)) out.helm = look.helm;
  return Object.keys(out).length ? out : null;
}
