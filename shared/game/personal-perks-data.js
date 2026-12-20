// Tunables for personal perks (docs/DESIGN.md §16.5, system shared/game/systems/personal-perks.js).
// Per soldier, per match: XP from kills, assists, structure damage, healing and repair, and alien kills grows a
// level; every level from 2 up gives one perk point; a point buys the next rank of one of four lines.
// Ranks 2 and 4 of each line unlock a perk action (records below; the match.actions.register contract is in
// docs/contracts/combat.md). Nothing here is persistent: a new match starts everyone at level 1.

export const PP = {
  maxLevel: 10,
  baseXp: 300,            // XP from level 1 to 2
  growth: 1.18,           // each level needs this much more than the one before (10 levels ~ 6400 XP in all; an active soldier is level 6-8 at match end)
  pointsPerLevel: 1,
  messageEvery: 1,        // s: at most one XP update per player per second (level-ups and buys go at once)
  tauntEvery: 0.2,        // s: how often a taunt re-aims the aliens and bots it covers
  assistWindow: 10,       // s: a soldier who hurt the victim this recently gets the assist XP
  xp: {
    kill: 100,            // an enemy soldier killed
    assist: 40,
    alien: 2.5,           // x the alien type's xp value (skitter 4 -> 10 ... tyrant 150 -> 375)
    structDamage: 0.05,   // per point of damage to an enemy structure
    structDestroyed: 40,  // bonus for the soldier who destroys one, plus this fraction of its max hp
    structDestroyedHp: 0.02,
    heal: 0.25,           // per hp restored to an ally (Nano Mender and Triage)
    repair: 0.05,         // per hp of repair or construction work on a friendly structure
    revive: 60,
  },
  // Style weights for match.pperks.score(p, id): which line suits the weapon a soldier holds.
  score: {
    base: 1, sameLine: 0.6, rankDrop: 0.15, weapon: 1.5,
    style: 2.5,           // bonus for the line a bot's style (p.bot.style) favours; beats the held weapon's line
    styleLine: { rifleman: 'vanguard', breacher: 'breacher', sapper: 'breacher', marksman: 'marksman', medic: 'medic' },
    weaponLine: { pistol: 'vanguard', carbine: 'marksman', scatter: 'vanguard', rail: 'marksman', launcher: 'breacher', grenade: 'breacher', mender: 'medic', blade: 'vanguard', arcblade: 'vanguard', breaker: 'vanguard', ram: 'breacher' },
  },
};

/**
 * Lines and ranks. rank.stats: playerStats additions (see shared/game/stats.js; multipliers multiply, maxHp/def/crit add).
 * rank.attack: modifyAttack tweaks (structDmgMul: damage multiplier against structures).
 * rank.action: perk action unlocked by owning this rank.
 */
export const LINES = [
  {
    id: 'breacher', name: 'Breacher', desc: 'Sieging structures.',
    ranks: [
      { name: 'Shaped Charges', desc: '+8% damage to structures.', stats: { dmgStructures: 1.08 } },
      { name: 'Charge Placement', desc: '+7% damage to structures. Unlocks Charge Placement.', stats: { dmgStructures: 1.07 }, action: 'perk.breacher.charge' },
      { name: 'Armour Piercing', desc: '+10% damage to structures.', attack: { structDmgMul: 1.1 } },
      { name: 'Overpressure', desc: '+10% damage to structures. Unlocks Overpressure.', stats: { dmgStructures: 1.1 }, action: 'perk.breacher.overpressure' },
    ],
  },
  {
    id: 'marksman', name: 'Marksman', desc: 'Single-target damage.',
    ranks: [
      { name: 'Steady Hands', desc: '+6% attack rating.', stats: { ar: 1.06 } },
      { name: 'Called Shot', desc: '+5% crit chance. Unlocks Called Shot.', stats: { crit: 0.05 }, action: 'perk.marksman.called' },
      { name: 'Eagle Eye', desc: '+6% attack rating.', stats: { ar: 1.06 } },
      { name: 'Mark Target', desc: '+6% crit chance, +15% crit damage. Unlocks Mark Target.', stats: { crit: 0.06, critMul: 1.15 }, action: 'perk.marksman.mark' },
    ],
  },
  {
    id: 'medic', name: 'Medic', desc: 'Healing and support.',
    ranks: [
      { name: 'Steady Beam', desc: '+12% healing.', stats: { heal: 1.12 } },
      { name: 'Triage Field', desc: '+10% healing. Unlocks Triage Field.', stats: { heal: 1.1 }, action: 'perk.medic.triage' },
      { name: 'Field Hardening', desc: '+12% healing, +10 health.', stats: { heal: 1.12, maxHp: 10 } },
      { name: 'Revive Pulse', desc: '+15% healing. Unlocks Revive Pulse.', stats: { heal: 1.15 }, action: 'perk.medic.revive' },
    ],
  },
  {
    id: 'vanguard', name: 'Vanguard', desc: 'Holding ground.',
    ranks: [
      { name: 'Plated', desc: '+2 defence.', stats: { def: 2 } },
      { name: 'Bulwark Stance', desc: '+15 health. Unlocks Bulwark Stance.', stats: { maxHp: 15 }, action: 'perk.vanguard.bulwark' },
      { name: 'Bastion', desc: '+2 defence, 5% less damage taken.', stats: { def: 2, dmgTaken: 0.95 } },
      { name: 'Taunt', desc: '+20 health, +2 defence. Unlocks Taunt.', stats: { maxHp: 20, def: 2 }, action: 'perk.vanguard.taunt' },
    ],
  },
];

