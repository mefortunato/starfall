// Item catalog data: tiers, trait families, base items, traits, effect ids and commander
// module keys. Every tunable number for items lives here; shared/game/items.js holds only
// logic. See docs/DESIGN.md §3 for the design this follows.
//
// Conventions
// - Stats (see STAT_KEYS) are the soldier stats object shared with the match: every key is
//   a multiplier with neutral value 1, except maxHp which is additive with neutral value 0.
//   reload, dmgTaken and spread are "lower is better" multipliers (0.75 = 25% less).
// - A base item's `stats` and `effects` / `module` are its upside and scale with tier
//   strength (TIERS[].strength): increases grow linearly, 1 + (v - 1) × strength; reductions
//   compound, v ^ strength; additive values multiply. `penalty` (stats, or module keys for
//   modules) is its fixed downside and does not scale. `drawback` is the tooltip text for that downside.
// - Effects (see EFFECTS) are conditional or special effects that the stats object cannot
//   express. They are summed across items; every effect id is neutral at 0.
// - Trait ranges are values at tier 1; TRAIT_TIER_SCALE grows them with tier.

/** Tier table (DESIGN §3.2). strength scales a base item's upside; rating counts toward the gear budget. */
export const TIER_TABLE = [
  { tier: 1, name: 'Standard', traitSlots: 1, strength: 1.0, rating: 1 },
  { tier: 2, name: 'Refined', traitSlots: 1, strength: 1.12, rating: 2 },
  { tier: 3, name: 'Superior', traitSlots: 2, strength: 1.24, rating: 4 },
  { tier: 4, name: 'Prototype', traitSlots: 2, strength: 1.36, rating: 6 },
  { tier: 5, name: 'Relic', traitSlots: 3, strength: 1.48, rating: 9 },
];

/** Multiplier on trait values by tier (index tier - 1): "roll ranges grow with tier". */
export const TRAIT_TIER_SCALE = [1.0, 1.08, 1.16, 1.24, 1.32];

/** Armor body pieces and their stat/rating share of a full set (DESIGN §17.18). */
export const ARMOR_PIECES = ['head', 'shoulders', 'chest', 'hands', 'legs', 'feet'];
export const ARMOR_SHARE = { chest: 0.30, legs: 0.20, head: 0.15, shoulders: 0.15, hands: 0.10, feet: 0.10 };
/** Implant body sockets and the power trim factor for having 3 sockets (DESIGN §17.18). */
export const IMPLANT_SOCKETS = ['cortex', 'optic', 'spine'];
export const IMPLANT_TRIM = 0.75;
/** Optional armor set bonus knob (off by default; DESIGN §17.18). */
export const ARMOR_SET_BONUS = { enabled: false, thresholds: [4, 6] };

/** Soldier equipment slots and their counts (DESIGN §17.18). */
export const SOLDIER_SLOTS = {
  head: 1, shoulders: 1, chest: 1, hands: 1, legs: 1, feet: 1,
  cortex: 1, optic: 1, spine: 1,
  mod: 2, program: 1, utility: 1,
};
/** Unequipped items a soldier can carry in a match. */
export const PACK_CAPACITY = 6;
/** Commander module slots (DESIGN §3.4), one module each. */
export const MODULE_SLOT_IDS = ['doctrine', 'logistics', 'ordnance', 'uplink'];

/** Rolling weights. */
export const ROLL = {
  // Default chance weights of tiers 1..5 when rollItem gets no tier or tierWeights.
  tierWeights: [50, 28, 14, 6, 2],
  // Pick weight of an ordinary trait and of a drawback trait (drawback traits are rarer).
  traitWeight: 1,
  drawbackWeight: 0.25,
  // At most this many drawback traits on one item.
  maxDrawbacks: 1,
  // Rolls are rounded to this many decimals to keep items small on the wire.
  rollDecimals: 3,
};

/** Trait families (DESIGN §3.5). */
export const FAMILIES = {
  assault: { name: 'Assault', theme: 'Damage to players, fire rate, aggression' },
  breach: { name: 'Breach', theme: 'Damage to structures, explosives, sieging' },
  precision: { name: 'Precision', theme: 'Headshots, range, accuracy' },
  bulwark: { name: 'Bulwark', theme: 'Health, damage reduction, defence near your structures' },
  support: { name: 'Support', theme: 'Healing, repair, team auras' },
  hunter: { name: 'Hunter', theme: 'Alien damage, alien XP, loot' },
  field: { name: 'Field', theme: 'Capture speed, holding zones, outposts' },
  mobility: { name: 'Mobility', theme: 'Speed, jumping, programs' },
};

/**
 * Soldier stats keys. lower: true means a smaller multiplier is better (shown as a reduction).
 * label is used in tooltips.
 */
