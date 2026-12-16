// Items: the pure, Match-free item model (DESIGN §3). Catalog lookups, seeded rolls,
// validation, gear rating, and conversion of equipped items into the soldier stats object,
// conditional effects and commander module effects. All numbers come from items-data.js.
//
// Item shape (on the wire and in match state):
//   { uid?: string, base: 'implant.breacher', tier: 1..5, traits: [{ id: 'struct_dmg', roll: 0.82 }] }
// uid is assigned by whoever creates the item in a match; nothing here needs it.
//
// Stats object: { speed, jump, fireRate, reload, magazine, maxHp, dmgPlayers, dmgStructures,
// dmgTaken, spread, regen, heal }. Multipliers default to 1 and combine by multiplication;
// maxHp is additive and defaults to 0.

import {
  TIER_TABLE, TRAIT_TIER_SCALE, SOLDIER_SLOTS, PACK_CAPACITY, MODULE_SLOT_IDS, ROLL, FAMILIES,
  STAT_KEYS, EFFECTS, MODULE_KEYS, BASES, TRAITS,
  ARMOR_PIECES, ARMOR_SHARE, IMPLANT_SOCKETS, IMPLANT_TRIM, ARMOR_SET_BONUS, ARMOR_FAMILIES,
} from './items-data.js';

export {
  BASES, TRAITS, FAMILIES, EFFECTS, MODULE_KEYS, STAT_KEYS,
  ARMOR_PIECES, ARMOR_SHARE, IMPLANT_SOCKETS, IMPLANT_TRIM, ARMOR_SET_BONUS, ARMOR_FAMILIES,
};

/** Tier table: [{ tier, name, traitSlots, strength, rating }], index = tier - 1. */
export const TIERS = TIER_TABLE;
/** Soldier equipment slot counts: { head: 1, shoulders: 1, chest: 1, hands: 1, legs: 1, feet: 1, cortex: 1, optic: 1, spine: 1, mod: 2, program: 1, utility: 1 }. */
export const SLOTS = SOLDIER_SLOTS;
/** Unequipped items a soldier can carry. */
export const PACK_SIZE = PACK_CAPACITY;
/** Commander module slots, one module each. */
export const MODULE_SLOTS = MODULE_SLOT_IDS;
/** Item kinds that a soldier equips (everything except 'module'). */
export const SOLDIER_KINDS = Object.keys(SOLDIER_SLOTS);

/** Base record by id, or null. */
export function getBase(id) {
  return Object.prototype.hasOwnProperty.call(BASES, id) ? BASES[id] : null;
}

/** Trait record by id, or null. */
export function getTrait(id) {
  return Object.prototype.hasOwnProperty.call(TRAITS, id) ? TRAITS[id] : null;
}

/** Tier record for tier 1..5, or null. */
export function getTier(tier) {
  return TIERS[tier - 1] || null;
}

/** Bases matching a filter: { kind?, slot?, faction? } (faction also admits neutral bases). */
export function basesWhere({ kind, slot, faction } = {}) {
  return Object.values(BASES).filter((b) => (!kind || b.kind === kind) && (!slot || b.slot === slot)
    && (!faction || b.faction === faction || b.faction === null));
}

/** Trait ids a base allows: traits of its families with the matching target (soldier/module). */
export function allowedTraits(baseId) {
  const base = getBase(baseId);
  if (!base) return [];
  const target = base.kind === 'module' ? 'module' : 'soldier';
  return Object.values(TRAITS).filter((t) => t.target === target && base.families.includes(t.family)).map((t) => t.id);
}

/** True if the trait has a drawback (drawback traits add no gear rating). */
export function isDrawbackTrait(traitId) {
  return !!getTrait(traitId)?.drawback;
}

// ---- Stats ----

/** A fresh neutral stats object. */
export function baseStats() {
  const s = {};
  for (const [k, def] of Object.entries(STAT_KEYS)) s[k] = def.add ? 0 : 1;
  return s;
}

/** Combine two stats objects (partial ones are fine): multiply multipliers, add maxHp. Returns a new object. */
export function combineStats(a, b) {
  const out = baseStats();
  for (const [k, def] of Object.entries(STAT_KEYS)) {
    const x = a?.[k] ?? out[k], y = b?.[k] ?? out[k];
    out[k] = def.add ? x + y : x * y;
  }
  return out;
}

