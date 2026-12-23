// Explains the special attacks of each weapon (the loadout screen and the stronghold services screen show it). Pure
// functions, no DOM: every number comes from the action records (shared/game/actions-data.js, melee-data.js), the
// status table and the race x profession pairing (synergies-data.js, professions-data.js), so a balance change shows
// here without touching this file. Texts and labels: special-info-data.js.
//
//   weaponSpecials(weaponId, me) -> { weaponId, weapon, specials: [special], modifiers: [text], none, summary, pairing }
//   special: { id, name, desc, cost, cooldown, cast, castNote, range, numbers: [text], facts: [text], modifiers: [text], gcd }
//   specialsSummary(weaponId, me) -> 'Specials: Burst Volley, Suppress' | 'No special attacks'
//   specialsText(weaponId, me) -> the same as plain lines (a tooltip, the detail panel's fallback, tests)
//
// `me` is the soldier ({ race, prof }, a roster entry); without it the base numbers are shown.

import { WEAPONS } from '../../shared/game/data.js';
import { ACTIONS, ACTION_CONFIG, STATUSES } from '../../shared/game/actions-data.js';
import { tierOfWeapon, unitTier } from '../../shared/game/units-data.js';
import { ACTION_LIST as MELEE_ACTIONS, isMelee, isRanged } from '../../shared/game/melee-data.js';
import { PROFESSIONS } from '../../shared/game/professions-data.js';
import { getRace } from '../../shared/races.js';
import { settleMul as pairingSettleMul } from '../../shared/game/synergies.js';
import { effectiveRecord } from './action-effective.js';
import { SPECIAL_TEXT as T, PARAM_LABELS, PARAM_ORDER, STAT_LABELS, STATUS_TEXT, PARAM_SOURCES, UNIT_BLOWS, WEAPON_FACTS } from './special-info-data.js';

/** Every weapon-special record: the weapon actions of actions-data.js and the melee ones. */
export const SPECIAL_RECORDS = [...Object.values(ACTIONS), ...MELEE_ACTIONS].filter((r) => r.kind === 'weapon');

/** Does record `rec` belong to weapon `weaponId`? (A weapon requirement, a carried weapon like the grenade, or any melee weapon.) */
export function belongsTo(rec, weaponId) {
  const q = rec.requires || {};
  if (q.weapon && q.weapon !== weaponId) return false; // a weapon requirement narrows a melee one (the Breach Ram's blow)
  return q.weapon === weaponId || q.carry === weaponId || (!!q.melee && isMelee(weaponId));
}

/** The records of weapon `weaponId`'s special attacks, in listing order. */
export const specialRecords = (weaponId, records = SPECIAL_RECORDS) => records.filter((r) => belongsTo(r, weaponId));

const num = (n) => String(Math.round(n * 100) / 100);
/** 1.25 -> '+25%', 0.7 -> '-30%'. */
export function percent(mul) {
  const p = Math.round((mul - 1) * 100);
  return `${p >= 0 ? '+' : '-'}${Math.abs(p)}%`;
}

function paramText(key, v) {
  const L = PARAM_LABELS[key];
  if (v === undefined || v === null || !L) return null;
  switch (L.kind) {
    case 'mul': return `${L.label} x${num(v)}`;
    case 'count': return `${L.label}: ${v}`;
    case 'metres': return `${L.label}: ${num(v)} m`;
    case 'range': return `${L.label} ${v[0]}-${v[1]}`;
    case 'crit': return `${L.label} +${Math.round(v * 100)}%`;
    default: return `${L.label}: ${v}`;
  }
}

/** A status as text: 'Concussed: -45% speed for 2.5 s' (null when the table has no such status). */
export function statusText(id, statuses = STATUSES) {
  const s = statuses[id];
  if (!s) return null;
  const stats = Object.entries(s.stats || {}).map(([k, v]) => `${percent(v)} ${STAT_LABELS[k] || k}`).join(', ');
  return STATUS_TEXT(s.name, stats || 'no stat change', num(s.duration));
}

/** The text of how a cast ends early (from ACTION_CONFIG), or ''. */
export function castBreakText(castBreak, config = ACTION_CONFIG) {
  if (castBreak === 'move') return T.castBreak.move(config.castMoveTolerance);
  if (castBreak === 'damage') return T.castBreak.damage(config.castBreakDamage);
  if (castBreak === 'both') return T.castBreak.both(config.castMoveTolerance, config.castBreakDamage);
  return '';
}

/** What an ammo cost is counted in for this weapon. */
const ammoUnit = (weaponId) => T.ammoUnit[weaponId] || T.ammoUnit.default;

/** The cost of a record as text: '3 rounds', '1 grenade', '1 charge', 'free'. */
export function costText(rec, weaponId) {
  const c = rec.cost || {};
  const parts = [];
  if (c.ammo) parts.push(T.cost.ammo(c.ammo, ammoUnit(weaponId)));
  if (c.charge) parts.push(T.cost.charge(c.charge));
  return parts.length ? parts.join(' + ') : T.free;
}

/** Name of a pairing for modifier texts ('Lumen Herald'). */
export function pairingName(me) {
  if (!me?.race || !me?.prof || !PROFESSIONS[me.prof]) return null;
  return `${getRace(me.race).name} ${PROFESSIONS[me.prof].name}`;
}