export const STAT_KEYS = {
  speed: { label: 'move speed' },
  jump: { label: 'jump height' },
  fireRate: { label: 'fire rate' },
  reload: { label: 'reload time', lower: true },
  magazine: { label: 'magazine size' },
  maxHp: { label: 'hp', add: true },
  dmgPlayers: { label: 'damage to players' },
  dmgStructures: { label: 'damage to structures' },
  dmgTaken: { label: 'damage taken', lower: true },
  spread: { label: 'spread', lower: true },
  regen: { label: 'regeneration' },
  heal: { label: 'healing done' },
};

/**
 * Effect ids returned by itemEffects(). Values are summed across items; neutral is 0.
 * unit: 'pct' (fraction, 0.15 = 15%), 'hp', 'm', 's', 'n' (plain number) or 'flag' (1 = on).
 * scales: whether a base item's value grows with tier strength (traits always grow).
 * params: fixed numbers the implementing system needs (durations, thresholds, cooldowns).
 * fmt: tooltip text; {v} is replaced by the formatted value.
 * Implemented by: P1.2/P1.3 (inventory and damage), P1.4 (abilities), later phases (aliens, fields, loot).
 */
export const EFFECTS = {
  // Breach
  structDmgEnemyTerritory: { unit: 'pct', scales: true, fmt: '+{v} damage to structures in enemy territory' },
  selfExplosiveDmg: { unit: 'pct', scales: true, fmt: '-{v} self-damage from explosives' },
  // Precision
  steadySpread: { unit: 'pct', scales: true, fmt: '+{v} attack rating with the carbine and rail while standing still', params: { weapons: ['carbine', 'rail'] } },
  headshot: { unit: 'n', scales: true, fmt: '+{v} headshot multiplier' },
  // Assault
  killHeal: { unit: 'hp', scales: true, fmt: 'Kills restore {v} over 3 s', params: { duration: 3 } },
  swapSpeed: { unit: 'pct', scales: true, fmt: 'Weapon swaps {v} faster' },
  // Bulwark
  lastStand: { unit: 'pct', scales: true, fmt: 'Below 25 hp, take {v} less damage for 4 s (60 s cooldown)', params: { threshold: 25, duration: 4, cooldown: 60 } },
  pylonGuard: { unit: 'pct', scales: true, fmt: '-{v} damage taken within 20 m of a friendly pylon', params: { radius: 20 } },
  extraCharges: { unit: 'n', scales: false, fmt: '+{v} grenade or utility charge' },
  noSprint: { unit: 'flag', scales: false, fmt: 'Cannot sprint' },
  // Support
  healerReturn: { unit: 'pct', scales: true, fmt: 'Nano Mender heals restore {v} of the amount to you' },
  repair: { unit: 'pct', scales: true, fmt: '+{v} repair done' },
  chainHeal: { unit: 'pct', scales: true, fmt: 'Mender beam jumps to a second target at {v} strength', params: { range: 6 } },
  // Hunter
  alienDmg: { unit: 'pct', scales: true, fmt: '+{v} damage to aliens' },
  alienSight: { unit: 'm', scales: true, fmt: 'Aliens within {v} show through walls' },
  alienXp: { unit: 'pct', scales: true, fmt: '+{v} alien XP for the team on your kills' },
  lootChance: { unit: 'pct', scales: true, fmt: '+{v} loot drop chance' },
  pickupRadius: { unit: 'm', scales: true, fmt: 'Picks up items within {v}' },
  // Field
  captureSpeed: { unit: 'pct', scales: true, fmt: '+{v} capture speed' },
  zoneDmgTaken: { unit: 'pct', scales: true, fmt: '-{v} damage taken in a capture zone' },
  // Mobility
  lootSpeed: { unit: 'pct', scales: true, fmt: '+{v} move speed while carrying found loot' },
  programCooldown: { unit: 'pct', scales: true, fmt: '-{v} program cooldown' },
  // Weapon mods (only meaningful with the weapon the mod fits)
  burst: { unit: 'flag', scales: false, fmt: 'Fires 3-round bursts', params: { rounds: 3 } },
  slug: { unit: 'hp', scales: true, fmt: 'Fires a single slug for {v}', params: { range: 80 } },
  pelletDelta: { unit: 'n', scales: false, fmt: '{v} pellet' },
  pierce: { unit: 'flag', scales: false, fmt: 'Shots go through the first player hit' },
  overcharge: { unit: 'pct', scales: true, fmt: 'Hold to charge for up to +{v} damage', params: { chargeTime: 1.5, overheat: 1 } },
  cluster: { unit: 'n', scales: false, fmt: 'Rockets split into {v} bomblets on impact', params: { bombletDmgShare: 0.35, spread: 4 } },
  sticky: { unit: 'flag', scales: false, fmt: 'Grenades stick to surfaces and players' },
};

/**
 * Commander module keys returned by moduleEffects(). op 'mul' combines by multiplication
 * (neutral 1), op 'add' by addition (neutral 0). scales: whether a module's upside grows with
 * tier strength. lower: a smaller value is better (for tooltips).
 */
