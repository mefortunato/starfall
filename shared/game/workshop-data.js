// Workshop numbers (DESIGN §11.2, work package P6.2; rules in workshop.js). A balance pass edits this file, not the logic.

/** Catalysts a merge costs, by the tier of the two inputs (index tier - 1): T1->2 costs 1 up to T4->5 costs 4. T5 cannot merge. */
export const MERGE_COST = [1, 2, 3, 4];
/** The highest tier two copies can merge from (the result is one tier higher). */
export const MERGE_MAX_TIER = 4;

/** Fuse: catalysts of the moved trait's family. */
export const FUSE_COST = 2;
/** Reroll: catalysts of the rerolled trait's family. */
export const REROLL_COST = 1;

/** Salvage: only items of this tier or higher, and how many catalysts it breaks into (one family, drawn from the item's own). */
export const SALVAGE = { minTier: 3, gain: 1 };

/** The family whose catalysts may stand in for any other family, but only on commander modules (DESIGN §11.1). */
export const WILDCARD_FAMILY = 'command';

/** Chance weights when a merge adds a random trait (same idea as items-data ROLL: drawbacks are rarer). */
export const ADD_TRAIT = { traitWeight: 1, drawbackWeight: 0.25, maxDrawbacks: 1 };

/** Texts for the errors the rules return (the server relays them). Codes are the contract; texts may change. */
export const TEXT = {
  bad_item: 'That is not a valid item.',
  same_item: 'Pick two different items.',
  base_mismatch: 'Merging needs two copies of the same item.',
  tier_mismatch: 'Merging needs two items of the same tier.',
  max_tier: 'Relic items cannot be merged any higher.',
  keep_required: 'The merged item has more traits than slots: choose which to keep.',
  bad_keep: 'Choose exactly as many of the combined traits as the new tier has slots.',
  bad_family: 'That family is not one of the items\' trait families.',
  no_trait: 'The item has no such trait.',
  trait_not_allowed: 'The target item cannot hold that trait.',
  trait_duplicate: 'The target item already has that trait.',
  no_free_slot: 'The target item has no free trait slot.',
  tier_too_low: 'Only Superior (tier 3) or better items can be salvaged.',
  catalyst_cap: 'Your catalyst store for that family is full.',
  short: 'Not enough catalysts.',
  locked: 'That item is in a running match.',
  not_found: 'Item not in your stash.',
  bad_request: 'Bad request.',
};
