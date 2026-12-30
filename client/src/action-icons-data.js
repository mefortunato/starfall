// Action bar icons: one line-art glyph per action icon key (the `icon` field of the records in actions-data.js,
// professions-data.js, personal-perks-data.js and the other action data modules), per weapon (the weapon-select slots)
// and for the client-only Combat action. Presentation only: no rule reads any of this. Original art drawn on a
// 24 x 24 grid; strokes use currentColor so the slot's kind colour tints the icon. Pure data and small functions (no
// DOM), so tests import it in Node.
//
// Each entry is the inner markup of the <svg>: fixed, trusted strings. `F` marks a filled shape.

import { SVG_ICONS as ITEM_ICONS } from './item-icons-data.js';

const F = 'fill="currentColor" stroke="none"';

export const ACTION_ICONS = Object.freeze({
  // ---------------------------------------------------------------- basics and fallbacks
  generic: '<path d="M12 3l2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6z"/>',                       // a four-point star
  attack: '<path d="M4 4l11 11M13 17l4-4M16 16l3.5 3.5M20 4L9 15M11 17l-4-4M8 16l-3.5 3.5"/>',          // crossed blades
  reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 3.5v5h-5"/>',                       // a turning arrow
  lure: `<circle cx="12" cy="3.5" r="1.5"/><path d="M12 5v10a4 4 0 0 1-8 0v-1.5l2.5 2"/><path d="M16 10a3 3 0 0 1 3 3M16 6.5a6.5 6.5 0 0 1 6.5 6.5"/>`, // a hook and a call

  // ---------------------------------------------------------------- weapon actions
  burst: `<path ${F} d="M3 4.5h8l3 1.5-3 1.5H3z"/><path ${F} d="M6 10.5h8l3 1.5-3 1.5H6z"/><path ${F} d="M9 16.5h8l3 1.5-3 1.5H9z"/>`, // three rounds
  suppress: '<path d="M5 3l7 5.5L19 3M5 9l7 5.5L19 9"/><path d="M3 20h18"/>',                           // pressing down
  pointblank: `<path ${F} d="M2 9.5h8v5H2z"/><path d="M13 12h8M14 7.5l5-3M14 16.5l5 3M12.5 9l1.5-4M12.5 15l1.5 4"/>`, // muzzle blast
  concuss: `<circle ${F} cx="5" cy="12" r="2.2"/><path d="M9.5 7.5a6.5 6.5 0 0 1 0 9M13.5 5a10 10 0 0 1 0 14M17.5 2.5a13.5 13.5 0 0 1 0 19"/>`, // a wave out
  aimed: `<circle cx="12" cy="12" r="7.5"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/><circle ${F} cx="12" cy="12" r="1.5"/>`, // a crosshair
  overload: '<path d="M13.5 2L5 13.5h6.5L10 22l9-12h-6.5z"/>',                                         // a bolt
  demolition: '<path d="M7.5 16.5L5 14l9-9c2-2 4.5-2.5 6.5-2.5 0 2-.5 4.5-2.5 6.5z"/><path d="M8 11l-4 .5-1.5 2 3 .5M13 16l-.5 4-2 1.5-.5-3"/><path d="M3 21l3.5-3.5"/>', // a rocket
  shrapnel: `<circle ${F} cx="12" cy="12" r="2.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>`, // fragments
  quickdraw: '<path d="M8 7h14v4h-8l-1.5 2.5h-2.5L8.5 19H5l2-8h1z"/><path d="M1.5 8h4M2.5 11h2.5M1.5 14h3"/>', // a pistol drawn fast
  surge: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',                                                   // a medical cross
  grenade: '<circle cx="11" cy="14.5" r="6.5"/><path d="M8.5 8.5V5.5h5v3M13.5 5.5l4.5-2"/><circle cx="19.5" cy="6.5" r="1.8"/>', // a frag grenade

  lunge: '<path d="M22 2L12.5 11.5M22 2l-4.5 1M22 2l-1 4.5M10 9l5 5M11.5 13.5l-3 3"/><path d="M2 14h4M3 18h4.5M5 22h4"/>', // a blade driven forward
  stagger: '<path d="M14 3l-4 4M10 3l4 4"/><circle cx="12" cy="13" r="3.5"/><path d="M5 13a7 7 0 0 1 2-5M19 13a7 7 0 0 0-2-5M7.5 21l2-4.5M16.5 21l-2-4.5"/>', // a reeling, dazed foe
  breach: '<path d="M3 12h10M10 8l4 4-4 4"/><path d="M16 4h5v16h-5M16 9h5M16 15h5"/><path d="M14 7l1.5-1.5M14 17l1.5 1.5"/>', // a ram driven into a wall

  // ---------------------------------------------------------------- programs
  cloak: '<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/><path d="M4 20L20 4"/>', // an eye, struck out
  blink: '<path d="M2 12h2M6 12h2M10 12h6"/><path d="M14 6.5l5.5 5.5-5.5 5.5"/><path d="M21.5 5v14"/>', // a jump forward
  wall: '<path d="M3 6h18v13H3zM3 10.3h18M3 14.7h18M9 6v4.3M15 6v4.3M6 10.3v4.4M12 10.3v4.4M18 10.3v4.4M9 14.7V19M15 14.7V19"/>', // bricks
  scan: `<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l6.4-6.4"/><circle ${F} cx="15.5" cy="15" r="1.3"/><circle ${F} cx="7.5" cy="9" r="1.1"/>`, // radar
  jack: '<path d="M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/><path d="M12.8 9l-2 3h2.5l-2 3"/>', // a chip with a spark
  overdrive: '<path d="M3 5.5l6.5 6.5L3 18.5M11.5 5.5L18 12l-6.5 6.5"/><path d="M21 5v14"/>',          // fast forward
  beacon: `<circle ${F} cx="12" cy="9" r="1.8"/><path d="M8.5 5.5a5 5 0 0 0 0 7M15.5 5.5a5 5 0 0 1 0 7M5.5 2.5a9 9 0 0 0 0 13M18.5 2.5a9 9 0 0 1 0 13"/><path d="M12 11v10M8.5 21h7"/>`, // a mast broadcasting

  // ---------------------------------------------------------------- utilities
  stim: '<path d="M18.5 2l3.5 3.5M20.2 3.8L17 7M14.5 4.5l5 5M17 7l-9 9H5v-3l9-9M5 16l-3 3M9 10.5l1.5 1.5M11.5 8l1.5 1.5"/>', // a syringe
  mine: '<path d="M4 17a8 7 0 0 1 16 0z"/><path d="M12 10V5M6.8 12.2L4.5 9.5M17.2 12.2l2.3-2.7"/><circle cx="12" cy="4" r="1"/><path d="M2 20.5h20"/>', // a pressure mine
  decoy: '<circle cx="8.5" cy="7" r="3"/><path d="M2.5 20a6 6 0 0 1 12 0"/><circle cx="16" cy="7" r="3" stroke-dasharray="2 2"/><path d="M10 20a6 6 0 0 1 12 0" stroke-dasharray="2 2"/>', // a figure and its double
  flare: '<ellipse cx="12" cy="19" rx="8" ry="2.8"/><path d="M12 2.5v12M7.5 10l4.5 4.5 4.5-4.5"/>',  // a marker dropping on the spot
  repair: '<path d="M20.2 6.5A4.5 4.5 0 1 1 17.5 3.8"/><path d="M12.8 11.2L4 20" stroke-width="3"/>', // a wrench

  // ---------------------------------------------------------------- gear
  adrenal: '<path d="M12 20.5S3.5 15.5 3.5 9.5A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 8.5 2.2c0 6-8.5 11-8.5 11z"/><path d="M13 9l-2.5 3.5h3L11 16"/>', // a racing heart
  patch: '<rect x="1.5" y="8.5" width="21" height="7" rx="3.5" transform="rotate(-45 12 12)"/><rect x="9.5" y="9.5" width="5" height="5" transform="rotate(-45 12 12)"/>', // a bandage
  shockwave: `<circle ${F} cx="12" cy="15" r="1.8"/><ellipse cx="12" cy="15" rx="5.5" ry="2.6"/><ellipse cx="12" cy="15" rx="10" ry="5"/><path d="M12 3v5M9.5 5.5L12 8l2.5-2.5"/>`, // a slam spreading out

  // ---------------------------------------------------------------- perks and professions
  charge: '<path d="M3 11h12v10H3zM7 11v10M11 11v10"/><path d="M15 14h2.5a3 3 0 0 0 3-3V6"/><path d="M20.5 2v1.5M18.2 3.3l1 1M22.8 3.3l-1 1"/>', // a bundled charge, fuse lit
  overpressure: '<path d="M3 17a9 9 0 0 1 18 0"/><path d="M12 17l5-6.5"/><path d="M5.5 11l1.3 1M12 8v1.7M18.5 11l-1.3 1M2 20.5h20"/>', // a gauge in the red
  called: `<circle cx="10" cy="14" r="7.5"/><circle cx="10" cy="14" r="3.5"/><circle ${F} cx="10" cy="14" r="1.2"/><path d="M10 14l11-11M16 3h5v5"/>`, // a shot called on the bullseye
  mark: '<path d="M12 2l4.5 5.5L12 13 7.5 7.5z"/><ellipse cx="12" cy="18.5" rx="8" ry="3"/>',           // a marker over a target
  triage: '<circle cx="12" cy="12" r="9.5" stroke-dasharray="3 2.5"/><path d="M10 6.5h4v3.5h3.5v4H14v3.5h-4V14H6.5v-4H10z"/>', // a healing field
  revive: '<ellipse cx="12" cy="3.5" rx="5" ry="1.6"/><path d="M12 21V8.5M7 13.5l5-5 5 5"/><path d="M6 21h12"/>', // rising up
  bulwark: '<path d="M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z"/><path d="M12 6v12M7.5 10.5h9"/>',  // a shield
  taunt: '<path d="M3 10v4h3l8 5V5l-8 5z"/><path d="M17 9a4 4 0 0 1 0 6M19.5 6.5a7.5 7.5 0 0 1 0 11"/>', // a loud call
  drone: '<path d="M10 10h4v4h-4zM10 10L7 7M14 10l3-3M10 14l-3 3M14 14l3 3"/><circle cx="5" cy="5" r="2.6"/><circle cx="19" cy="5" r="2.6"/><circle cx="5" cy="19" r="2.6"/><circle cx="19" cy="19" r="2.6"/>', // a rotor drone
  beast: `<ellipse ${F} cx="12" cy="16" rx="5" ry="4.2"/><ellipse ${F} cx="5" cy="10.5" rx="2" ry="2.6"/><ellipse ${F} cx="9.3" cy="6" rx="2" ry="2.7"/><ellipse ${F} cx="14.7" cy="6" rx="2" ry="2.7"/><ellipse ${F} cx="19" cy="10.5" rx="2" ry="2.6"/>`, // a paw print

  // ---------------------------------------------------------------- items and the economy
  recall: '<path d="M3.5 11L12 3.5l8.5 7.5"/><path d="M5.5 9.5V21h13V9.5"/><path d="M12 18v-6.5M9 14.5l3-3 3 3"/>', // home, with a way back
  scout: `<path d="M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><circle ${F} cx="12" cy="12" r="1.2"/>`, // an open eye
  gather: '<path d="M9 4.5Q19.5 2 19.5 15"/><path d="M14.5 9.5L4 20" stroke-width="2.4"/><path d="M6 3l2 2.5-2 3-2-3z"/>', // a pick and a crystal
  lodestone: `<path d="M8 21l-4-6 3-7 6-2 6 4 1 7-5 4z"/><path d="M12 6l1 6 6-2M13 12l-5 9M13 12l7 5"/><path d="M4 2l3 3M12 1v2.5M20 2l-3 3"/>`, // a cracked stone that draws lines down to itself
  lodethrow: '<path d="M4 20l-2-4 2-4 4-1 3 3-1 5z"/><path d="M10 9Q14 3 20 8"/><path d="M21 3v5.5h-5.5"/>', // the stone and the arc it flies
  wiretap: '<path d="M7 21V8M3 21h8M4 8h6"/><circle cx="7" cy="5" r="2.2"/><path d="M12 13a4 4 0 0 1 4 4M12 9a8 8 0 0 1 8 8" /><path d="M7 14l5 3"/>', // a mast with a wire and what comes out of it
  wirecut: '<path d="M2 8h7M15 8h7"/><path d="M8 20l7-13M16 20L9 7"/><circle cx="6.8" cy="21" r="1.8"/><circle cx="17.2" cy="21" r="1.8"/>', // pliers across a wire
  gland: '<path d="M12 3c4 3 7 6.500 7 11a7 7 0 0 1-14 0c0-4.500 3-8 7-11z"/><path d="M9 13q3-3 6 0M8.500 17q3.500 2.500 7 0"/><circle cx="12" cy="15" r="1"/>', // a swollen drop with veins
  smear: '<path d="M4 20V9l6-4v15z"/><path d="M13 8q3-3 5 0t4 0M13 13q3-3 5 0t4 0M13 18q3-3 5 0t4 0"/>', // a wall and what steams off it
  scrub: '<path d="M4 20V9l6-4v15z"/><path d="M13 7l8 10M21 7l-8 10"/>', // the wall without it
  repair: '<path d="M14.5 9.500L4 20" stroke-width="2.6"/><path d="M20.500 6.500a5 5 0 0 1-6.500 5 5 5 0 0 1-3-6.500l3 3 2.500-.500.500-2.500-3-3a5 5 0 0 1 6.500 4.500z"/>', // a wrench
  depot: '<path d="M3 10l9-6 9 6"/><path d="M5 10v10h14V10"/><path d="M12 12l3 3-3 3-3-3z"/>', // a shed and a crystal
  build: '<rect x="11" y="2.5" width="10" height="5" rx="1" transform="rotate(45 16 5)"/><path d="M13.8 10.2L4 20" stroke-width="2.6"/>', // a hammer

  // ---------------------------------------------------------------- weapons (the weapon-select slots)
  'w.pistol': '<path d="M5 6.5h16v4.5h-9l-1.8 3H7.5L6 20H2.5l2.5-9.5H5z"/><path d="M12 11v2.5"/>',
  'w.carbine': '<path d="M1.5 9h17l1.5-1.5h2.5V11h-8l-1 1.5h-3.5l-1.5 4.5H5l1.5-4.5h-5z"/><path d="M11 12.5l-.5 3.5h2l.5-3.5"/>',
  'w.scatter': '<path d="M1.5 8h21v2.5h-21zM1.5 10.5h12"/><path d="M14 10.5h5v2.5h-5z"/><path d="M1.5 10.5L3.5 16h4l-1-5.5"/>',
  'w.rail': '<path d="M1.5 12.5h21"/><path d="M2 12.5V16h5l2-3.5M8 7.5h7v3H8zM10 10.5v2M13 10.5v2"/><path d="M17 11v3M20 11.5v2"/>',
  'w.launcher': '<path d="M3 8.5h15v6H3z"/><path d="M18 9.5l3.5-1.5v7L18 13.5M8 14.5v4.5h3v-4.5M5 8.5V6.5h4v2"/>',
  'w.mender': '<path d="M2.5 10h9v6h-9zM11.5 11.5h3l2-2"/><path d="M14.5 14h2.5M19 4v6M16 7h6"/><path d="M5 16v3.5h3V16"/>',
  'w.grenade': '<circle cx="11" cy="14.5" r="6.5"/><path d="M8.5 8.5V5.5h5v3M13.5 5.5l4.5-2"/><circle cx="19.5" cy="6.5" r="1.8"/>',
  'w.blade': '<path d="M21 3L9 15M21 3l-1 4.5M21 3l-4.5 1M6.5 12.5l5 5M8.5 16.5l-5 5"/>',
  'w.arcblade': '<path d="M21 3L9 15M6.5 12.5l5 5M8.5 16.5l-5 5"/><path d="M16 12.5l-2.5 3.5h3l-2.5 4M19.5 8.5L17 11"/>',
  'w.breaker': '<path d="M3 21L18.5 5.5" stroke-width="2.2"/><path d="M12 12L7 7Q7.5 3 11.5 2.5L16.5 7.5zM12 12l5 5Q21 16.5 21.5 12.5L16.5 7.5"/>',
  'w.ram': '<path d="M3 14L15 6l3 4.5L6 18.5z"/><path d="M15 6l2.5-1.5 3 4.5L18 10.5M7 12.5l2 3M10.5 10l2 3M5.5 21l2-3"/>',
});