export const MODULE_KEYS = {
  turretRange: { op: 'mul', scales: true, label: 'turret range' },
  turretCost: { op: 'mul', scales: true, label: 'turret cost', lower: true },
  turretDmg: { op: 'mul', scales: true, label: 'turret damage' },
  buildTime: { op: 'mul', scales: true, label: 'build time', lower: true },
  structHp: { op: 'mul', scales: true, label: 'structure hp' },
  relayBuildTime: { op: 'mul', scales: true, label: 'relay build time', lower: true },
  relayHp: { op: 'mul', scales: true, label: 'relay hp' },
  wallCost: { op: 'mul', scales: true, label: 'wall cost', lower: true },
  wallBuildTime: { op: 'mul', scales: true, label: 'wall build time', lower: true },
  extractorIncome: { op: 'mul', scales: true, label: 'extractor income' },
  extractorCost: { op: 'add', scales: false, label: 'flux extractor cost', lower: true },
  demolishRefund: { op: 'mul', scales: true, label: 'demolish refund' }, // match refunds 50% of cost; 1.5 → 75%
  vaultSlots: { op: 'add', scales: false, label: 'Vault slots' },
  uplinkCost: { op: 'add', scales: false, label: 'flux Uplink cost', lower: true },
  strikeSplit: { op: 'add', scales: false, label: 'Orbital strike splits into', flag: true }, // 0 = one strike; n = n smaller strikes
  healZone: { op: 'add', scales: true, label: 's heal-wave regeneration zone' },
  healInstant: { op: 'mul', scales: true, label: 'heal wave instant healing' },
  powerCooldown: { op: 'mul', scales: true, label: 'power cooldowns', lower: true },
  extraPerkCard: { op: 'add', scales: false, label: 'perk card choice' },
  fieldIntel: { op: 'add', scales: true, label: 's earlier field window warning' },
  nestReveal: { op: 'add', scales: false, label: 'Nests and crates on the minimap', flag: true },
  teamAlienXp: { op: 'mul', scales: true, label: 'team alien XP' },
};

/**
 * Traits (DESIGN §3.7). Value at tier 1 is min..max by roll, then × TRAIT_TIER_SCALE.
 * Exactly one of stat / effect / module names what the value changes:
 *   stat with op 'up' → multiplier 1 + v; op 'down' → 1 - v; op 'add' → +v (maxHp)
 *   effect → itemEffects()[effect] += v
 *   module with op 'up' / 'down' / 'add' → as for stats, on moduleEffects()
 * target: 'soldier' (armor, implants, mods, programs, utilities) or 'module'.
 * drawback (rarer traits): a fixed downside, { stat|effect|module, value } where value is
 *   the multiplier (stats/mul module keys) or the amount added. Drawback traits add no gear rating.
 */
