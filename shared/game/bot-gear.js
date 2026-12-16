// Bot gear (DESIGN §1.5, §3, §5): generated loadouts for bots and the AI commander, and the
// pure helpers bots use to judge loot. Everything here is Match-free and seeded: the same rng
// sequence gives the same gear. The tunables for how bots use gear (loot detours, ability
// triggers) live in the data section below too, so bots.js holds only logic.
//
// Generated gear is "brought" gear (found = false): bots get it before their first spawn,
// never drop it on death, and it never counts as loot.

import { mulberry32 } from '../terrain.js';
import {
  SLOTS, MODULE_SLOTS, TIERS, ARMOR_SHARE, getBase, getTier, basesWhere, allowedTraits, getTrait, isDrawbackTrait, gearRating,
} from './items.js';

// ================================================================ data

/**
 * Generation tables.
 *   seedSalt: XOR-ed into the match seed (with the player id) for each bot's gear stream.
 *   unlimitedBudget: the gear rating generated when the budget is Unlimited (Infinity).
 *   bump: chance a slot takes one tier above its fair share of the budget (when it fits).
 *   maxTier: highest tier generated.
 *   familyFloor: pick weight of a trait family the style does not list.
 *   preferBonus: base pick weight multiplier for a style's preferred programs and utilities.
 *   familyRank: weight of a base's first, second and third family when scoring it for a style.
 *   sharpness: exponent on base scores (higher = more strictly on-style).
 *   styles[id]:
 *     families: trait family weights (DESIGN §3.5);
 *     slots: the soldier slots filled, in order of priority (low budgets fill the first ones);
 *     weapons: weapons the style carries, for weapon mods;
 *     programs / utilities: preferred ability bases.
 *   commander: the AI commander's module set: families, slots in priority order.
 */
export const BOT_GEAR = {
  seedSalt: 0x6b07a9,
  commanderSalt: 0xc0a11d,
  unlimitedBudget: 34,
  bump: 0.3,
  maxTier: 4,
  familyFloor: 0.25,
  preferBonus: 4,
  familyRank: [1, 0.6, 0.35],
  sharpness: 2,         // base scores and trait family weights are raised to this power: higher = more on-style
  styles: {
    rifleman: {
      families: { assault: 3, precision: 1.5, mobility: 1.5, bulwark: 1 },
      slots: ['spine', 'program', 'mod', 'chest', 'utility', 'cortex', 'legs', 'optic', 'head', 'shoulders', 'hands', 'feet', 'mod'],
      weapons: ['carbine', 'scatter', 'pistol'],
      programs: ['program.overdrive', 'program.blink', 'program.scan'],
      utilities: ['utility.stim', 'utility.decoy'],
    },
    breacher: {
      families: { breach: 3, assault: 1.5, bulwark: 1.5, mobility: 1 },
      slots: ['cortex', 'program', 'chest', 'utility', 'mod', 'spine', 'legs', 'head', 'shoulders', 'optic', 'hands', 'feet', 'mod'],
      weapons: ['scatter', 'carbine', 'grenade', 'pistol'],
      programs: ['program.jack', 'program.overdrive', 'program.cloak'],
      utilities: ['utility.mine', 'utility.stim'],
    },
    marksman: {
      families: { precision: 3, mobility: 1.5, hunter: 1, assault: 1 },
      slots: ['mod', 'program', 'optic', 'utility', 'chest', 'spine', 'head', 'legs', 'cortex', 'shoulders', 'hands', 'feet', 'mod'],
      weapons: ['rail', 'carbine', 'pistol'],
      programs: ['program.cloak', 'program.scan', 'program.blink'],
      utilities: ['utility.flare', 'utility.decoy'],
    },
    sapper: {
      families: { breach: 3, field: 1.5, bulwark: 1 },
      slots: ['utility', 'program', 'cortex', 'mod', 'chest', 'spine', 'legs', 'shoulders', 'head', 'optic', 'hands', 'feet', 'mod'],
      weapons: ['launcher', 'carbine', 'grenade', 'pistol'],
      programs: ['program.jack', 'program.wall'],
      utilities: ['utility.mine', 'utility.flare'],
    },
    medic: {
      families: { support: 3, bulwark: 2, field: 1 },
      slots: ['utility', 'cortex', 'program', 'chest', 'mod', 'spine', 'optic', 'legs', 'shoulders', 'head', 'hands', 'feet', 'mod'],
      weapons: ['carbine', 'scatter', 'mender', 'pistol'],
      programs: ['program.wall', 'program.beacon', 'program.scan'],
      utilities: ['utility.repair', 'utility.stim'],
    },
  },
  commander: {
    families: { bulwark: 2, support: 2, breach: 1.5, field: 1.5, precision: 1 },
    slots: ['ordnance', 'logistics', 'doctrine', 'uplink'],
  },
};

