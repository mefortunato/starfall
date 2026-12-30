// Focus marks (N.10d, DESIGN §17.10 item 5): every number of the mark, the bots' preference and their own marking, and the
// one race x profession pair that hits it harder (read from the synergy table, `tricks.followFocus`). Pure data; the
// rules are in focus.js, the server half in systems/focus-mark.js, the client half in client/src/systems/focus-marks.js.

import { SYNERGIES } from './synergies-data.js';

/** { 'race.profession': { dmgMul } } of the synergy entries that carry `tricks.followFocus` (exactly one: Kestrel Deadeye). */
const FOLLOW_TRICKS = Object.fromEntries(Object.entries(SYNERGIES)
  .filter(([, e]) => e.tricks?.followFocus).map(([k, e]) => [k, { ...e.tricks.followFocus }]));

export const FOCUS = {
  expire: 20,                 // s a mark lasts (it also ends when the target dies or leaves)
  teamCap: 3,                 // active marks per team; a new one past the cap drops the oldest
  squadCap: 2,                // active squad-only marks per squad (squads-data.js); they do not use up the team's
  perMarker: 1,               // active marks per marker, team and squad together (a new mark replaces the old one)
  rate: { count: 4, window: 10 }, // marks a sender may place per window (s); the `focus` command counts as a command instead
  kinds: ['player', 'alien', 'structure'], // what may be marked: an enemy soldier, an alien (camp bosses included), an enemy structure
  refusals: {
    sender: 'You cannot mark now.',
    target: 'Mark an enemy soldier, creature or structure.',
    cloaked: 'You cannot mark a cloaked enemy.',
    rate: 'Too many marks. Wait a moment.',
    squad: 'Only a soldier has a squad.',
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
      squadKinds: ['player'], // target kinds a bot marks for its squad only, when the friends near it are all squadmates
      bosses: ['broodmother', 'tyrant'], // alien types worth a mark (a camp boss is marked whatever its type)
    },
  },

  // The AI commander marks too (commander.js markThink, N.10d follow-up L.1) through the same API as a person, only on a team
  // with no human in the chair. It marks the wave's goal, a turret guarding it, or an enemy soldier near the front, and
  // raiders in its base. A marker holds one mark, so `cooldown` spaces new ones and `teamMax` keeps room for bots and field marks.
  ai: {
    cooldown: 30,             // s between two marks of the AI commander
    teamMax: 2,               // it places no mark while its team already has this many active
    front: 60,                // m: a turret or soldier this close to the wave's goal counts as the front
    base: 75,                 // m: raiders this close to its stronghold count (defence)
    weight: { goal: 50, turret: 70, soldier: 60, raider: 90 }, // base score by kind of candidate
    dist: 0.3,                // score lost per m from the goal (or the stronghold)
  },

  // The Spotter pair (DESIGN §17.10: Kestrel Deadeye): its attacks deal more to a team mark (the synergy's dmgMul).
  follow: {
    pairs: Object.keys(FOLLOW_TRICKS),
    pairTricks: FOLLOW_TRICKS,
    botWeight: 1000,          // a carrier bot's target score for a mark it can hit (wins over everything but a Taunt)
  },
};