export const TRAIT_LIST = [
  // Assault
  { id: 'dmg_players', name: 'Ferocious', family: 'assault', target: 'soldier', stat: 'dmgPlayers', op: 'up', min: 0.04, max: 0.10 },
  { id: 'fire_rate', name: 'Hair Trigger', family: 'assault', target: 'soldier', stat: 'fireRate', op: 'up', min: 0.03, max: 0.08 },
  { id: 'quick_reload', name: 'Practised', family: 'assault', target: 'soldier', stat: 'reload', op: 'down', min: 0.05, max: 0.12 },
  { id: 'trigger_happy', name: 'Trigger Happy', family: 'assault', target: 'soldier', stat: 'fireRate', op: 'up', min: 0.2, max: 0.3,
    drawback: { stat: 'magazine', value: 0.8 } },
  { id: 'glass_cannon', name: 'Glass Cannon', family: 'assault', target: 'soldier', stat: 'dmgPlayers', op: 'up', min: 0.12, max: 0.2,
    drawback: { stat: 'maxHp', value: -15 } },
  // Breach
  { id: 'struct_dmg', name: 'Sapper', family: 'breach', target: 'soldier', stat: 'dmgStructures', op: 'up', min: 0.05, max: 0.14 },
  { id: 'blast_guard', name: 'Blast Guard', family: 'breach', target: 'soldier', effect: 'selfExplosiveDmg', min: 0.2, max: 0.5 },
  { id: 'demolisher', name: 'Demolisher', family: 'breach', target: 'soldier', stat: 'dmgStructures', op: 'up', min: 0.2, max: 0.3,
    drawback: { stat: 'dmgPlayers', value: 0.8 } },
  // Precision
  { id: 'headshot', name: 'Marksman', family: 'precision', target: 'soldier', effect: 'headshot', min: 0.1, max: 0.3 },
  { id: 'tight_spread', name: 'Steady Hands', family: 'precision', target: 'soldier', stat: 'spread', op: 'down', min: 0.05, max: 0.12 },
  // Bulwark
  { id: 'max_hp', name: 'Sturdy', family: 'bulwark', target: 'soldier', stat: 'maxHp', op: 'add', min: 5, max: 20 },
  { id: 'pylon_guard', name: 'Home Ground', family: 'bulwark', target: 'soldier', effect: 'pylonGuard', min: 0.08, max: 0.2 },
  { id: 'hardened', name: 'Hardened', family: 'bulwark', target: 'soldier', stat: 'dmgTaken', op: 'down', min: 0.02, max: 0.06 },
  { id: 'juggernaut', name: 'Juggernaut', family: 'bulwark', target: 'soldier', stat: 'maxHp', op: 'add', min: 25, max: 40,
    drawback: { effect: 'noSprint', value: 1 } },
  // Support
  { id: 'healing', name: 'Medic', family: 'support', target: 'soldier', stat: 'heal', op: 'up', min: 0.08, max: 0.25 },
  { id: 'repair', name: 'Mechanic', family: 'support', target: 'soldier', effect: 'repair', min: 0.1, max: 0.3 },
  { id: 'regen', name: 'Self-Mending', family: 'support', target: 'soldier', stat: 'regen', op: 'up', min: 0.1, max: 0.3 },
  // Hunter
  { id: 'alien_dmg', name: 'Xenobane', family: 'hunter', target: 'soldier', effect: 'alienDmg', min: 0.08, max: 0.25 },
  { id: 'alien_xp', name: 'Trophy Taker', family: 'hunter', target: 'soldier', effect: 'alienXp', min: 0.05, max: 0.15 },
  { id: 'loot_chance', name: 'Scrounger', family: 'hunter', target: 'soldier', effect: 'lootChance', min: 0.04, max: 0.1 },
  // Field
  { id: 'capture_speed', name: 'Claimant', family: 'field', target: 'soldier', effect: 'captureSpeed', min: 0.08, max: 0.25 },
  { id: 'zone_guard', name: 'Entrenched', family: 'field', target: 'soldier', effect: 'zoneDmgTaken', min: 0.05, max: 0.12 },
  // Mobility
  { id: 'loot_speed', name: 'Runner', family: 'mobility', target: 'soldier', effect: 'lootSpeed', min: 0.05, max: 0.12 },
  { id: 'program_cd', name: 'Overclocked', family: 'mobility', target: 'soldier', effect: 'programCooldown', min: 0.08, max: 0.2 },
  { id: 'fleet', name: 'Fleet', family: 'mobility', target: 'soldier', stat: 'speed', op: 'up', min: 0.02, max: 0.05 },
  { id: 'spring', name: 'Springheel', family: 'mobility', target: 'soldier', stat: 'jump', op: 'up', min: 0.04, max: 0.1 },
  { id: 'sprinter', name: 'Reckless Stride', family: 'mobility', target: 'soldier', stat: 'speed', op: 'up', min: 0.08, max: 0.12,
    drawback: { stat: 'dmgTaken', value: 1.1 } },

  // Commander module traits
  { id: 'cmd_turret_dmg', name: 'Fire Control', family: 'assault', target: 'module', module: 'turretDmg', op: 'up', min: 0.04, max: 0.1 },
  { id: 'cmd_power_cd', name: 'Rapid Ordnance', family: 'breach', target: 'module', module: 'powerCooldown', op: 'down', min: 0.05, max: 0.12 },
  { id: 'cmd_turret_range', name: 'Long Sight', family: 'precision', target: 'module', module: 'turretRange', op: 'up', min: 0.03, max: 0.08 },
  { id: 'cmd_struct_hp', name: 'Reinforced', family: 'bulwark', target: 'module', module: 'structHp', op: 'up', min: 0.04, max: 0.1 },
  { id: 'cmd_income', name: 'Efficient Bores', family: 'support', target: 'module', module: 'extractorIncome', op: 'up', min: 0.03, max: 0.08 },
  { id: 'cmd_alien_xp', name: 'Xenologist', family: 'hunter', target: 'module', module: 'teamAlienXp', op: 'up', min: 0.05, max: 0.12 },
  { id: 'cmd_field_intel', name: 'Early Warning', family: 'field', target: 'module', module: 'fieldIntel', op: 'add', min: 5, max: 15 },
  { id: 'cmd_build_time', name: 'Quick Assembly', family: 'mobility', target: 'module', module: 'buildTime', op: 'down', min: 0.05, max: 0.12 },
  { id: 'cmd_rush', name: 'Rush Order', family: 'mobility', target: 'module', module: 'buildTime', op: 'down', min: 0.15, max: 0.25,
    drawback: { module: 'structHp', value: 0.88 } },
  { id: 'cmd_glass_bastion', name: 'Overdriven Turrets', family: 'assault', target: 'module', module: 'turretDmg', op: 'up', min: 0.12, max: 0.2,
    drawback: { module: 'turretCost', value: 1.2 } },
];

