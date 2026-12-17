// Pure logic for the shared item card component (Track G.3): builds structured card data,
// kind·slot labels, faction names, weapon-fit labels, and slot comparisons without DOM or three.js.

import { describeItem, gearRating, getBase } from '../../shared/game/items.js';
import { WEAPONS } from '../../shared/game/data.js';
import { iconSpec } from './item-icons-logic.js';

export const SLOT_LABELS = {
  armor: 'Armor',
  implant: 'Implant',
  head: 'Head',
  shoulders: 'Shoulders',
  chest: 'Chest',
  hands: 'Hands',
  legs: 'Legs',
  feet: 'Feet',
  cortex: 'Cortex',
  optic: 'Optic',
  spine: 'Spine',
  mod: 'Weapon mod',
  program: 'Program',
  utility: 'Utility',
  doctrine: 'Doctrine',
  logistics: 'Logistics',
  ordnance: 'Ordnance',
  uplink: 'Uplink',
};

export const KIND_LABELS = {
  armor: 'Armor',
  implant: 'Implant',
  mod: 'Weapon mod',
  program: 'Program',
  utility: 'Utility',
  module: 'Module',
};

const round1 = (v) => Math.round(v * 10) / 10;

/**
 * Resolve the single best comparison target from `worn` (null, an item, or an array of items in the slot).
 * For multi-slot arrays (e.g. 2 mod slots): if any slot is empty, returns null (empty slot);
 * otherwise returns the lowest-rated equipped item in that slot.
 */
export function pickCompareTarget(worn) {
  if (!worn) return null;
  if (!Array.isArray(worn)) return worn;
  if (worn.some((it) => !it)) return null;
  let best = worn[0] || null;
  let minR = best ? gearRating(best) : 0;
  for (let i = 1; i < worn.length; i++) {
    const it = worn[i];
    if (!it) return null;
    const r = gearRating(it);
    if (r < minR) {
      minR = r;
      best = it;
    }
  }
  return best;
}

/**
 * Compare `item` against `worn` (item, array of items, or null).
 * Returns `{ status: 'empty'|'upgrade'|'sidegrade'|'downgrade'|'same', label, delta, itemRating, wornRating, wornName }`.
 */
export function compareItems(item, worn) {
  const itemRating = gearRating(item);
  const target = pickCompareTarget(worn);
  if (!target) {
    return {
      status: 'empty',
      label: 'Empty slot',
      delta: itemRating,
      itemRating,
      wornRating: 0,
      wornName: null,
    };
  }
  const wornRating = gearRating(target);
  const wornName = getBase(target.base)?.name || target.base || null;
  if (item?.uid && target.uid && item.uid === target.uid) {
    return {
      status: 'same',
      label: 'Equipped',
      delta: 0,
      itemRating,
      wornRating,
      wornName,
    };
  }
  const delta = round1(itemRating - wornRating);
  if (delta > 0) {
    return {
      status: 'upgrade',
      label: `Upgrade (+${delta})`,
      delta,
      itemRating,
      wornRating,
      wornName,
    };
  }
  if (delta < 0) {
    return {
      status: 'downgrade',
      label: `Downgrade (${delta})`,
      delta,
      itemRating,
      wornRating,
      wornName,
    };
  }
  return {
    status: 'sidegrade',
    label: 'Sidegrade',
    delta: 0,
    itemRating,
    wornRating,
    wornName,
  };
}

/**
 * Human-readable kind · slot subtitle, e.g. "Armor · Legs", "Implant · Optic", "Program".
 */
export function kindSlotLabel(base, desc) {
  const kind = desc?.kind || base?.kind || '';
  const slot = desc?.slot || base?.slot || '';
  if (kind === 'armor' || kind === 'implant') {
    return `${KIND_LABELS[kind] || kind} · ${SLOT_LABELS[slot] || slot}`;
  }
  if (kind === 'module') {
    return `${KIND_LABELS.module} · ${SLOT_LABELS[slot] || slot}`;
  }
  return KIND_LABELS[kind] || SLOT_LABELS[slot] || kind || '';
}

/**
 * Pure view-model for `itemCard(item, opts)`.
 * `opts`: `{ worn?, compact?, maxLines?, extra?, hint? }`
 *   - `worn`: pass `undefined` to omit comparison, or `null | item | item[]` to show comparison.
 *   - `compact`: boolean (default false).
 *   - `maxLines`: optional limit on total base+trait lines in compact mode.
 *   - `extra`: string[] of extra lines (e.g. charges, attunement, source).
 *   - `hint`: dim footer action hint.
 */
export function itemCardSpec(item, opts = {}) {
  const d = describeItem(item);
  const base = getBase(item?.base);
  const icon = iconSpec(item);
  const rating = gearRating(item);
  const fitsId = d.fits || base?.fits || null;
  const fitsName = fitsId ? (WEAPONS[fitsId]?.name || fitsId) : null;

  const nTraits = (item?.traits || []).length;
  const allLines = d.lines || [];
  const baseLines = allLines.slice(0, Math.max(0, allLines.length - nTraits)).map((text) => ({
    text,
    bad: text.startsWith('Drawback'),
  }));
  const traitLines = allLines.slice(Math.max(0, allLines.length - nTraits)).map((text, idx) => {
    const tr = item?.traits?.[idx];
    return {
      text,
      id: tr?.id || null,
      bad: text.includes('Drawback') || text.includes('-'),
    };
  });

  const desc = base?.desc && !base.program && !base.utility ? base.desc : null;
  const compare = opts.worn !== undefined ? compareItems(item, opts.worn) : null;

  return {
    name: d.name,
    tier: icon.tier,
    tierName: d.tierName || icon.tierName,
    tierColor: icon.tierColor,
    kind: d.kind || icon.kind,
    slot: d.slot || icon.slot,
    kindSlot: kindSlotLabel(base, d),
    faction: icon.faction,
    factionName: icon.factionBadge?.name || null,
    factionColor: icon.factionBadge?.color || null,
    fits: fitsId,
    fitsName,
    rating,
    desc,
    baseLines,
    traitLines,
    compare,
    extra: opts.extra || [],
    hint: opts.hint || null,
    compact: !!opts.compact,
    maxLines: opts.maxLines ?? (opts.compact ? 2 : null),
  };
}