/** How bots go for loot (bots.js). Distances in m, times in s, hp as a fraction of max hp. */
export const BOT_LOOT = {
  think: 1,             // seconds between loot checks
  detour: 22,           // any bot detours this far for a crate it wants
  supplyRange: 160,     // scavenging bots head for supply crates this far away
  scavengerChance: 0.35, // chance per life that a bot is a scavenger (goes for supply crates)
  safeRadius: 28,       // no living enemy this close to the crate
  minHp: 0.4,           // and the bot has at least this much health
  minGain: 1,           // gear rating a pickup must add
  reach: 2.2,           // try to pick up this close to the crate (inside the pickup range)
  giveUp: 25,           // forget a crate after chasing it this long
  equipDetour: 70,      // with better gear in the pack, walk to an own spawn point this close to equip it
};

/**
 * When bots use programs and utilities (bots.js useGear). Checked every think (≈0.3 s).
 * hp thresholds are fractions of max hp; distances in m.
 */
export const BOT_ABILITY = {
  fleeHp: 0.35,         // below this with an enemy close: flee abilities (cloak, blink away, wall)
  stimHp: 0.5,          // stim below this
  pushRange: [25, 80],  // cloak / overdrive / blink when the goal structure is this far
  engageRange: 30,      // overdrive when fighting an enemy this close
  wallHurtWindow: 1.5,  // wall when hurt this recently, an enemy in sight, and hp below wallHp
  wallHp: 0.75,
  scanRange: 90,        // scan when an enemy structure is this close and no enemy is in sight
  scanCooldown: 12,     // and not scanned for this long
  jackMargin: 1,        // jack when an enemy turret is within the program range minus this
  jackApproach: 0.6,    // with jack ready, attack turrets from this fraction of its range (from the edge)
  decoyRange: 45,       // decoy when attacking an enemy turret this close
  flareRange: 75,       // flare an enemy structure target this close (in sight)
  mineHold: 12,         // mine when holding within this of a defend point / hurt structure
  mineCooldown: 20,     // at most one mine per this many seconds
  repairHp: 0.75,       // repair kit on a friendly structure below this hp
  repairReach: 6,       // within this of its edge
  beaconHold: 12,       // beacon when holding a point this close
  cloakSeeRange: 6,     // bots see cloaked enemies only this close
};

// ================================================================ generation

/** Seeded rng for a bot's generated gear (independent of the match's own stream). */
export function botGearRng(seed, playerId) {
  return mulberry32(((seed ^ BOT_GEAR.seedSalt) + Math.imul(playerId | 0, 0x9e3779b1)) >>> 0);
}

/** Seeded rng for a team's AI commander modules. */
export function commanderGearRng(seed, team) {
  return mulberry32(((seed ^ BOT_GEAR.commanderSalt) + Math.imul((team | 0) + 1, 0x85ebca6b)) >>> 0);
}

/** The gear rating to generate for a gearBudget: Unlimited (Infinity) → BOT_GEAR.unlimitedBudget; bad → 0. */
export function effectiveBudget(budget) {
  if (budget === Infinity) return BOT_GEAR.unlimitedBudget;
  return typeof budget === 'number' && budget > 0 ? budget : 0;
}

/** Gear rating of a generated item of a tier in `slot`: no drawback traits, every trait slot filled. */
const tierRating = (t) => getTier(t).rating + getTier(t).traitSlots;
const slotRating = (slot, t) => (ARMOR_SHARE[slot] ? Math.round(tierRating(t) * ARMOR_SHARE[slot] * 10) / 10 : tierRating(t));