/** Fresh neutral module effects object (every MODULE_KEYS key at its neutral value). */
export function baseModuleEffects() {
  const m = {};
  for (const [k, def] of Object.entries(MODULE_KEYS)) m[k] = def.op === 'mul' ? 1 : 0;
  return m;
}

// Scale a base item's upside multiplier by tier strength. Increases grow linearly
// (1.2 at strength 1.3 → 1.26); reductions compound (0.7 → 0.7^1.3), so they never reach 0.
const scaleMul = (v, s) => (v < 1 ? v ** s : 1 + (v - 1) * s);

// Apply one value to an accumulator. mul: multiply; add: sum.
function applyTo(acc, key, value, isAdd) {
  acc[key] = isAdd ? acc[key] + value : acc[key] * value;
}

// Value a trait contributes for its op: up → 1 + v, down → 1 - v, add → v.
function opValue(op, v) {
  return op === 'up' ? 1 + v : op === 'down' ? 1 - v : v;
}

/**
 * Numeric value of a trait at a roll (0..1) and tier: min..max by roll, scaled by
 * TRAIT_TIER_SCALE. A fraction for percentage traits (0.08 = 8%), a number otherwise.
 */
export function traitValue(traitId, roll, tier) {
  const t = getTrait(traitId);
  if (!t) return 0;
  const r = Math.min(1, Math.max(0, roll));
  const scale = TRAIT_TIER_SCALE[Math.min(5, Math.max(1, tier)) - 1];
  return (t.min + (t.max - t.min) * r) * scale;
}

const live = (items) => (items || []).filter((it) => it && getBase(it.base));

/**
 * Combined stats object of equipped soldier items: each base's upside scaled by tier strength,
 * its fixed penalty, and its traits' stat changes (and stat drawbacks). Modules are ignored, as
 * are programs' active effects and conditional effects (see itemEffects).
 * opts.race: a race id; an armor's penalty is skipped for its penaltyExemptRace (Graven Bulwark).
 * opts.weapon: a weapon id. Weapon mods (base and traits) count only when this is the weapon
 * they fit; without opts.weapon, mods are left out entirely. Callers that need per-weapon
 * stats call statsFor(items, { race, weapon }) for the weapon in hand.
 */
export function statsFor(items, opts = {}) {
  const s = baseStats();
  for (const it of live(items)) {
    const base = getBase(it.base);
    if (base.kind === 'module') continue;
    if (base.kind === 'mod' && base.fits !== opts.weapon) continue;
    const baseStrength = getTier(it.tier)?.strength ?? 1;
    const strength = base.kind === 'implant' ? baseStrength * IMPLANT_TRIM : baseStrength;
    for (const [k, v] of Object.entries(base.stats || {})) {
      const add = STAT_KEYS[k].add;
      applyTo(s, k, add ? v * strength : scaleMul(v, strength), add);
    }
    if (!(base.penaltyExemptRace && opts.race === base.penaltyExemptRace)) {
      for (const [k, v] of Object.entries(base.penalty || {})) applyTo(s, k, v, STAT_KEYS[k].add);
    }
    for (const tr of it.traits || []) {
      const t = getTrait(tr.id);
      if (!t) continue;
      if (t.stat) applyTo(s, t.stat, opValue(t.op, traitValue(t.id, tr.roll, it.tier)), STAT_KEYS[t.stat].add);
      if (t.drawback?.stat) applyTo(s, t.drawback.stat, t.drawback.value, STAT_KEYS[t.drawback.stat].add);
    }
  }
  return s;
}

/**
 * Conditional and special effects of equipped soldier items, summed: { [effectId]: value }.
 * Only effects that are present appear (absent = 0). Base effects with EFFECTS[id].scales grow
 * with tier strength; trait effects grow with TRAIT_TIER_SCALE. Includes mod effects regardless
 * of the weapon in hand (mod effect ids are weapon-specific); pass opts.weapon to keep only the
 * mods that fit that weapon. Every effect id is documented in items-data.js EFFECTS.
 */
