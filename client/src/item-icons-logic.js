// Item art pure logic (Track G.2): resolves atlas coordinates, SVG artwork, tier frame/pips,
// faction badges, and fallback glyphs without touching the DOM.

import { getBase } from '../../shared/game/items.js';
import {
  ARMOR_ATLAS, TIER_COLORS, TIER_NAMES, FACTION_BADGES, KIND_FALLBACK_GLYPH, SVG_ICONS,
} from './item-icons-data.js';

export const clampTier = (tier) => Math.min(5, Math.max(1, Math.round(Number(tier) || 1)));
export const tierColor = (tier) => TIER_COLORS[clampTier(tier) - 1];
export const tierName = (tier) => TIER_NAMES[clampTier(tier) - 1];

/**
 * Atlas cell coordinates and CSS background percentages for an armor base id (`armor.<family>.<piece>`).
 * Returns null if `baseId` is not a known armor piece in ARMOR_ATLAS.
 */
export function armorAtlasCell(baseId) {
  if (typeof baseId !== 'string' || !baseId.startsWith('armor.')) return null;
  const [, family, piece] = baseId.split('.');
  const row = ARMOR_ATLAS.families.indexOf(family);
  const col = ARMOR_ATLAS.pieces.indexOf(piece);
  if (row < 0 || col < 0) return null;
  const xPct = ARMOR_ATLAS.cols > 1 ? (col * 100) / (ARMOR_ATLAS.cols - 1) : 0;
  const yPct = ARMOR_ATLAS.rows > 1 ? (row * 100) / (ARMOR_ATLAS.rows - 1) : 0;
  return {
    url: ARMOR_ATLAS.url,
    family,
    piece,
    col,
    row,
    xPct,
    yPct,
    bgSizeX: ARMOR_ATLAS.cols * 100,
    bgSizeY: ARMOR_ATLAS.rows * 100,
  };
}

/**
 * Pure icon specification for an item object `{ base, tier, ... }` or a base id string.
 * `opts`: `{ tier?, faction?, kind? }` overrides when passing a bare base id or partial object.
 */
export function iconSpec(itemOrBaseId, opts = {}) {
  const isObj = itemOrBaseId && typeof itemOrBaseId === 'object';
  const baseId = isObj ? itemOrBaseId.base : itemOrBaseId;
  const base = baseId ? getBase(baseId) : null;
  const kind = base?.kind || opts.kind || (typeof baseId === 'string' ? baseId.split('.')[0] : null) || 'armor';
  const slot = base?.slot || base?.piece || base?.socket || kind;
  const tier = clampTier(opts.tier ?? (isObj ? itemOrBaseId.tier : undefined) ?? 1);
  const faction = opts.faction !== undefined ? opts.faction : (base?.faction ?? null);
  const factionBadge = faction && FACTION_BADGES[faction] ? { id: faction, ...FACTION_BADGES[faction] } : null;
  const atlas = kind === 'armor' ? armorAtlasCell(baseId) : null;
  const svg = !atlas && typeof baseId === 'string' ? (SVG_ICONS[baseId] ?? null) : null;
  const glyph = KIND_FALLBACK_GLYPH[kind] || '?';
  return {
    baseId: baseId || null,
    name: base?.name || baseId || '',
    kind,
    slot,
    tier,
    tierColor: tierColor(tier),
    tierName: tierName(tier),
    pips: tier,
    faction,
    factionBadge,
    atlas,
    svg,
    glyph,
  };
}