function pickWeighted(rng, entries) {
  const total = entries.reduce((s, e) => s + e.w, 0);
  let r = rng() * total;
  for (const e of entries) {
    r -= e.w;
    if (r < 0) return e.v;
  }
  return entries[entries.length - 1].v;
}

const familyWeight = (families, f) => families[f] ?? BOT_GEAR.familyFloor;

function baseScore(base, families, prefer) {
  let s = 0;
  base.families.forEach((f, i) => { s += familyWeight(families, f) * (BOT_GEAR.familyRank[i] ?? 0.2); });
  if (prefer?.includes(base.id)) s *= BOT_GEAR.preferBonus;
  return s ** BOT_GEAR.sharpness * (base.weight ?? 1);
}

/** Traits for a base at a tier: no drawbacks, picked by family weight, rolls from rng. */
function rollTraits(rng, base, tier, families) {
  const slots = getTier(tier).traitSlots;
  const pool = allowedTraits(base.id).filter((id) => !isDrawbackTrait(id));
  const out = [];
  while (out.length < slots) {
    const choices = pool.filter((id) => !out.some((t) => t.id === id))
      .map((id) => ({ v: id, w: familyWeight(families, getTrait(id).family) ** BOT_GEAR.sharpness }));
    if (!choices.length) break;
    out.push({ id: pickWeighted(rng, choices), roll: Math.round(rng() * 1000) / 1000 });
  }
  return out;
}

/** Splits a rating budget over slots in priority order: [{ slot, tier }] whose ratings sum to ≤ cap. */
function planTiers(rng, slots, cap) {
  const picks = [];
  let left = cap;
  const max = Math.min(BOT_GEAR.maxTier, TIERS.length);
  slots.forEach((slot, i) => {
    const share = left / (slots.length - i);
    let t = 0;
    for (let k = 1; k <= max; k++) if (slotRating(slot, k) <= share + 1e-9) t = k;
    if (!t) { if (slotRating(slot, 1) <= left + 1e-9) t = 1; else return; }
    if (t < max && slotRating(slot, t + 1) <= left + 1e-9 && rng() < BOT_GEAR.bump) t++;
    picks.push({ slot, tier: t });
    left = Math.round((left - slotRating(slot, t)) * 100) / 100;
  });
  // Spend what is left on upgrades, highest-priority slots first.
  for (let again = true; again;) {
    again = false;
    for (const pk of picks) {
      if (pk.tier >= max) continue;
      const d = Math.round((slotRating(pk.slot, pk.tier + 1) - slotRating(pk.slot, pk.tier)) * 100) / 100;
      if (d <= left + 1e-9) { pk.tier++; left = Math.round((left - d) * 100) / 100; again = true; }
    }
  }
  return picks;
}

/**
 * Generated soldier gear for a bot style: [{ base, tier, traits }] with a total gear rating
 * of at most the budget, the style's slots first, its families' bases and traits most likely,
 * weapon mods only for the style's weapons. faction: 'aurex' | 'unbound' | null (neutral bases
 * always allowed). Empty for budget 0 (Fresh).
 */
export function generateGear(rng, { style, budget, faction = null } = {}) {
  const st = BOT_GEAR.styles[style] || BOT_GEAR.styles.rifleman;
  const cap = effectiveBudget(budget);
  if (cap <= 0) return [];
  const out = [];
  for (const { slot, tier } of planTiers(rng, st.slots, cap)) {
    let pool = basesWhere({ slot, faction });
    if (slot === 'mod') pool = pool.filter((b) => st.weapons.includes(b.fits));
    // Two mods should not both fit the same weapon when another choice exists.
    if (slot === 'mod') {
      const used = new Set(out.map((it) => getBase(it.base)).filter((b) => b.kind === 'mod').map((b) => b.id));
      const fresh = pool.filter((b) => !used.has(b.id));
      if (fresh.length) pool = fresh;
    }
    if (!pool.length) continue;
    const prefer = slot === 'program' ? st.programs : slot === 'utility' ? st.utilities : null;
    const base = pickWeighted(rng, pool.map((b) => ({ v: b, w: baseScore(b, st.families, prefer) })));
    out.push({ base: base.id, tier, traits: rollTraits(rng, base, tier, st.families) });
  }
  return out;
}

