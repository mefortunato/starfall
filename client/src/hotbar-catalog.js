// Everything a soldier of one profession can put on the action bar, for the menu's hotbar page (hotbar-settings.js): the same
// ids the match lists (systems/actions.js), with where each comes from. Pure: data only, so tests can import it.

import { ACTIONS } from '../../shared/game/actions-data.js';
import { ACTION_LIST as PROF_ACTIONS, PROFESSIONS } from '../../shared/game/professions-data.js';
import { ACTION_LIST as EXTRA_ACTIONS, EXTRAS } from '../../shared/game/extras-data.js';
import { ACTION_LIST as MELEE_ACTIONS } from '../../shared/game/melee-data.js';
import { ACTION_LIST as RECALL_ACTIONS } from '../../shared/game/recall-data.js';
import { ACTION_LIST as VISION_ACTIONS } from '../../shared/game/vision-data.js';
import { PERK_ACTIONS } from '../../shared/game/personal-perks-data.js';
import { BASES } from '../../shared/game/items.js';
import { WEAPONS, PRIMARIES } from '../../shared/game/data.js';
import { mayCarry } from '../../shared/game/arms-data.js';
import { UNIT_TIERS } from '../../shared/game/units-data.js';

const byId = (list) => Object.fromEntries(list.map((a) => [a.id, a]));

/** Records by action id, weapon switches included. */
export const HOTBAR_RECORDS = {
  ...ACTIONS, ...byId(MELEE_ACTIONS), ...byId(PROF_ACTIONS), ...byId(EXTRA_ACTIONS), ...byId(PERK_ACTIONS), ...byId(RECALL_ACTIONS), ...byId(VISION_ACTIONS),
  ...Object.fromEntries(Object.entries(WEAPONS).map(([id, w]) => [`weapon.${id}`, { id: `weapon.${id}`, name: w.name, kind: 'select', desc: `Take out the ${w.name}.` }])),
};

/** The guns a profession may ever carry, plus grenades. */
function carried(prof) {
  const who = { prof, rank: 3 };
  return [...['pistol', ...PRIMARIES, 'mender'].filter((w, i, a) => a.indexOf(w) === i && WEAPONS[w] && !WEAPONS[w].melee && mayCarry(w, who)), 'grenade'];
}

const grantedBy = (action) => Object.values(BASES).find((b) => b.action === action || (b.id === action && (b.kind === 'program' || b.kind === 'utility')))?.name;

/** The action book of the menu: [{ title, entries: [{ id, note }] }]. */
export function hotbarCatalog(prof) {
  const guns = carried(prof);
  const group = (title, entries) => ({ title, entries: entries.filter((e) => HOTBAR_RECORDS[e.id]) });
  const extra = EXTRAS[prof]?.actions ?? [];
  return [
    group('Profession actions', [
      ...PROFESSIONS[prof].actions.map((id) => ({ id })),
      ...extra.map((id, i) => ({ id, note: `${EXTRAS[prof].name}, rank ${'I'.repeat(i + 1)}` })).filter((e) => e.id),
    ]),
    group('Blade actions', [...MELEE_ACTIONS.filter((a) => !a.requires?.weapon).map((a) => ({ id: a.id })), { id: 'basic.reload' }]),
    group('Weapons', [...UNIT_TIERS.map((u, i) => ({ id: `weapon.${u.weapon}`, note: `Unit ${i + 1}` })), ...guns.map((w) => ({ id: `weapon.${w}` }))]),
    group('Weapon specials', Object.values(ACTIONS).filter((a) => a.kind === 'weapon' && guns.includes(a.requires?.weapon ?? a.requires?.carry)).map((a) => ({ id: a.id, note: WEAPONS[a.requires.weapon ?? a.requires.carry]?.name }))),
    group('From gear', Object.values(ACTIONS).filter((a) => ['program', 'utility', 'gear'].includes(a.kind)).map((a) => ({ id: a.id, note: `Needs ${grantedBy(a.kind === 'gear' ? a.id : a.requires?.item) ?? 'gear'}` }))),
    group('Carried items', [...RECALL_ACTIONS, ...VISION_ACTIONS].map((a) => ({ id: a.id, note: 'Bought at deploy' }))),
    group('Perk actions', PERK_ACTIONS.map((a) => ({ id: a.id, note: 'Drafted in battle' }))),
  ].filter((g) => g.entries.length);
}

/** What a soldier holds on their first deploy: the bar shows these in their usual slots until the player moves something. */
export const startingActions = (prof) => [...MELEE_ACTIONS.filter((a) => !a.requires?.weapon).map((a) => a.id), ...PROFESSIONS[prof].actions, 'basic.reload', `weapon.${UNIT_TIERS[0].weapon}`];
