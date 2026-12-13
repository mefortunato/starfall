// Workshop rules (DESIGN §11.2, P6.2): merge, fuse, reroll, salvage. Pure and deterministic given an rng: nothing here
// touches storage, the clock or Math.random. The server (server/workshop.js) runs each action as one transaction and seeds
// the rng; the client (P6.3) uses the preview functions to show what an action would do.
//
// Items are { base, tier, traits: [{ id, roll }] } (uid, if present, is ignored and never copied). Every action returns
//   { ok: true, ...result, cost: { family: n } }   or   { ok: false, error: 'code', message }
// `cost` is what the action needs by trait family. Whether catalysts are in stock, and the Command wildcard, are handled by
// payment() below, because they depend on the stash. Error codes are listed in workshop-data.js TEXT.
//
// Family rules:
//  - Reroll and fuse cost catalysts of the trait's family (fuse: the moved trait's family).
//  - Merge costs one family: `family` if the caller names one of the families found on the two items' traits, else the family
//    that has the most traits on the two items (ties: the one seen first, item a first). Items with no traits use their
//    base's first family.
//  - Salvage gives one catalyst of a random family the item had (its traits' families, or the base's when it has none),
//    skipping families whose store is full when the caller passes `have`.
//  - Command catalysts pay any family's cost, but only when the item acted on is a commander module (payment()).

import { getBase, getTrait, getTier, allowedTraits, isDrawbackTrait, traitValue, itemError } from './items.js';
import { ROLL } from './items-data.js';
import {
  MERGE_COST, MERGE_MAX_TIER, FUSE_COST, REROLL_COST, SALVAGE, WILDCARD_FAMILY, ADD_TRAIT, TEXT,
} from './workshop-data.js';

export { TEXT as WORKSHOP_TEXT, WILDCARD_FAMILY };

const fail = (error) => ({ ok: false, error, message: TEXT[error] || error });
const copy = (item) => ({ base: item.base, tier: item.tier, traits: item.traits.map((t) => ({ id: t.id, roll: t.roll })) });
const slotsOf = (tier) => getTier(tier).traitSlots;
const roundRoll = (r) => { const k = 10 ** ROLL.rollDecimals; return Math.round(r * k) / k; };
const isModule = (item) => getBase(item.base)?.kind === 'module';
const familyOfTrait = (id) => getTrait(id).family;

/** Families of an item: its traits' families in order (no repeats); the base's families when it has no traits. */
export function itemFamilies(item) {
  const out = [];
  for (const t of item.traits) { const f = familyOfTrait(t.id); if (!out.includes(f)) out.push(f); }
  return out.length ? out : [...getBase(item.base).families];
}

function pickWeighted(rng, entries) {
  const total = entries.reduce((s, e) => s + e.w, 0);
  let r = rng() * total;
  for (const e of entries) { r -= e.w; if (r < 0) return e.v; }
  return entries[entries.length - 1].v;
}

/** Trait ids that could be added to `traits` on this base (allowed, not present, within the drawback limit). */
function addable(baseId, traits) {
  const drawbacks = traits.filter((t) => isDrawbackTrait(t.id)).length;
  return allowedTraits(baseId).filter((id) => !traits.some((t) => t.id === id) && !(isDrawbackTrait(id) && drawbacks >= ADD_TRAIT.maxDrawbacks));
}

/**
 * Catalysts to spend for a cost. `have`: { family: n } in stock. `wildcard`: Command catalysts may stand in (commander modules).
 * Own family first, the shortfall from Command. Returns { ok: true, spend: { family: n } } or { ok: false, error: 'short', missing: { family: n } }.
 */
export function payment(cost, have, wildcard = false) {
  const spend = {}, missing = {};
  let wild = have?.[WILDCARD_FAMILY] ?? 0;
  for (const [family, need] of Object.entries(cost)) {
    if (need <= 0) continue;
    const own = family === WILDCARD_FAMILY ? 0 : Math.min(need, have?.[family] ?? 0);
    let short = need - own;
    const useWild = wildcard || family === WILDCARD_FAMILY ? Math.min(short, wild) : 0;
    wild -= useWild;
    short -= useWild;
    if (own) spend[family] = own;
    if (useWild) spend[WILDCARD_FAMILY] = (spend[WILDCARD_FAMILY] ?? 0) + useWild;
    if (short) missing[family] = short;
  }
  return Object.keys(missing).length ? { ok: false, error: 'short', message: TEXT.short, missing } : { ok: true, spend };
}

