// Numbers and texts of the Recall Beacon (N.9, DESIGN §17.9; system: systems/recall.js, rules: recall.js). Every tunable
// lives here: price and tech, the channel, the "in combat" window, what cancels it, the combat exception, the bots' rules.

import { SYNERGIES } from './synergies-data.js';

/** { 'race.profession': { channel, damageBelow } } of the synergy entries that carry `tricks.recallInCombat`. */
const RECALL_TRICKS = Object.fromEntries(Object.entries(SYNERGIES)
  .filter(([, e]) => e.tricks?.recallInCombat).map(([k, e]) => [k, { ...e.tricks.recallInCombat }]));

export const RECALL = {
  // Price and gating: bought in the loadout window (respawn screen, or at the stronghold services). Luxury: about a rail lance.
  cost: 180,
  req: ['nanolab'],            // tech the team must have built (Nano Lab tier)
  refundRate: 0.5,             // share of the price back when you hand it in at the stronghold
  max: 1,                      // charges carried (one per life: they are lost on death)

  // The channel.
  channel: 6,                  // s from the use to the arrival
  combatWindow: 8,             // s after taking or dealing damage during which the soldier is "in combat" (use refused)
  minDistance: 30,             // m from the stronghold's edge: closer than that, walking is as good (use refused)
  // What cancels the channel. Damage, a stun, death and another cast always do (a cancelled channel keeps the charge).
  cancelOnMove: false,         // moving does not cancel (DESIGN §17.9); flip to make it stand-still
  moveTolerance: 1.5,          // m: how far a soldier may drift before cancelOnMove breaks it

  // One race x profession combination may use it in combat ("race.profession"): read from the synergy table
  // (synergies-data.js `tricks.recallInCombat`, N.8c), so the pairing's numbers live in one place.
  combatPairs: Object.keys(RECALL_TRICKS),
  // Per pair: `channel` (s) replaces the normal channel, `damageBelow` (hp): a hit smaller than this does not cancel it.
  pairTricks: RECALL_TRICKS,

  // Arrival: a spot on the side of the stronghold facing the map centre, `offset` m beyond its edge (spread as a spawn is).
  arrive: { offset: 4, spread: 5, tries: 12 },
  // Visuals (client): the ring and column at the start and the end; sounds carry as far as `audible` m.
  fx: { color: '#9fe8ff', ring: 3.2, column: 16, audible: 90 },
};

export const RECALL_ID = 'item.recall';

/** The action record (shared with the client action bar, which reads ACTION_LIST). kind 'perk' = available only through a provider (the system lists it while a charge is carried). */
export const ACTION_LIST = [{
  id: RECALL_ID, name: 'Recall Beacon', kind: 'perk', icon: 'recall', target: 'self', gcd: false, cooldown: 0,
  desc: `Channel for ${RECALL.channel} s to return to your stronghold. Not while in combat; damage interrupts it (the charge is kept). Press again to cancel.`,
}];

export const RECALL_TEXT = {
  none: 'You are not carrying a Recall Beacon',
  busy: 'You are already recalling',
  casting: 'You are busy casting',
  stunned: 'You are stunned',
  nohome: 'Your stronghold is gone: nowhere to recall to',
  home: 'You are already close to your stronghold',
  over: 'The match is over',
  dead: 'Only living soldiers can recall',
  engaged: 'You are in combat: leave the fight first (Q), then wait a few seconds',
  combat: (s) => `You are in combat: wait ${s} s`,
  tech: 'Your team needs a Nanotech Lab for the Recall Beacon',
  credits: (c) => `Not enough credits: the Recall Beacon costs ¤ ${c}`,
  owned: 'You already carry a Recall Beacon',
  far: 'Buy the Recall Beacon at your stronghold',
  cancelled: { damage: 'Recall interrupted: you were hit', stun: 'Recall interrupted: stunned', cast: 'Recall interrupted by another cast', move: 'Recall interrupted: you moved', cancel: 'Recall cancelled', gone: 'Recall failed: your stronghold is gone', dead: '' },
};