/** Cooldown / cast / range lines saying how the pairing changed a record's own numbers. */
export function recordModifiers(rec, me) {
  const who = pairingName(me);
  if (!who) return [];
  const eff = effectiveRecord(rec, me);
  if (eff === rec) return [];
  const out = [];
  if (eff.cooldown !== rec.cooldown) out.push(T.modifier.cooldown(num(rec.cooldown), num(eff.cooldown), who));
  if (eff.cast !== rec.cast) out.push(T.modifier.cast(num(rec.cast), num(eff.cast), who));
  if (eff.range !== rec.range) out.push(T.modifier.range(num(rec.range), num(eff.range), who));
  return out;
}

/** Describe one special for weapon `weaponId` and soldier `me`: the effective numbers plus the base-record explanation. */
export function describeSpecial(rec, weaponId, me = null, statuses = STATUSES) {
  const unit = tierOfWeapon(weaponId) ? unitTier(tierOfWeapon(weaponId)) : null, blow = unit && UNIT_BLOWS[rec.id];
  if (blow) rec = { ...rec, cooldown: unit.cooldowns[rec.id] };             // the unit's own numbers (units-data.js) replace the record's
  const eff = (me && effectiveRecord(rec, me)) || rec;
  const params = { ...(rec.params || {}), ...(blow ? {} : PARAM_SOURCES[rec.id]?.() || {}) };
  const numbers = PARAM_ORDER.filter((k) => params[k] !== undefined).map((k) => paramText(k, params[k])).filter(Boolean);
  if (params.status) { const st = statusText(params.status, statuses); if (st) numbers.push(st); }
  const facts = [];
  if (blow) numbers.push(...blow(unit.swings));
  const f = WEAPON_FACTS[rec.id]?.(weaponId);
  if (f) facts.push(f);
  const cast = eff.cast || 0;
  return {
    id: rec.id,
    name: rec.name,
    desc: rec.desc || '',
    cost: costText(rec, weaponId),
    cooldown: eff.cooldown ? `${num(eff.cooldown)} s` : T.instant,
    cast: cast ? `${num(cast)} s` : T.instant,
    castNote: cast ? castBreakText(eff.castBreak) : '',
    range: eff.range ? `${num(eff.range)} m` : T.weaponRange,
    gcd: rec.gcd === false ? null : T.gcd(num(ACTION_CONFIG.gcd)),
    numbers,
    facts,
    modifiers: me ? recordModifiers(rec, me) : [],
  };
}

const bonusText = (a) => {
  const parts = [];
  if (a.dmgMul && a.dmgMul !== 1) parts.push(`${percent(a.dmgMul)} damage`);
  if (a.arMul && a.arMul !== 1) parts.push(`${percent(a.arMul)} accuracy`);
  return parts.join(', ');
};

/** What the profession (and pairing) does to weapon `weaponId` in general, as lines. Empty when it changes nothing. */
export function pairingModifiers(weaponId, me) {
  const prof = PROFESSIONS[me?.prof];
  if (!prof) return [];
  const a = prof.attack || {}, who = prof.name, out = [];
  if (a.close && bonusText(a.close)) out.push(T.modifier.close(who, a.close.range, bonusText(a.close)));
  if (a.far && bonusText(a.far)) out.push(T.modifier.far(who, a.far.range, bonusText(a.far)));
  const kind = isMelee(weaponId) ? 'melee' : isRanged(weaponId) ? 'ranged' : null;
  const k = kind && a[kind];
  if (k && bonusText(k)) out.push(T.modifier.kind(who, T.kindName[kind], bonusText(k)));
  if (kind === 'ranged') {
    const mul = (a.ranged?.settleMul ?? 1) * (me.race ? pairingSettleMul(me) : 1);
    if (mul < 1) out.push(T.modifier.settle(pairingName(me) || who, `${Math.round((1 - mul) * 100)}%`));
  }
  return out;
}

/** Everything the screens show for weapon `weaponId` (`null` = the sidearm only). */
export function weaponSpecials(weaponId, me = null, records = SPECIAL_RECORDS) {
  const id = weaponId || 'pistol';
  const w = WEAPONS[id];
  const specials = specialRecords(id, records).map((r) => describeSpecial(r, id, me));
  return {
    weaponId: id,
    weapon: w?.name || id,
    specials,
    modifiers: pairingModifiers(id, me),
    none: !specials.length,
    summary: specialsSummaryOf(specials),
    pairing: pairingName(me),
  };
}

function specialsSummaryOf(specials) {
  return specials.length ? `${T.summaryPrefix}${specials.map((s) => s.name).join(', ')}` : T.noneShort;
}

/** The one line for a weapon card. */
export const specialsSummary = (weaponId, me = null, records = SPECIAL_RECORDS) => weaponSpecials(weaponId, me, records).summary;

/** The cost / cooldown / cast / range of a described special as one line. */
export function metaLine(s) {
  const L = T.labels;
  return `${L.cost}: ${s.cost} · ${L.cooldown}: ${s.cooldown} · ${L.cast}: ${s.cast}${s.castNote ? ` (${s.castNote})` : ''} · ${L.range}: ${s.range}`;
}

/** The whole explanation as plain lines (a tooltip, tests). */
export function specialsText(weaponId, me = null, records = SPECIAL_RECORDS) {
  const d = weaponSpecials(weaponId, me, records);
  const lines = [T.heading(d.weapon)];
  if (d.none) lines.push(T.none);
  for (const s of d.specials) {
    lines.push(`${s.name}: ${s.desc}`);
    if (s.numbers.length) lines.push(`  ${s.numbers.join(' · ')}`);
    for (const f of s.facts) lines.push(`  ${f}`);
    lines.push(`  ${metaLine(s)}`);
    for (const m of s.modifiers) lines.push(`  ${m}`);
  }
  if (d.pairing) lines.push(T.pairing(d.pairing));
  for (const m of d.modifiers) lines.push(m);
  return lines.join('\n');
}
