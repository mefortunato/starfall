// Item art data (Track G.2): armor atlas layout, tier/faction visual metadata, fallback glyphs,
// and hand-authored SVG icons for every implant, mod, program, utility, and commander module.
// Pure data module — no DOM or three.js imports so Node unit tests can import it directly.

import { ARMOR_FAMILIES, ARMOR_PIECES } from '../../shared/game/items-data.js';

/** Armor icon atlas layout (rendered by tools/icons/render-armor-icons.mjs). */
export const ARMOR_ATLAS = Object.freeze({
  url: '/icons/armor.webp',
  cols: ARMOR_PIECES.length,
  rows: Object.keys(ARMOR_FAMILIES).length,
  cell: 128,
  families: Object.freeze(Object.keys(ARMOR_FAMILIES)),
  pieces: Object.freeze([...ARMOR_PIECES]),
});

/** Tier colours, index = tier - 1 (Standard, Refined, Superior, Prototype, Relic). */
export const TIER_COLORS = Object.freeze(['#c9d3dc', '#6dff7a', '#4aa8ff', '#c77dff', '#ffb238']);
export const TIER_NAMES = Object.freeze(['Standard', 'Refined', 'Superior', 'Prototype', 'Relic']);

/** Faction corner badge metadata. */
export const FACTION_BADGES = Object.freeze({
  aurex: Object.freeze({ label: 'A', name: 'Aurex Consortium', color: '#4fc3f7' }),
  unbound: Object.freeze({ label: 'U', name: 'The Unbound', color: '#ff8a4a' }),
});

/** Fallback single-glyph icon per item kind. */
export const KIND_FALLBACK_GLYPH = Object.freeze({
  armor: '⛨',
  implant: '◈',
  mod: '⚙',
  program: '⚡',
  utility: '✚',
  module: '▣',
});

/**
 * Hand-authored SVG icon bodies (viewBox="0 0 32 32") keyed by item base id.
 * Uses `currentColor` for primary strokes/fills (tinted by tier or neutral icon ink)
 * and subtle opacity layers for depth.
 */