export function itemEffects(items, opts = {}) {
  const e = {};
  const add = (k, v) => { e[k] = (e[k] || 0) + v; };
  for (const it of live(items)) {
    const base = getBase(it.base);
    if (base.kind === 'module') continue;
    if (base.kind === 'mod' && opts.weapon !== undefined && base.fits !== opts.weapon) continue;
    const strength = getTier(it.tier)?.strength ?? 1;
    const trim = base.kind === 'implant' ? IMPLANT_TRIM : 1;
    for (const [k, v] of Object.entries(base.effects || {})) add(k, (EFFECTS[k].scales ? v * strength : v) * trim);
    for (const tr of it.traits || []) {
      const t = getTrait(tr.id);
      if (!t) continue;
      if (t.effect) add(t.effect, traitValue(t.id, tr.roll, it.tier));
      if (t.drawback?.effect) add(t.drawback.effect, t.drawback.value);
    }
  }
  return e;
}

/**
 * Commander module effects of equipped modules, combined into a full object with every
 * MODULE_KEYS key (neutral 1 for 'mul' keys, 0 for 'add' keys). Upsides with scales: true grow
 * with tier strength; penalties are fixed. Non-module items are ignored.
 */
export function moduleEffects(items) {
  const m = baseModuleEffects();
  for (const it of live(items)) {
    const base = getBase(it.base);
    if (base.kind !== 'module') continue;
    const strength = getTier(it.tier)?.strength ?? 1;
    for (const [k, v] of Object.entries(base.module || {})) {
      const def = MODULE_KEYS[k];
      const val = !def.scales ? v : def.op === 'mul' ? scaleMul(v, strength) : v * strength;
      applyTo(m, k, val, def.op === 'add');
    }
    for (const [k, v] of Object.entries(base.penalty || {})) applyTo(m, k, v, MODULE_KEYS[k].op === 'add');
    for (const tr of it.traits || []) {
      const t = getTrait(tr.id);
      if (!t) continue;
      if (t.module) applyTo(m, t.module, opValue(t.op, traitValue(t.id, tr.roll, it.tier)), MODULE_KEYS[t.module].op === 'add');
      if (t.drawback?.module) applyTo(m, t.drawback.module, t.drawback.value, MODULE_KEYS[t.drawback.module].op === 'add');
    }
  }
  return m;
}

/**
 * Ability parameters of a program or utility item at its tier: the base's program/utility
 * record with keys listed in `scale` multiplied by tier strength and `cooldown` divided by it.
 * Trait cooldown reductions are separate (itemEffects().programCooldown). Null for other kinds.
 */
export function abilityParams(item) {
  const base = getBase(item?.base);
  const rec = base?.program || base?.utility;
  if (!rec) return null;
  const strength = getTier(item.tier)?.strength ?? 1;
  const out = {};
  for (const [k, v] of Object.entries(rec)) if (k !== 'scale') out[k] = v;
  for (const k of rec.scale || []) out[k] = rec[k] * strength;
  if (out.cooldown) out.cooldown = rec.cooldown / strength;
  return out;
}

// ---- Rating ----

/** Gear rating of one item: tier rating + 1 per trait without a drawback (DESIGN §3.2), scaled by ARMOR_SHARE for armor pieces (DESIGN §17.18). */
export function gearRating(item) {
  const tier = getTier(item?.tier);
  if (!tier) return 0;
  const raw = tier.rating + (item.traits || []).filter((t) => getTrait(t.id) && !isDrawbackTrait(t.id)).length;
  const base = getBase(item?.base);
  if (base?.kind === 'armor' && base.piece) {
    return Math.round(raw * (ARMOR_SHARE[base.piece] ?? 1) * 10) / 10;
  }
  return raw;
}

/** Sum of gear ratings. */
export function loadoutRating(items) {
  return Math.round((items || []).reduce((sum, it) => sum + (it ? gearRating(it) : 0), 0) * 100) / 100;
}

// ---- Validation ----

