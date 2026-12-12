// Race x profession synergies: the pure rules (docs/DESIGN.md §17.8, data in synergies-data.js). No match state here:
// every function takes a soldier (anything with `race` and `prof`) or a race and a profession id, so the server, the
// page (solo) and the picker read the same answers. The match systems (systems/professions.js, systems/pets.js) call
// these; nothing here knows about bots, so bots get the same effects as people.

import { combineStats } from './stats.js';
import { SYNERGIES } from './synergies-data.js';

export const synergyKey = (race, prof) => `${race}.${prof}`;

/** The entry for a race and profession id, or null (unknown pair). */
export const synergyFor = (race, prof) => SYNERGIES[synergyKey(race, prof)] ?? null;

const entryOf = (p) => (p ? synergyFor(p.race, p.prof) : null);
const tw = (p) => entryOf(p)?.tweaks ?? NONE;
const NONE = Object.freeze({});

/** What the picker and stat sheet show for a pairing: { key, tier, name, text, trick?, cost?, mismatch, warn? } or null. */
export function describeSynergy(race, prof) {
  const e = synergyFor(race, prof);
  if (!e) return null;
  return {
    key: synergyKey(race, prof), tier: e.tier, name: e.name, text: e.text,
    trick: e.trick ?? null, cost: e.cost ?? null, mismatch: !!e.mismatch, warn: e.warn ?? null,
  };
}

/** Every pairing for the picker: { 'race.prof': description }. */
export function listSynergies() {
  const out = {};
  for (const key of Object.keys(SYNERGIES)) { const [r, pr] = key.split('.'); out[key] = describeSynergy(r, pr); }
  return out;
}

/** Always-on stats of the pairing, combined into `stats` (playerStats hook). */
export function applyStats(stats, p) {
  const e = entryOf(p);
  return e && Object.keys(e.stats).length ? combineStats(stats, e.stats) : stats;
}

/** Stats a timed effect ('stance', 'frenzy') adds for its holder p while it lasts; null when the pairing has none. */
export const effectStats = (p, effectId) => tw(p).effectStats?.[effectId] ?? null;

/** x duration of an effect that p casts. */
export const effectDuration = (p, effectId) => tw(p).effectDuration?.[effectId] ?? 1;

/** Number of a profession action: fx[key] of p's pairing, `fallback` (neutral 1, or the base number) when absent. */
export const fx = (p, key, fallback = 1) => tw(p).fx?.[key] ?? fallback;

/** An action's own value for key ('cast' | 'cooldown' | 'range' | 'castBreak') under p's pairing, else `value`. */
export function actionValue(p, actionId, key, value) {
  const a = tw(p).action?.[actionId];
  return a && Object.hasOwn(a, key) ? a[key] : value;
}

/** Cooldown (s) an action starts with for p: the pairing's own value, then the cooldown multipliers (profession actions only). */
export function cooldownFor(seconds, p, actionId, hpFrac = 1) {
  const t = tw(p);
  seconds = actionValue(p, actionId, 'cooldown', seconds);
  if (!actionId.startsWith('prof.')) return seconds;
  if (t.cooldownMul) seconds *= t.cooldownMul;
  if (t.healthyCooldown && hpFrac >= t.healthyCooldown.above) seconds *= t.healthyCooldown.mul;
  return seconds;
}

/** x ranged settle time for p. */
export const settleMul = (p) => tw(p).settleMul ?? 1;

/** x damage from Rage while Frenzy lasts (hpFrac = hp / maxHp); 1 without the pairing. */
export const rageMul = (p, hpFrac) => (tw(p).rage ? 1 + tw(p).rage.max * (1 - Math.min(1, Math.max(0, hpFrac))) : 1);

/** x attack rating from Entrenched: still = seconds standing still, moving = is the soldier moving now. */
export function entrenchMul(p, still, moving) {
  const E = tw(p).entrench;
  if (!E) return 1;
  return moving ? E.moving : 1 + Math.min(E.max, E.perSec * still);
}

/** Modifiers for p's pet, copied onto the pet when it is called: { regenShare, hpMul, speedMul, dmgMul, repairMul } (neutral defaults). */
export function petMods(p) {
  return { regenShare: 0, hpMul: 1, speedMul: 1, dmgMul: 1, repairMul: 1, ...(tw(p).pet ?? NONE) };
}
