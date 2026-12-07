// Focus marks (N.10d, DESIGN §17.10 item 5): every number of the mark, the bots' preference and their own marking, and the
// one race x profession pair that re-targets onto it (read from the synergy table, `tricks.followFocus`). Pure data; the
// rules are in focus.js, the server half in systems/focus-mark.js, the client half in client/src/systems/focus-marks.js.

import { SYNERGIES } from './synergies-data.js';

/** { 'race.profession': { range? } } of the synergy entries that carry `tricks.followFocus` (exactly one: Kestrel Deadeye). */
const FOLLOW_TRICKS = Object.fromEntries(Object.entries(SYNERGIES)
  .filter(([, e]) => e.tricks?.followFocus).map(([k, e]) => [k, { ...e.tricks.followFocus }]));

export const FOCUS = {
  expire: 20,                 // s a mark lasts (it also ends when the target dies or leaves)
  teamCap: 3,                 // active marks per team; a new one past the cap drops the oldest
  perMarker: 1,               // active marks per marker (a new mark replaces the marker's old one)
  rate: { count: 4, window: 10 }, // marks a sender may place per window (s); the `focus` command counts as a command instead
  kinds: ['player', 'alien', 'structure'], // what may be marked: an enemy soldier, an alien (camp bosses included), an enemy structure
  refusals: {
    sender: 'You cannot mark now.',
    target: 'Mark an enemy soldier, creature or structure.',
    cloaked: 'You cannot mark a cloaked enemy.',
    rate: 'Too many marks. Wait a moment.',
  },

  // Bots: with the obedience roll passed (commands.js, as for a `focus` command from the marker's role), a marked enemy in
  // view gets this much added to its target score (bots-data.js TARGETING: a soldier is ~100 minus 0.55 per m).
  bot: {
    weight: 45,
    // Bots mark too (so solo play and AI-only matches use marks): a bot fighting one of these marks it when allies are near.
    mark: {
      think: 1.5,             // s between looks (all bots of the match at once)
      chance: 0.35,           // per look, per eligible bot (seeded rng); a field commander bot x fieldMul
      fieldMul: 2,
      cooldown: 25,           // s between two marks of one bot
      allies: 1,              // at least this many teammates within allyRange of the bot
      allyRange: 30,
      within: 60,             // m: only a target this close to the bot
      what: { player: true, boss: true, turret: true, goal: true }, // soldiers, camp bosses / Broodmothers / the Tyrant, turrets, its goal structure
      bosses: ['broodmother', 'tyrant'], // alien types worth a mark (a camp boss is marked whatever its type)
    },
  },

  // The unique auto-focus pair (DESIGN §17.10: Kestrel Deadeye). With the chain option (the auto-attack option) on, its
  // fighting target switches to a team mark in weapon range and line of sight (the nearest such mark).
  follow: {
    pairs: Object.keys(FOLLOW_TRICKS),
    pairTricks: FOLLOW_TRICKS,
    every: 0.25,              // s between checks
    again: 4,                 // s before the same soldier is switched back onto the same mark after leaving it
    botWeight: 1000,          // a carrier bot's target score for a mark it can hit (wins over everything but a Taunt)
  },
};