/** Why an item is invalid, or null if it is valid. */
export function itemError(item) {
  if (!item || typeof item !== 'object') return 'not an object';
  const base = getBase(item.base);
  if (!base) return `unknown base ${item.base}`;
  const tier = Number.isInteger(item.tier) ? getTier(item.tier) : null;
  if (!tier) return `bad tier ${item.tier}`;
  if (!Array.isArray(item.traits)) return 'traits must be an array';
  if (item.traits.length > tier.traitSlots) return `too many traits (${item.traits.length} > ${tier.traitSlots})`;
  const allowed = new Set(allowedTraits(base.id));
  const seen = new Set();
  for (const t of item.traits) {
    if (!t || typeof t !== 'object') return 'bad trait entry';
    if (!getTrait(t.id)) return `unknown trait ${t.id}`;
    if (!allowed.has(t.id)) return `trait ${t.id} not allowed on ${base.id}`;
    if (seen.has(t.id)) return `duplicate trait ${t.id}`;
    seen.add(t.id);
    if (typeof t.roll !== 'number' || !(t.roll >= 0 && t.roll <= 1)) return `bad roll for ${t.id}`;
  }
  return null;
}

/** True if base exists, tier is 1..5, traits are allowed for the base, fit the slots, are unique and rolls are in 0..1. */
export function validateItem(item) {
  return itemError(item) === null;
}

/**
 * Build an explicit item (Sandbox Armory, tests). traits: [{ id, roll }] or trait ids (roll 0.5).
 * Throws an Error if the result is invalid.
 */
export function makeItem(base, tier, traits = []) {
  const item = {
    base, tier,
    traits: traits.map((t) => (typeof t === 'string' ? { id: t, roll: 0.5 } : { id: t?.id, roll: t?.roll ?? 0.5 })),
  };
  const err = itemError(item);
  if (err) throw new Error(`invalid item: ${err}`);
  return item;
}

// ---- Rolling ----

function pickWeighted(rng, entries) {
  const total = entries.reduce((s, e) => s + e.w, 0);
  let r = rng() * total;
  for (const e of entries) {
    r -= e.w;
    if (r < 0) return e.v;
  }
  return entries[entries.length - 1].v;
}

/**
 * Roll a random item. rng: () => [0, 1), a seeded mulberry32 from the caller.
 * opts: { base?, kind?, tier?, tierWeights?, faction? }
 *   base: a base id (otherwise picked among bases of `kind`, and of `faction` or neutral);
 *   tier: fixed tier, else drawn from tierWeights (5 weights, default ROLL.tierWeights).
 * Returns { base, tier, traits }: traits from the base's allowed families, as many as the tier
 * has slots, drawback traits rarer (ROLL.drawbackWeight) and at most ROLL.maxDrawbacks.
 * Deterministic for the same rng sequence.
 */
export function rollItem(rng, opts = {}) {
  let base;
  if (opts.base) {
    base = getBase(opts.base);
    if (!base) throw new Error(`unknown base ${opts.base}`);
  } else {
    const pool = basesWhere({ kind: opts.kind, faction: opts.faction });
    if (!pool.length) throw new Error(`no bases for ${JSON.stringify(opts)}`);
    base = pickWeighted(rng, pool.map((b) => ({ v: b, w: b.weight })));
  }
  let tier = opts.tier;
  if (tier === undefined) {
    const weights = opts.tierWeights || ROLL.tierWeights;
    tier = pickWeighted(rng, weights.map((w, i) => ({ v: i + 1, w })));
  }
  if (!getTier(tier)) throw new Error(`bad tier ${tier}`);
  const slots = getTier(tier).traitSlots;
  const pool = allowedTraits(base.id);
  const traits = [];
  const k = 10 ** ROLL.rollDecimals;
  let drawbacks = 0;
  while (traits.length < slots) {
    const choices = pool
      .filter((id) => !traits.some((t) => t.id === id) && !(isDrawbackTrait(id) && drawbacks >= ROLL.maxDrawbacks))
      .map((id) => ({ v: id, w: isDrawbackTrait(id) ? ROLL.drawbackWeight : ROLL.traitWeight }));
    if (!choices.length) break;
    const id = pickWeighted(rng, choices);
    if (isDrawbackTrait(id)) drawbacks++;
    traits.push({ id, roll: Math.round(rng() * k) / k });
  }
  return { base: base.id, tier, traits };
}