export const SVG_ICONS = Object.freeze({
  // ---- Implants (10) ----
  'implant.breacher': `
    <path d="M9 11a7 7 0 0 1 14 0v5l-3 5h-8l-3-5z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M16 6v8m-3-4h6M13 21v4m6-4v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M12 15l4-3 4 3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,

  'implant.optic': `
    <path d="M4 16s5-7 12-7 12 7 12 7-5 7-12 7-12-7-12-7z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="16" cy="16" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="16" cy="16" r="1.4" fill="currentColor"/>
    <path d="M16 7v3m0 12v3M7 16h3m12 0h3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>`,

  'implant.adrenal': `
    <path d="M16 5l4 5-2 2 5 6-5 9-2-4-2 4-5-9 5-6-2-2z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M16 11v10m-3-5h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,

  'implant.hunter': `
    <path d="M6 16c3-5 6-7 10-7s7 2 10 7c-3 5-6 7-10 7s-7-2-10-7z" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.7"/>
    <path d="M16 10l2.2 6-2.2 6-2.2-6z" fill="currentColor"/>
    <path d="M5 10l3 2m19-2l-3 2M5 22l3-2m19 2l-3-2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,

  'implant.anchor': `
    <circle cx="16" cy="9" r="3" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8"/>
    <path d="M16 12v14M10 15h12M8 20a8 8 0 0 0 16 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    <path d="M6 21l2-2 2 2m12 0l2-2 2 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,

  'implant.reflex': `
    <path d="M18 4L8 17h7l-2 11 11-14h-7z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M6 10h4m12 12h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>`,

  'implant.scavenger': `
    <rect x="9" y="9" width="14" height="14" rx="2.5" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="16" cy="16" r="3" fill="currentColor"/>
    <path d="M12 5v4m4-4v4m4-4v4M12 23v4m4-4v4m4-4v4M5 12h4m-4 4h4m-4 4h4M23 12h4m-4 4h4m-4 4h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,

  'implant.mender': `
    <circle cx="16" cy="16" r="10" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.7"/>
    <path d="M16 10v12M10 16h12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M7 9l3 3m15-3l-3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,

  'implant.overclock': `
    <circle cx="16" cy="16" r="9.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" stroke-dasharray="12 3"/>
    <path d="M16 9v7l5 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M23 6l3-1-1 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`,

  'implant.laststand': `
    <path d="M16 5l9 4v7c0 5.5-3.8 9.2-9 11-5.2-1.8-9-5.5-9-11V9z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M16 11v6m0 3.5v.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>`,

  // ---- Weapon mods (11) ----
  'mod.burst': `
    <path d="M5 10h14l4-3v18l-4-3H5z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M9 12h6m-6 4h8m-8 4h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <circle cx="26" cy="10" r="1.4" fill="currentColor"/><circle cx="26" cy="16" r="1.4" fill="currentColor"/><circle cx="26" cy="22" r="1.4" fill="currentColor"/>`,

  'mod.drum': `
    <circle cx="16" cy="17" r="9" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="16" cy="17" r="3" fill="none" stroke="currentColor" stroke-width="1.6"/>
    <path d="M13 8V5h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="16" cy="11.5" r="1.2" fill="currentColor"/><circle cx="11" cy="19.5" r="1.2" fill="currentColor"/><circle cx="21" cy="19.5" r="1.2" fill="currentColor"/>`,

  'mod.slug': `
    <path d="M6 12h12c5 0 8 4 8 4s-3 4-8 4H6z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M10 12v8M14 12v8" stroke="currentColor" stroke-width="1.5"/>`,

  'mod.choke': `
    <path d="M5 11h10l6-3v16l-6-3H5z" fill="currentColor" fill-opacity="0.15" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M23 11l4-2m-4 7h5m-5 5l4 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,

  'mod.pierce': `
    <path d="M4 16h24M21 10l7 6-7 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M13 7v18" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 3" stroke-linecap="round"/>`,

  'mod.overcharge': `
    <rect x="6" y="10" width="18" height="12" rx="2" fill="currentColor" fill-opacity="0.15" stroke="currentColor" stroke-width="1.8"/>
    <path d="M24 14h2.5v4H24" fill="currentColor"/>
    <path d="M16 12l-3 4h3l-1 4 4-4h-3z" fill="currentColor"/>`,

  'mod.cluster': `
    <circle cx="16" cy="11" r="4" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7"/>
    <circle cx="10" cy="21" r="3.5" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7"/>
    <circle cx="22" cy="21" r="3.5" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7"/>
    <path d="M16 15v2m-3.5 1.5l1.5-1.5m5.5 1.5L18 17" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,

  'mod.tandem': `
    <path d="M5 13h7l3-3h6l6 6-6 6h-6l-3-3H5z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M14 10v12m5-10v8" stroke="currentColor" stroke-width="1.7"/>`,

  'mod.chain': `
    <circle cx="8" cy="16" r="3" fill="currentColor"/>
    <circle cx="18" cy="10" r="2.6" fill="currentColor"/>
    <circle cx="24" cy="21" r="2.6" fill="currentColor"/>
    <path d="M10.5 14.5l5-3.2M19.5 12.2l3.2 6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,

  'mod.sticky': `
    <circle cx="16" cy="16" r="7" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/>
    <path d="M16 5v4m0 14v4M5 16h4m14 0h4M8.5 8.5l2.5 2.5m10 10l2.5 2.5m0-15L21 11M11 21l-2.5 2.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,

  'mod.hollow': `
    <path d="M7 11h10l6 5-6 5H7z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="17" cy="16" r="2.2" fill="none" stroke="currentColor" stroke-width="1.6"/>`,

  // ---- Programs (7) ----
  'program.cloak': `
    <path d="M16 6c-6 0-10 5-10 11v8l3.5-2.5L13 25l3-2.5L19 25l3.5-2.5L26 25v-8c0-6-4-11-10-11z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.7" stroke-dasharray="4 2.5" stroke-linejoin="round"/>
    <circle cx="13" cy="15" r="1.3" fill="currentColor"/><circle cx="19" cy="15" r="1.3" fill="currentColor"/>`,

  'program.blink': `
    <circle cx="9" cy="21" r="3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2"/>
    <path d="M12 18l8-8m-6 0h6v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="23" cy="9" r="3.5" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.7"/>`,

  'program.wall': `
    <path d="M6 10h20v14H6z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M6 15h20M6 19.5h20M12 10v5m8-5v5m-4 0v4.5M12 19.5V24m8-4.5V24" stroke="currentColor" stroke-width="1.5"/>`,

  'program.scan': `
    <circle cx="16" cy="16" r="10" fill="none" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.5"/>
    <circle cx="16" cy="16" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="16" cy="16" r="2" fill="currentColor"/>
    <path d="M16 16l7-7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,

  'program.jack': `
    <rect x="8" y="13" width="16" height="11" rx="2" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8"/>
    <path d="M12 13V9a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <path d="M16 17v3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,

  'program.overdrive': `
    <path d="M7 22a10 10 0 1 1 18 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <path d="M16 18l5-7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="16" cy="18" r="2.2" fill="currentColor"/>
    <path d="M9 22h14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,

  'program.beacon': `
    <path d="M16 13v13m-5 0h10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <circle cx="16" cy="11" r="2.5" fill="currentColor"/>
    <path d="M10.5 7.5a7.5 7.5 0 0 1 11 0M7.5 4.8a11.5 11.5 0 0 1 17 0" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,

  // ---- Utilities (5) ----
  'utility.stim': `
    <path d="M18 6l8 8-12 12-8-8z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M21 5l6 6M9 23l-3 3M14 14l4 4m0-4l-4 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,

  'utility.mine': `
    <path d="M8 22h16l-2-5H10z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M13 17a3 3 0 0 1 6 0" fill="currentColor"/>
    <path d="M16 8v4m-6-2l2 3m10-3l-2 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>`,

  'utility.decoy': `
    <circle cx="16" cy="9" r="3.5" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7"/>
    <path d="M9 26v-5a7 7 0 0 1 14 0v5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.7" stroke-dasharray="3.5 2.5" stroke-linecap="round"/>`,

  'utility.flare': `
    <path d="M14 14h4v12h-4z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M16 5l2 4 4 1-3 3 .5 4-3.5-2-3.5 2 .5-4-3-3 4-1z" fill="currentColor"/>`,

  'utility.repair': `
    <path d="M21 7a5 5 0 0 0-6.7 6.7l-7.1 7.1a2 2 0 0 0 2.8 2.8l7.1-7.1A5 5 0 0 0 23.8 10l-3 3-2.8-2.8z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>`,

  // ---- Commander modules (12) ----
  'module.longwatch': `
    <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <path d="M16 4v5m0 14v5M4 16h5m14 0h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="16" cy="16" r="2.2" fill="currentColor"/>`,

  'module.prefab': `
    <path d="M16 5l9 5v12l-9 5-9-5V10z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M7 10l9 5 9-5M16 15v12" stroke="currentColor" stroke-width="1.6"/>`,

  'module.forward': `
    <path d="M6 20l10-10 10 10M6 13l10-7 10 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M16 10v16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,

  'module.curtain': `
    <path d="M6 8h20v16H6z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/>
    <path d="M11 8v16M16 8v16M21 8v16" stroke="currentColor" stroke-width="1.6"/>`,

  'module.deepbore': `
    <path d="M10 6h12l-4 18-2 3-2-3z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M11 11h10m-9 5h8" stroke="currentColor" stroke-width="1.6"/>`,

  'module.salvage': `
    <path d="M10 10a8 8 0 0 1 13 2m-1 9a8 8 0 0 1-13-2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <path d="M23 7v5h-5M9 25v-5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,

  'module.freight': `
    <rect x="6" y="10" width="20" height="14" rx="2" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.8"/>
    <path d="M11 10V7h10v3M6 16h20" stroke="currentColor" stroke-width="1.7"/>`,

  'module.splitlance': `
    <path d="M16 26V14M16 14l-7-7m7 7l7-7M16 14V5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <circle cx="9" cy="7" r="1.5" fill="currentColor"/><circle cx="16" cy="5" r="1.5" fill="currentColor"/><circle cx="23" cy="7" r="1.5" fill="currentColor"/>`,

  'module.surge': `
    <path d="M5 18c3-4 6-4 9 0s6 4 9 0 4-4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    <path d="M5 12c3-4 6-4 9 0s6 4 9 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.6" stroke-linecap="round"/>
    <path d="M16 20v6m-3-3h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,

  'module.xenoscope': `
    <circle cx="14" cy="14" r="7" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/>
    <path d="M19.5 19.5L26 26" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M14 10l1.5 4-1.5 4-1.5-4z" fill="currentColor"/>`,

  'module.windowintel': `
    <rect x="6" y="7" width="20" height="18" rx="2" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/>
    <path d="M6 13h20M12 7v4m8-4v4m-4 6v4m0-7v.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>`,

  'module.deepscan': `
    <path d="M16 6v20M6 16h20" stroke="currentColor" stroke-width="1.4" stroke-opacity="0.5"/>
    <circle cx="16" cy="16" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="20" cy="19" r="2" fill="currentColor"/>`,
});