// ---- Merge ----

function mergeFamily(a, b, wanted) {
  const counts = new Map();
  for (const it of [a, b]) for (const t of it.traits) { const f = familyOfTrait(t.id); counts.set(f, (counts.get(f) ?? 0) + 1); }
  const known = [...counts.keys()];
  if (!known.length) known.push(getBase(a.base).families[0]);
  if (wanted !== undefined && wanted !== null) return known.includes(wanted) ? wanted : null;
  return known.reduce((best, f) => ((counts.get(f) ?? 0) > (counts.get(best) ?? 0) ? f : best), known[0]);
}

/** Checks shared by merge and its preview; returns { error } or the combined traits and the new tier. */
function mergePlan(a, b, family) {
  if (itemError(a) || itemError(b)) return fail('bad_item');
  if (a.base !== b.base) return fail('base_mismatch');
  if (a.tier !== b.tier) return fail('tier_mismatch');
  if (a.tier > MERGE_MAX_TIER) return fail('max_tier');
  const fam = mergeFamily(a, b, family);
  if (fam === null) return fail('bad_family');
  const merged = new Map();
  for (const t of [...a.traits, ...b.traits]) {
    const prev = merged.get(t.id);
    if (!prev || t.roll > prev.roll) merged.set(t.id, { id: t.id, roll: t.roll });
  }
  const tier = a.tier + 1;
  const slots = slotsOf(tier);
  const combined = [...merged.values()];
  return { ok: true, tier, slots, combined, overflow: combined.length > slots, family: fam, cost: { [fam]: MERGE_COST[a.tier - 1] } };
}

/**
 * Merge two copies of the same base and tier into one a tier higher. Each trait keeps the better roll of the copies (a trait on
 * only one copy is carried over as is). With a free slot in the new tier one random allowed trait is added. With more combined
 * traits than slots, `keep` (trait ids, exactly `slots` of the combined ones) says which survive; without it the error is
 * 'keep_required'. Returns { ok, result, cost, family, added }.
 */
export function merge(a, b, rng, keep, family) {
  const p = mergePlan(a, b, family);
  if (!p.ok) return p;
  let traits = p.combined;
  if (p.overflow) {
    if (keep === undefined || keep === null) return fail('keep_required');
    const ids = new Set(traits.map((t) => t.id));
    if (!Array.isArray(keep) || keep.length !== p.slots || new Set(keep).size !== keep.length || keep.some((k) => !ids.has(k))) return fail('bad_keep');
    traits = traits.filter((t) => keep.includes(t.id));
  }
  let added = null;
  if (traits.length < p.slots) {
    const choices = addable(a.base, traits);
    if (choices.length) {
      const id = pickWeighted(rng, choices.map((c) => ({ v: c, w: isDrawbackTrait(c) ? ADD_TRAIT.drawbackWeight : ADD_TRAIT.traitWeight })));
      added = { id, roll: roundRoll(rng()) };
      traits = [...traits, added];
    }
  }
  return { ok: true, result: { base: a.base, tier: p.tier, traits }, cost: p.cost, family: p.family, added };
}

/** What merge would do: tier, slots, the kept rolls, whether a choice is needed, and the random part as a list of possible traits. */
export function previewMerge(a, b, keep, family) {
  const p = mergePlan(a, b, family);
  if (!p.ok) return p;
  const free = Math.max(0, p.slots - p.combined.length);
  const out = {
    ok: true, action: 'merge', tier: p.tier, slots: p.slots, family: p.family, cost: p.cost,
    traits: p.combined, needsKeep: p.overflow, keepCount: p.overflow ? p.slots : null,
    families: [...new Set([...a.traits, ...b.traits].map((t) => familyOfTrait(t.id)))],
    add: free ? { possible: addable(a.base, p.combined), roll: { min: 0, max: 1 } } : null,
  };
  if (p.overflow && keep !== undefined && keep !== null) {
    const r = merge(a, b, () => 0, keep, family);
    if (!r.ok) return r;
    out.traits = r.result.traits;
    out.needsKeep = false;
  }
  return out;
}

