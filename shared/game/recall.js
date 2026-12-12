// Pure rules of the Recall Beacon (N.9): who may use it in combat, its channel, what it costs. No match state here, so the
// system (systems/recall.js), the bots and the client use the same code. Numbers: recall-data.js.

import { RECALL as R } from './recall-data.js';

/** The pair key "race.profession" of a soldier. */
export const pairOf = (p) => `${p?.race ?? ''}.${p?.prof ?? ''}`;

/** May this soldier use the beacon in combat (the one race x profession exception)? */
export const combatException = (p, RC = R) => RC.combatPairs.includes(pairOf(p));

/** The channel time in seconds for this soldier. */
export function channelFor(p, RC = R) {
  return (combatException(p, RC) && RC.pairTricks?.[pairOf(p)]?.channel) || RC.channel;
}

/** Does a hit of `dmg` hp interrupt this soldier's channel? */
export function damageBreaks(p, dmg, RC = R) {
  if (!(dmg > 0)) return false;
  const below = combatException(p, RC) ? RC.pairTricks?.[pairOf(p)]?.damageBelow ?? 0 : 0;
  return dmg >= below;
}

/** Is the team's tech enough (a Set of structure types)? */
export const unlocked = (tech, RC = R) => RC.req.every((r) => tech.has(r));

/** Would a bot with `credits` buy one (a luxury: it keeps `reserve` credits spare)? */
export const botBuys = (credits, reserve, RC = R) => credits >= RC.cost + reserve;