/** Generated commander modules: one per module slot at most, total rating ≤ budget. */
export function generateModules(rng, { budget, faction = null } = {}) {
  const c = BOT_GEAR.commander;
  const cap = effectiveBudget(budget);
  if (cap < tierRating(1)) return [];
  const out = [];
  for (const { slot, tier } of planTiers(rng, c.slots.filter((s) => MODULE_SLOTS.includes(s)), cap)) {
    const pool = basesWhere({ kind: 'module', slot, faction });
    if (!pool.length) continue;
    const base = pickWeighted(rng, pool.map((b) => ({ v: b, w: baseScore(b, c.families, null) })));
    out.push({ base: base.id, tier, traits: rollTraits(rng, base, tier, c.families) });
  }
  return out;
}

// ================================================================ judging gear

/** Can a bot carrying `weapons` use this item (a soldier item; mods must fit one of the weapons)? */
export function usable(item, weapons) {
  const base = getBase(item?.base);
  if (!base || base.kind === 'module' || !Object.hasOwn(SLOTS, base.slot)) return false;
  return base.kind !== 'mod' || weapons.includes(base.fits);
}

/** Usable items for `slot` among equipped and pack items, best gear rating first. */
function ranked(inv, slot, weapons) {
  const all = [...(inv.eq[slot] || []), ...inv.pack].filter((it) => it && getBase(it.base).slot === slot && usable(it, weapons));
  return all.sort((a, b) => gearRating(b) - gearRating(a) || (a.uid < b.uid ? -1 : 1));
}

/**
 * How much gear rating `item` would add to a bot with inventory inv ({ eq, pack }) once it
 * equips its best: 0 if unusable or no better than what it already has.
 */
export function itemGain(item, inv, weapons) {
  if (!usable(item, weapons)) return 0;
  const slot = getBase(item.base).slot;
  const have = ranked(inv, slot, weapons);
  const n = SLOTS[slot];
  if (have.length < n) return gearRating(item);
  return Math.max(0, Math.round((gearRating(item) - gearRating(have[n - 1])) * 100) / 100);
}

/** The best crate item for a bot: { uid, gain } or null. */
export function bestCrateItem(crate, inv, weapons) {
  let best = null;
  for (const it of crate.items) {
    const gain = itemGain(it, inv, weapons);
    if (gain > 0 && (!best || gain > best.gain)) best = { uid: it.uid, gain };
  }
  return best;
}

/**
 * The pack item worth least to the bot, { uid, rating }, among those it would never equip
 * (unusable, or not among the best of its slot); null when every pack item is wanted (then the
 * bot should not swap it for loot, or it would come back for the dropped item).
 */
export function worstPackItem(inv, weapons) {
  let worst = null, ws = Infinity;
  for (const it of inv.pack) {
    if (!it) continue;
    const ok = usable(it, weapons);
    const slot = getBase(it.base)?.slot;
    if (ok && ranked(inv, slot, weapons).slice(0, SLOTS[slot]).includes(it)) continue;
    const s = ok ? gearRating(it) : -1;
    if (s < ws) { ws = s; worst = it; }
  }
  return worst ? { uid: worst.uid, rating: ws } : null;
}

/**
 * Moves that put a bot's best usable items in its slots: [{ uid, slot, i }] to apply in order
 * with match.inventory.equip (each move swaps with what is there).
 */
export function equipPlan(inv, weapons) {
  const moves = [];
  for (const slot of Object.keys(SLOTS)) {
    const want = ranked(inv, slot, weapons).slice(0, SLOTS[slot]);
    // Keep items already in a wanted slot where they are; fill the rest in order.
    const slots = inv.eq[slot];
    const placed = new Set(slots.filter((it) => it && want.includes(it)).map((it) => it.uid));
    let i = 0;
    for (const it of want) {
      if (placed.has(it.uid)) continue;
      while (i < slots.length && slots[i] && placed.has(slots[i].uid)) i++;
      if (i >= slots.length) break;
      moves.push({ uid: it.uid, slot, i });
      placed.add(it.uid);
      i++;
    }
  }
  return moves;
}