// ---- Fuse ----

function fusePlan(target, donor, traitId) {
  if (itemError(target) || itemError(donor)) return fail('bad_item');
  if (!getTrait(traitId)) return fail('no_trait');
  const moved = donor.traits.find((t) => t.id === traitId);
  if (!moved) return fail('no_trait');
  if (!allowedTraits(target.base).includes(traitId)) return fail('trait_not_allowed');
  if (target.traits.some((t) => t.id === traitId)) return fail('trait_duplicate');
  if (target.traits.length >= slotsOf(target.tier)) return fail('no_free_slot');
  return { ok: true, moved, cost: { [familyOfTrait(traitId)]: FUSE_COST } };
}

/** Move one trait (with its roll) from the sacrificed donor to the target. Returns { ok, result, cost }; the donor is gone. */
export function fuse(target, donor, traitId) {
  const p = fusePlan(target, donor, traitId);
  if (!p.ok) return p;
  const result = copy(target);
  result.traits.push({ id: p.moved.id, roll: p.moved.roll });
  return { ok: true, result, cost: p.cost };
}

export const previewFuse = (target, donor, traitId) => {
  const r = fuse(target, donor, traitId);
  return r.ok ? { ok: true, action: 'fuse', traits: r.result.traits, moved: r.result.traits[r.result.traits.length - 1], cost: r.cost } : r;
};

// ---- Reroll ----

function rerollPlan(item, traitId) {
  if (itemError(item)) return fail('bad_item');
  const t = item.traits.find((x) => x.id === traitId);
  if (!t) return fail('no_trait');
  return { ok: true, trait: t, cost: { [familyOfTrait(traitId)]: REROLL_COST } };
}

/** Reroll one trait's roll (a fresh uniform roll, so the value moves anywhere inside its range at this tier). */
export function reroll(item, traitId, rng) {
  const p = rerollPlan(item, traitId);
  if (!p.ok) return p;
  const result = copy(item);
  const t = result.traits.find((x) => x.id === traitId);
  t.roll = roundRoll(rng());
  return { ok: true, result, cost: p.cost, before: p.trait.roll, after: t.roll };
}

/** The trait's current value and the range a reroll can land in, at the item's tier (values as traitValue gives them). */
export function previewReroll(item, traitId) {
  const p = rerollPlan(item, traitId);
  if (!p.ok) return p;
  return {
    ok: true, action: 'reroll', cost: p.cost, roll: p.trait.roll,
    value: traitValue(traitId, p.trait.roll, item.tier),
    range: { min: traitValue(traitId, 0, item.tier), max: traitValue(traitId, 1, item.tier) },
  };
}

// ---- Salvage ----

function salvagePlan(item, have, cap) {
  if (itemError(item)) return fail('bad_item');
  if (item.tier < SALVAGE.minTier) return fail('tier_too_low');
  const families = itemFamilies(item);
  const open = have ? families.filter((f) => f === WILDCARD_FAMILY || (have[f] ?? 0) + SALVAGE.gain <= cap) : families;
  return { ok: true, families, open };
}

/**
 * Break an item into SALVAGE.gain catalysts of one random family it had. `opts.have` + `opts.cap` (stock per family, the cap)
 * skip families that are full; with all of them full the error is 'catalyst_cap'. Returns { ok, gain: { family, n }, cost: {} }.
 */
export function salvage(item, rng, opts = {}) {
  const p = salvagePlan(item, opts.have, opts.cap);
  if (!p.ok) return p;
  if (!p.open.length) return fail('catalyst_cap');
  const family = p.open[Math.min(p.open.length - 1, Math.floor(rng() * p.open.length))];
  return { ok: true, gain: { family, n: SALVAGE.gain }, cost: {} };
}

/** Salvage shows its random part as the list of families it could give. */
export function previewSalvage(item, opts = {}) {
  const p = salvagePlan(item, opts.have, opts.cap);
  if (!p.ok) return p;
  if (!p.open.length) return fail('catalyst_cap');
  return { ok: true, action: 'salvage', cost: {}, gain: { families: p.open, n: SALVAGE.gain } };
}
