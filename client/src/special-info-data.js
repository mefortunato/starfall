// Texts and labels of the weapon special-attack explanations (client/src/special-info.js): the loadout screen and the
// stronghold services screen explain what each weapon's specials do. The explanations are built from the action records
// (shared/game/actions-data.js, melee-data.js), the status table and the race x profession pairing, so nothing here
// repeats a game number: only words, and which numbers of a record are worth showing.

import { MELEE } from '../../shared/game/melee-data.js';

export const SPECIAL_TEXT = {
  none: 'No special attacks.',
  noneShort: 'No special attacks',
  summaryPrefix: 'Specials: ',
  heading: (weapon) => `${weapon}: special attacks`,
  pairing: (name) => `Your pairing: ${name}`,
  noModifier: 'Your pairing changes nothing here.',
  labels: { cost: 'Cost', cooldown: 'Cooldown', cast: 'Cast', range: 'Range' },
  free: 'free',
  instant: 'instant',
  weaponRange: 'weapon range',
  infoButton: 'i',
  infoTitle: (weapon) => `Show ${weapon}'s special attacks`,
  gcd: (s) => `Shares a ${s} s global cooldown with other actions.`,
  castBreak: {
    move: (m) => `breaks if you move more than ${m} m`,
    damage: (d) => `breaks on a hit of ${d} or more`,
    both: (m, d) => `breaks if you move more than ${m} m or take a hit of ${d} or more`,
  },
  cost: {
    ammo: (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`,
    charge: (n) => `${n} charge${n === 1 ? '' : 's'}`,
  },
  // What a unit of `cost.ammo` is for a weapon (the default is a round of its magazine).
  ammoUnit: { default: 'round', grenade: 'grenade' },
  modifier: {
    cooldown: (from, to, who) => `Cooldown ${from} s -> ${to} s (${who})`,
    cast: (from, to, who) => `Cast ${from} s -> ${to} s (${who})`,
    range: (from, to, who) => `Range ${from} m -> ${to} m (${who})`,
    close: (who, range, what) => `${who}: within ${range} m ${what}`,
    far: (who, range, what) => `${who}: beyond ${range} m ${what}`,
    kind: (who, kind, what) => `${who}: ${kind} weapons ${what}`,
    settle: (who, pct) => `${who}: ranged weapons are ready ${pct} sooner after you stop`,
  },
  kindName: { melee: 'melee', ranged: 'ranged' },
};

/** How the numbers of an action record's `params` read. kind: 'mul' (x1.3), 'count', 'metres', 'range' ([a, b]), 'crit' (+35% chance). */
export const PARAM_LABELS = {
  dmgMul: { label: 'Damage', kind: 'mul' },
  arMul: { label: 'Accuracy', kind: 'mul' },
  rolls: { label: 'Attack rolls', kind: 'count' },
  critAdd: { label: 'Crit chance', kind: 'crit' },
  push: { label: 'Knock-back', kind: 'metres' },
  structMul: { label: 'Against structures', kind: 'mul' },
  splashMul: { label: 'Blast size', kind: 'mul' },
  heal: { label: 'Heals', kind: 'range' },
  repair: { label: 'Repairs', kind: 'range' },
  lumenBoost: { label: 'On Lumen targets', kind: 'mul' },
};
/** Params shown, in order (anything else in a record stays out of the text). `status` is a name in the STATUSES table. */
export const PARAM_ORDER = ['rolls', 'dmgMul', 'arMul', 'critAdd', 'structMul', 'splashMul', 'push', 'heal', 'repair', 'lumenBoost'];

/** Names of the stats a status changes (actions-data.js STATUSES stats). */
export const STAT_LABELS = { ar: 'AR', speed: 'speed', dmgTaken: 'damage taken', def: 'DEF', crit: 'crit', maxHp: 'max hp', dmgPlayers: 'damage dealt', fireRate: 'fire rate', regen: 'regen' };
export const STATUS_TEXT = (name, stats, seconds) => `${name}: ${stats} for ${seconds} s`;

/**
 * Records that keep their numbers outside `params` (the melee actions read MELEE): record id -> () => the params to show.
 */
export const PARAM_SOURCES = {
  'melee.dash': () => ({ dmgMul: MELEE.dash.dmgMul, arMul: MELEE.dash.arMul }),
  'melee.stagger': () => ({ dmgMul: MELEE.stagger.dmgMul, arMul: MELEE.stagger.arMul }),
};
/** Per-weapon facts: record id -> (weaponId) -> text or null. */
export const WEAPON_FACTS = {
  'melee.stagger': (weaponId) => (MELEE.stagger.stun[weaponId] ? `Stuns a creature for ${MELEE.stagger.stun[weaponId]} s with this weapon` : null),
  'melee.dash': () => `Works from ${MELEE.dash.minRange} to ${MELEE.dash.maxRange} m`,
};

/** A unit's own weapon strikes with its own swings (units-data.js): what the two melee actions do with it. */
export const UNIT_BLOWS = {
  'melee.dash': (S) => [`${S.lunge.dmg} damage to a soldier`, `lands ${S.lunge.windup} s after you arrive`],
  'melee.stagger': (S) => [`${S.heavy.dmg} damage to a soldier`, `lands after ${S.heavy.windup} s`, 'breaks a guard'],
};