/**
 * The icon key of an action id on the bar: client-only ids, weapon selects, then the item art (item-icons-data.js) for
 * an action that is an equipped program or utility (`program.cloak`, or `item:<uid>` with its base), so the bar and
 * the gear window show the same picture; else the record's `icon`. A key is either an ACTION_ICONS key or an item
 * base id; null when nothing fits (the bar then shows the initials).
 */
export function actionIconKey(id, { record, records = {}, itemBase } = {}) {
  if (typeof id === 'string' && id.startsWith('weapon.')) { const k = `w.${id.slice(7)}`; return ACTION_ICONS[k] ? k : 'generic'; }
  if (typeof id === 'string' && id.startsWith('item:')) {
    if (ITEM_ICONS[itemBase]) return itemBase;
    const k = records[itemBase]?.icon;
    return k && ACTION_ICONS[k] ? k : null;
  }
  if (ITEM_ICONS[id]) return id;
  const k = record?.icon ?? records[id]?.icon;
  return k && ACTION_ICONS[k] ? k : null;
}

/** The inline SVG markup of an icon key (fixed trusted strings), or '' for an unknown key. */
export function actionIconSvg(key) {
  const body = ACTION_ICONS[key];
  if (body) return `<svg class="ab-svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const item = ITEM_ICONS[key];
  if (item) return `<svg class="ab-svg" viewBox="0 0 32 32" aria-hidden="true" fill="none">${item}</svg>`;
  return '';
}