/**
 * Base items (DESIGN §3.6). Fields:
 *   id, name, kind ('armor'|'implant'|'mod'|'program'|'utility'|'module'),
 *   slot (soldier slot = kind, or module slot), faction ('aurex'|'unbound'|null), families,
 *   stats? (upside, scales with tier), penalty? (fixed downside: stats, or module keys for modules),
 *   penaltyExemptRace? (race id the penalty does not apply to), effects? (effect id → value),
 *   drawback? (text), fits? (weapon id, mods), program? / utility? (ability parameters;
 *   keys listed in `scale` grow with tier strength, `cooldown` shrinks with it),
 *   module? (module key → value, upside), weight? (roll weight, default 1), desc,
 *   action? (id of a gear action in actions-data.js that wearing the item grants, e.g. 'gear.adrenal_surge').
 */
export const PIECE_LABELS = { head: 'Head', shoulders: 'Shoulders', chest: 'Chest', hands: 'Hands', legs: 'Legs', feet: 'Feet' };
const r1 = (v) => Math.round(v * 10) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;
const shareStats = (obj, share) => {
  if (!obj) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(obj)) out[k] = STAT_KEYS[k].add ? r1(v * share) : r3(v ** share);
  return out;
};
const shareEffects = (obj, share, piece) => {
  if (!obj) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k === 'extraCharges') { if (piece === 'chest') out[k] = v; }
    else out[k] = r3(v * share);
  }
  return Object.keys(out).length ? out : undefined;
};
const formatPenaltyDrawback = (penalty, exempt) => {
  if (!penalty) return undefined;
  const parts = Object.entries(penalty).map(([k, v]) => (
    STAT_KEYS[k].add ? `${v} ${STAT_KEYS[k].label}` : `${Math.round((v - 1) * 100)}% ${STAT_KEYS[k].label}`
  ));
  const text = parts.join(', ');
  return exempt ? `${text} for races other than ${exempt[0].toUpperCase() + exempt.slice(1)}` : text;
};

/** The 8 armor families (DESIGN §17.18), each expanded into 6 body pieces. */
export const ARMOR_FAMILIES = Object.freeze({
  weave: {
    name: 'Aurex Weave', faction: 'aurex', families: ['bulwark', 'support', 'precision'],
    stats: { maxHp: 20 }, desc: 'Light shielded weave.',
  },
  aegis: {
    name: 'Aurex Aegis', faction: 'aurex', families: ['bulwark', 'field', 'precision'],
    stats: { dmgTaken: 0.8 }, penalty: { speed: 0.92 }, desc: 'Heavy plate that soaks hits.',
  },
  scrapmail: {
    name: 'Unbound Scrap Mail', faction: 'unbound', families: ['bulwark', 'breach', 'assault'],
    stats: { maxHp: 35 }, penalty: { jump: 0.9 }, desc: 'Welded salvage plates.',
  },
  rig: {
    name: 'Unbound Rig', faction: 'unbound', families: ['breach', 'support', 'mobility'],
    stats: { maxHp: 10 }, effects: { extraCharges: 1 }, desc: 'Webbing with room for one more charge.',
  },
  graven: {
    name: 'Graven Bulwark', faction: null, families: ['bulwark', 'assault', 'breach'],
    stats: { maxHp: 40 }, penalty: { speed: 0.88 }, penaltyExemptRace: 'graven',
    action: 'gear.shockwave', desc: 'Exo-frame armor built for Graven shoulders; chest grants Shockwave.',
  },
  kestrel: {
    name: 'Kestrel Shroud', faction: null, families: ['mobility', 'precision', 'hunter'],
    stats: { speed: 1.1, jump: 1.15 }, penalty: { maxHp: -15 }, desc: 'A featherweight flight shroud.',
  },
  lumen: {
    name: 'Lumen Mantle', faction: null, families: ['support', 'mobility', 'field'],
    stats: { regen: 1.6 }, penalty: { maxHp: -10 }, desc: 'Nano-threaded mantle that feeds regeneration.',
  },
  sapper: {
    name: 'Sapper Coat', faction: null, families: ['breach', 'bulwark', 'field'],
    effects: { selfExplosiveDmg: 0.4 }, penalty: { maxHp: -10 }, desc: 'Blast-quilted coat for demolition crews.',
  },
});

const ARMOR_BASES = Object.entries(ARMOR_FAMILIES).flatMap(([family, def]) => (
  ARMOR_PIECES.map((piece) => {
    const share = ARMOR_SHARE[piece];
    const stats = shareStats(def.stats, share);
    const penalty = shareStats(def.penalty, share);
    const effects = shareEffects(def.effects, share, piece);
    const drawback = formatPenaltyDrawback(penalty, def.penaltyExemptRace);
    return {
      id: `armor.${family}.${piece}`,
      name: `${def.name} ${PIECE_LABELS[piece]}`,
      kind: 'armor',
      family,
      piece,
      slot: piece,
      faction: def.faction,
      families: def.families,
      ...(stats ? { stats } : {}),
      ...(penalty ? { penalty } : {}),
      ...(def.penaltyExemptRace ? { penaltyExemptRace: def.penaltyExemptRace } : {}),
      ...(effects ? { effects } : {}),
      ...(def.action && piece === 'chest' ? { action: def.action } : {}),
      ...(drawback ? { drawback } : {}),
      desc: def.desc,
    };
  })
));