export const LINE_IDS = LINES.map((l) => l.id);
/** Perk ids are `<line>.<rank>`: 'medic.3'. */
export const PERKS_BY_ID = Object.fromEntries(
  LINES.flatMap((l) => l.ranks.map((r, i) => [`${l.id}.${i + 1}`, { ...r, id: `${l.id}.${i + 1}`, line: l.id, rank: i + 1 }])),
);

/** Numbers of the perk actions (handlers read these; the records below hold the cooldowns and casts). */
export const PERK_FX = {
  charge: { dmg: [480, 560], range: 8 },                 // m to the structure's edge; damage when the 3 s cast completes
  overpressure: { attacks: 3, mul: 1.5, window: 15 },    // next 3 attacks vs structures x1.5, within 15 s
  called: { window: 15, critAdd: 1 },                    // the next attack within 15 s cannot miss and crits
  mark: { range: 60, duration: 10, arMul: 1.25 },        // the marked target is easier to hit for the whole team
  triage: { radius: 12, heal: 60 },                      // hp to every ally in reach (x the heal stat)
  revive: { radius: 18, hpFrac: 0.6 },                   // the nearest dead ally returns at the caster with this share of hp
  bulwark: { duration: 8, stats: { dmgTaken: 0.7, speed: 0.8 } },
  taunt: { radius: 25, duration: 6 },
};

/** Action records for match.actions.register (docs/contracts/combat.md, "Action ids and records"). */
export const PERK_ACTIONS = [
  { id: 'perk.breacher.charge', name: 'Charge Placement', kind: 'perk', icon: 'charge', target: 'enemy', range: PERK_FX.charge.range, los: false,
    cooldown: 45, gcd: true, cast: 3, castBreak: 'both', cost: {}, requires: { perk: 'breacher.2' },
    desc: 'Plant a charge on an enemy structure; after 3 s it deals heavy damage.' },
  { id: 'perk.breacher.overpressure', name: 'Overpressure', kind: 'perk', icon: 'overpressure', target: 'self', range: null, los: false,
    cooldown: 30, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'breacher.4' },
    desc: 'Your next 3 attacks against structures deal 50% more damage.' },
  { id: 'perk.marksman.called', name: 'Called Shot', kind: 'perk', icon: 'called', target: 'self', range: null, los: false,
    cooldown: 25, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'marksman.2' },
    desc: 'Your next attack cannot miss and is a critical hit.' },
  { id: 'perk.marksman.mark', name: 'Mark Target', kind: 'perk', icon: 'mark', target: 'enemy', range: PERK_FX.mark.range, los: true,
    cooldown: 30, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'marksman.4' },
    desc: 'Your team has 25% more attack rating against the target for 10 s.' },
  { id: 'perk.medic.triage', name: 'Triage Field', kind: 'perk', icon: 'triage', target: 'self', range: null, los: false,
    cooldown: 40, gcd: true, cast: 1.5, castBreak: 'move', cost: {}, requires: { perk: 'medic.2' },
    desc: 'Heal every ally within 12 m.' },
  { id: 'perk.medic.revive', name: 'Revive Pulse', kind: 'perk', icon: 'revive', target: 'self', range: null, los: false,
    cooldown: 90, gcd: true, cast: 2, castBreak: 'both', cost: {}, requires: { perk: 'medic.4' },
    desc: 'Instantly redeploy the nearest dead ally at your position.' },
  { id: 'perk.vanguard.bulwark', name: 'Bulwark Stance', kind: 'perk', icon: 'bulwark', target: 'self', range: null, los: false,
    cooldown: 40, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'vanguard.2' },
    desc: 'For 8 s take 30% less damage and move 20% slower.' },
  { id: 'perk.vanguard.taunt', name: 'Taunt', kind: 'perk', icon: 'taunt', target: 'self', range: null, los: false,
    cooldown: 30, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'vanguard.4' },
    desc: 'For 6 s aliens and enemy bots within 25 m attack you.' },
];
export const PERK_ACTION_BY_ID = Object.fromEntries(PERK_ACTIONS.map((a) => [a.id, a]));