// ---- Tooltips ----

const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const signed = (v, d = 0) => `${v >= 0 ? '+' : '-'}${Math.abs(round(v, d))}`;

/** Tooltip line for a stats key and its value (multiplier, or hp for maxHp). */
export function formatStat(key, value) {
  const def = STAT_KEYS[key];
  if (def.add) return `${signed(value)} ${def.label}`;
  return `${signed((value - 1) * 100)}% ${def.label}`;
}

/** Tooltip line for an effect id and its value. */
export function formatEffect(id, value) {
  const def = EFFECTS[id];
  let v;
  switch (def.unit) {
    case 'pct': v = `${round(value * 100)}%`; break;
    case 'hp': v = `${round(value)} hp`; break;
    case 'm': v = `${round(value, 1)} m`; break;
    case 's': v = `${round(value, 1)} s`; break;
    case 'n': v = `${round(value, 2)}`; break;
    default: v = '';
  }
  return def.fmt.replace('{v}', v);
}

/** Tooltip line for a module key and its value. */
export function formatModule(key, value) {
  const def = MODULE_KEYS[key];
  if (def.op === 'mul') return `${signed((value - 1) * 100)}% ${def.label}`;
  if (def.flag) return value > 1 ? `${def.label} ${round(value)}` : def.label;
  return `${signed(value, 1)} ${def.label}`;
}

function traitLine(tr, tier) {
  const t = getTrait(tr.id);
  if (!t) return `Unknown trait ${tr.id}`;
  const v = traitValue(t.id, tr.roll, tier);
  let main;
  if (t.stat) main = formatStat(t.stat, opValue(t.op, v));
  else if (t.effect) main = formatEffect(t.effect, v);
  else main = formatModule(t.module, opValue(t.op, v));
  let line = `${t.name} (${FAMILIES[t.family].name}): ${main}`;
  const d = t.drawback;
  if (d) line += `; ${d.stat ? formatStat(d.stat, d.value) : d.effect ? formatEffect(d.effect, d.value) : formatModule(d.module, d.value)}`;
  return line;
}

/**
 * Tooltip data: { name, tierName, kind, slot, fits, lines }. lines lists the base's effects at
 * the item's tier, its drawback, ability parameters, then one line per trait with its value.
 */
export function describeItem(item) {
  const base = getBase(item?.base);
  if (!base) return { name: 'Unknown item', tierName: '', kind: null, slot: null, fits: null, lines: [] };
  const tier = getTier(item.tier) || TIERS[0];
  const lines = [];
  if (base.kind === 'module') {
    const m = moduleEffects([{ base: base.id, tier: tier.tier, traits: [] }]);
    for (const k of Object.keys(base.module || {})) lines.push(formatModule(k, m[k]));
  } else {
    const s = statsFor([{ base: base.id, tier: tier.tier, traits: [] }], { weapon: base.fits });
    for (const k of Object.keys(base.stats || {})) {
      const neutral = STAT_KEYS[k].add ? 0 : 1;
      const penalty = base.penalty?.[k] ?? neutral;
      // Show the upside on its own: undo the penalty on the same key, if any.
      const up = STAT_KEYS[k].add ? s[k] - penalty : s[k] / penalty;
      lines.push(formatStat(k, up));
    }
    const e = itemEffects([{ base: base.id, tier: tier.tier, traits: [] }]);
    for (const k of Object.keys(base.effects || {})) lines.push(formatEffect(k, e[k]));
    const ab = abilityParams({ base: base.id, tier: tier.tier });
    if (base.program) lines.push(`Active (E): ${base.desc} Cooldown ${round(ab.cooldown, 1)} s`);
    if (base.utility) lines.push(`${ab.charges} charge${ab.charges === 1 ? '' : 's'}: ${base.desc}`);
  }
  if (base.drawback) lines.push(`Drawback: ${base.drawback}`);
  for (const tr of item.traits || []) lines.push(traitLine(tr, tier.tier));
  return { name: base.name, tierName: tier.name, kind: base.kind, slot: base.slot, fits: base.fits || null, lines };
}