export const BASE_LIST = [
  // ---- Armor (8 families × 6 pieces = 48) ----
  ...ARMOR_BASES,

  // ---- Implants (3 sockets: cortex, optic, spine) ----
  { id: 'implant.breacher', name: 'Breacher Cortex', kind: 'implant', socket: 'cortex', faction: 'unbound', families: ['breach', 'assault', 'field'],
    effects: { structDmgEnemyTerritory: 0.15 }, desc: 'Siege instincts wired into the cortex.' },
  { id: 'implant.optic', name: 'Steady Optic', kind: 'implant', socket: 'optic', faction: 'aurex', families: ['precision', 'bulwark', 'hunter'],
    effects: { steadySpread: 0.3 }, desc: 'Stabilising eye implant.' },
  { id: 'implant.adrenal', name: 'Adrenal Gland', kind: 'implant', socket: 'spine', faction: 'unbound', families: ['assault', 'support', 'mobility'],
    effects: { killHeal: 25 }, action: 'gear.adrenal_surge', desc: 'Floods the body after a kill; grants Adrenal Surge.' },
  { id: 'implant.hunter', name: "Hunter's Sense", kind: 'implant', socket: 'optic', faction: null, families: ['hunter', 'precision', 'mobility'],
    effects: { alienSight: 40, alienDmg: 0.2 }, desc: 'Tuned to Vey biosignatures.' },
  { id: 'implant.anchor', name: 'Field Anchor', kind: 'implant', socket: 'optic', faction: 'aurex', families: ['field', 'bulwark', 'support'],
    effects: { captureSpeed: 0.4, zoneDmgTaken: 0.2 }, desc: 'Syncs with capture beacons.' },
  { id: 'implant.reflex', name: 'Reflex Booster', kind: 'implant', socket: 'spine', faction: null, families: ['assault', 'mobility', 'precision'],
    stats: { reload: 0.75 }, effects: { swapSpeed: 0.25 }, desc: 'Faster hands.' },
  { id: 'implant.scavenger', name: 'Scavenger Chip', kind: 'implant', socket: 'cortex', faction: 'unbound', families: ['hunter', 'mobility', 'field'],
    effects: { pickupRadius: 6, lootChance: 0.15 }, desc: 'Magnetic pickup coil and salvage sense.' },
  { id: 'implant.mender', name: 'Mender Link', kind: 'implant', socket: 'cortex', faction: 'aurex', families: ['support', 'bulwark', 'field'],
    effects: { healerReturn: 0.2 }, action: 'gear.field_patch', desc: 'Shares the Nano Mender feedback loop; grants Field Patch.' },
  { id: 'implant.overclock', name: 'Overclock Core', kind: 'implant', socket: 'cortex', faction: 'unbound', families: ['assault', 'breach', 'mobility'],
    stats: { fireRate: 1.12 }, penalty: { maxHp: -15 }, drawback: '-15 hp', desc: 'Runs the nervous system hot.' },
  { id: 'implant.laststand', name: 'Last Stand', kind: 'implant', socket: 'spine', faction: null, families: ['bulwark', 'assault', 'hunter'],
    effects: { lastStand: 0.3 }, desc: 'Emergency damage dampers.' },

  // ---- Weapon mods ----
  { id: 'mod.burst', name: 'Burst Converter', kind: 'mod', faction: 'aurex', fits: 'carbine', families: ['assault', 'precision'],
    stats: { spread: 0.6, dmgPlayers: 1.15, dmgStructures: 1.15 }, effects: { burst: 1 }, penalty: { fireRate: 0.75 },
    drawback: 'slower sustained fire', desc: '3-round bursts with tighter spread.' },
  { id: 'mod.drum', name: 'Drum Feed', kind: 'mod', faction: 'unbound', fits: 'carbine', families: ['assault', 'bulwark'],
    stats: { magazine: 50 / 30 }, penalty: { reload: 1.4 }, drawback: '+40% reload time', desc: 'Magazine 30 → 50.' },
  { id: 'mod.slug', name: 'Slug Barrel', kind: 'mod', faction: 'aurex', fits: 'scatter', families: ['precision', 'assault'],
    effects: { slug: 55 }, desc: 'Single slug, accurate to 80 m.' },
  { id: 'mod.choke', name: 'Choke Flare', kind: 'mod', faction: null, fits: 'scatter', families: ['assault', 'precision'],
    stats: { spread: 0.7 }, effects: { pelletDelta: -1 }, desc: 'Pellets spread less.' },
  { id: 'mod.pierce', name: 'Piercing Coil', kind: 'mod', faction: 'aurex', fits: 'rail', families: ['precision', 'assault'],
    effects: { pierce: 1 }, desc: 'Shots go through the first player hit.' },
  { id: 'mod.overcharge', name: 'Overcharge', kind: 'mod', faction: 'unbound', fits: 'rail', families: ['precision', 'breach'],
    effects: { overcharge: 0.6 }, drawback: 'overheating holds the weapon briefly', desc: 'Hold fire to charge the shot.' },
  { id: 'mod.cluster', name: 'Cluster Warhead', kind: 'mod', faction: 'unbound', fits: 'launcher', families: ['breach', 'assault'],
    effects: { cluster: 4 }, desc: 'Rockets split into bomblets.' },
  { id: 'mod.tandem', name: 'Tandem Charge', kind: 'mod', faction: null, fits: 'launcher', families: ['breach', 'field'],
    stats: { dmgStructures: 1.4 }, penalty: { dmgPlayers: 0.6 }, drawback: '-40% damage to players', desc: 'Bunker-busting warhead.' },
  { id: 'mod.chain', name: 'Chain Emitter', kind: 'mod', faction: 'aurex', fits: 'mender', families: ['support', 'field'],
    effects: { chainHeal: 0.5 }, desc: 'The beam jumps to a second target.' },
  { id: 'mod.sticky', name: 'Sticky Casing', kind: 'mod', faction: 'unbound', fits: 'grenade', families: ['breach', 'assault'],
    effects: { sticky: 1 }, desc: 'Grenades stick to what they hit.' },
  { id: 'mod.hollow', name: 'Hollow Point', kind: 'mod', faction: null, fits: 'pistol', families: ['assault', 'precision'],
    stats: { dmgPlayers: 1.25 }, penalty: { dmgStructures: 0.5 }, drawback: '-50% damage to structures', desc: 'Expanding pistol rounds.' },

  // ---- Programs (active, key E) ----
  { id: 'program.cloak', name: 'Phase Cloak', kind: 'program', faction: 'aurex', families: ['mobility', 'assault', 'hunter'],
    program: { cooldown: 40, duration: 5, scale: ['duration'] }, desc: 'Near-invisible for 5 s; ends when you fire.' },
  { id: 'program.blink', name: 'Blink', kind: 'program', faction: null, families: ['mobility', 'precision', 'hunter'],
    program: { cooldown: 18, range: 10, scale: ['range'] }, desc: 'Teleport 10 m in the aim direction.' },
  { id: 'program.wall', name: 'Bastion Wall', kind: 'program', faction: 'aurex', families: ['bulwark', 'field', 'support'],
    program: { cooldown: 35, duration: 12, hp: 300, width: 4, scale: ['hp', 'duration'] }, desc: 'Deploy 4 m cover (300 hp) for 12 s.' },
  { id: 'program.scan', name: 'Pulse Scan', kind: 'program', faction: null, families: ['precision', 'hunter', 'field'],
    program: { cooldown: 30, duration: 6, radius: 50, scale: ['radius', 'duration'] }, desc: 'Reveal enemies within 50 m to your team for 6 s.' },
  { id: 'program.jack', name: 'Turret Jack', kind: 'program', faction: 'unbound', families: ['breach', 'mobility', 'assault'],
    program: { cooldown: 45, duration: 5, range: 15, scale: ['duration'] }, desc: 'Disable an enemy turret within 15 m for 5 s.' },
  { id: 'program.overdrive', name: 'Overdrive', kind: 'program', faction: 'unbound', families: ['assault', 'mobility', 'breach'],
    program: { cooldown: 40, duration: 4, speed: 1.3, fireRate: 1.3, scale: ['duration'] }, desc: '+30% speed and fire rate for 4 s.' },
  { id: 'program.beacon', name: 'Field Beacon', kind: 'program', faction: null, families: ['field', 'support', 'bulwark'],
    program: { cooldown: 50, duration: 8, weight: 2, scale: ['duration'] }, desc: 'Count as 2 soldiers in a capture zone for 8 s.' },

  // ---- Utilities (stacks, key 4) ----
  { id: 'utility.stim', name: 'Stim', kind: 'utility', faction: null, families: ['support', 'assault', 'mobility'],
    utility: { charges: 2, heal: 50, duration: 2, scale: ['heal'] }, desc: 'Heal 50 hp over 2 s.' },
  { id: 'utility.mine', name: 'Proximity Mine', kind: 'utility', faction: 'unbound', families: ['breach', 'bulwark', 'field'],
    utility: { charges: 2, dmg: 90, radius: 4, trigger: 3, scale: ['dmg'] }, desc: 'Placed; 90 damage.' },
  { id: 'utility.decoy', name: 'Decoy', kind: 'utility', faction: 'aurex', families: ['mobility', 'support', 'field'],
    utility: { charges: 2, duration: 6, scale: ['duration'] }, desc: 'Fake soldier that draws turret and bot fire for 6 s.' },
  { id: 'utility.flare', name: 'Target Flare', kind: 'utility', faction: 'aurex', families: ['precision', 'breach', 'field'],
    utility: { charges: 1, duration: 15, radius: 8, scale: ['duration'] }, desc: 'Marks a spot; your sentries and cannons prioritise it.' },
  { id: 'utility.repair', name: 'Repair Kit', kind: 'utility', faction: null, families: ['support', 'bulwark', 'field'],
    utility: { charges: 2, repair: 300, scale: ['repair'] }, desc: 'Repair 300 hp to a friendly structure.' },

  // ---- Commander modules ----
  { id: 'module.longwatch', name: 'Long Watch', kind: 'module', slot: 'doctrine', faction: 'aurex', families: ['precision', 'bulwark', 'assault'],
    module: { turretRange: 1.2 }, penalty: { turretCost: 1.15 }, drawback: 'Turret cost +15%', desc: 'Turret range +20%.' },
  { id: 'module.prefab', name: 'Prefab Works', kind: 'module', slot: 'doctrine', faction: null, families: ['mobility', 'support', 'bulwark'],
    module: { buildTime: 0.7 }, penalty: { structHp: 0.9 }, drawback: 'Structure hp -10%', desc: 'Build time -30%.' },
  { id: 'module.forward', name: 'Forward Doctrine', kind: 'module', slot: 'doctrine', faction: 'unbound', families: ['field', 'mobility', 'assault'],
    module: { relayBuildTime: 0.5 }, penalty: { relayHp: 0.5 }, drawback: 'Relay hp -50%', desc: 'Relays build 50% faster.' },
  { id: 'module.curtain', name: 'Iron Curtain', kind: 'module', slot: 'doctrine', faction: 'aurex', families: ['bulwark', 'field', 'support'],
    module: { wallCost: 0.5 }, penalty: { wallBuildTime: 1.5 }, drawback: 'Walls build 50% slower', desc: 'Walls cost 50% less.' },
  { id: 'module.deepbore', name: 'Deep Bore', kind: 'module', slot: 'logistics', faction: 'unbound', families: ['support', 'breach', 'hunter'],
    module: { extractorIncome: 1.25 }, penalty: { extractorCost: 40 }, drawback: 'Extractors cost +40', desc: 'Extractors +25% income.' },
  { id: 'module.salvage', name: 'Salvage Protocol', kind: 'module', slot: 'logistics', faction: null, families: ['support', 'mobility', 'breach'],
    module: { demolishRefund: 1.5 }, desc: 'Demolishing refunds 75% instead of 50%.' },
  { id: 'module.freight', name: 'Secure Freight', kind: 'module', slot: 'logistics', faction: 'aurex', families: ['hunter', 'field', 'bulwark'],
    module: { vaultSlots: 2 }, penalty: { uplinkCost: 100 }, drawback: 'Uplink costs +100', desc: 'Vault capacity +2.' },
  { id: 'module.splitlance', name: 'Split Lance', kind: 'module', slot: 'ordnance', faction: 'aurex', families: ['breach', 'precision', 'assault'],
    module: { strikeSplit: 3 }, desc: 'Orbital strike becomes 3 smaller strikes.' },
  { id: 'module.surge', name: 'Lingering Surge', kind: 'module', slot: 'ordnance', faction: 'unbound', families: ['support', 'field', 'bulwark'],
    module: { healZone: 10 }, penalty: { healInstant: 0.6 }, drawback: 'Heal wave heals 40% less instantly', desc: 'Heal wave leaves a 10 s regeneration zone.' },
  { id: 'module.xenoscope', name: 'Xenoscope', kind: 'module', slot: 'uplink', faction: null, families: ['hunter', 'support', 'mobility'],
    module: { extraPerkCard: 1 }, desc: 'One extra perk card to choose from at every alien level.' },
  { id: 'module.windowintel', name: 'Window Intel', kind: 'module', slot: 'uplink', faction: 'aurex', families: ['field', 'precision', 'mobility'],
    module: { fieldIntel: 30 }, desc: 'Field windows announced 30 s earlier to your team.' },
  { id: 'module.deepscan', name: 'Deep Scan', kind: 'module', slot: 'uplink', faction: 'unbound', families: ['hunter', 'field', 'breach'],
    module: { nestReveal: 1 }, desc: 'Alien nests and loot crates show on the team minimap.' },
];

/** Catalog maps by id. Armor pieces use slot = piece, implants slot = socket, others slot = kind. */
export const BASES = Object.freeze(Object.fromEntries(BASE_LIST.map((b) => [b.id, Object.freeze({ slot: b.piece ?? b.socket ?? b.kind, weight: 1, ...b })])));
export const TRAITS = Object.freeze(Object.fromEntries(TRAIT_LIST.map((t) => [t.id, Object.freeze(t)])));
