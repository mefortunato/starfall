// How cosmetics look (what they are and what earns them: shared/game/cosmetics-data.js). All of it is paint on the armour's own
// surface, so no silhouette, team colour, gear tier glow or profession item changes, on any race or armour family.

/** The emblem badge: a dark disc with a light rim and glyph, so it reads on pale Aurex plate and dark Graven iron alike. */
export const EMBLEM_LOOK = {
  disc: '#141a20', ink: '#e8e2d2',
  chest: { size: 0.08, side: 0.095, up: 0.15 },      // metres: width; off the midline to the wearer's left; above the upper spine joint
  shoulder: { size: 0.1 },
};

/** Glyphs on a 64 x 64 board: SVG path data, filled. Our own drawings. */
export const GLYPHS = {
  'emblem.assault': 'M32 8 L52 28 L44 28 L32 18 L20 28 L12 28 Z M32 24 L52 44 L44 44 L32 34 L20 44 L12 44 Z M32 40 L48 56 L40 56 L32 50 L24 56 L16 56 Z',
  'emblem.breach': 'M10 14 H28 L24 26 L32 34 L26 50 H10 Z M36 14 H54 V50 H34 L40 34 L32 26 Z',
  'emblem.precision': 'M29 6 H35 V22 H29 Z M29 42 H35 V58 H29 Z M6 29 H22 V35 H6 Z M42 29 H58 V35 H42 Z M32 24 L40 32 L32 40 L24 32 Z',
  'emblem.bulwark': 'M32 8 L52 16 V34 C52 46 42 54 32 58 C22 54 12 46 12 34 V16 Z',
  'emblem.support': 'M6 29 H18 L24 14 L34 44 L40 29 H58 V36 H45 L34 56 L24 30 L22 36 H6 Z',
  'emblem.hunter': 'M14 10 C30 14 44 26 46 56 C36 40 24 34 16 32 C24 26 22 18 14 10 Z M40 10 C50 14 54 22 54 32 C50 24 44 20 36 18 Z',
  'emblem.field': 'M14 8 H20 V58 H14 Z M22 10 H54 L44 22 L54 34 H22 Z',
  'emblem.mobility': 'M6 18 C24 16 44 18 58 10 C52 24 40 28 30 29 L50 30 C42 40 32 41 24 41 L38 44 C28 54 14 54 8 50 C20 40 18 28 6 18 Z',
  'emblem.command': 'M32 6 L38 23 L56 24 L42 35 L47 53 L32 43 L17 53 L22 35 L8 24 L26 23 Z',
};

/** Markings are two-tone (a light paint with a dark edge) so they show on any plate. */
export const MARK_LOOK = {
  aurex: { paint: '#1f4263', edge: '#e9e4d6' },
  unbound: { paint: '#d8c8a2', edge: '#2a1a10' },
  strength: 0.92,   // how fully the paint covers the plate
};

/** The metal of joints, bolts and worn edges. `tint` = how far the dark hardware takes the colour: kept low, so a copper finish never reads as the other side's rust. */
export const FINISH_TINT = 0.45;
export const FINISH_LOOK = {
  'finish.copper': { metal: '#c46f3d', dark: '#7a4022', rough: 0.34 },
  'finish.blacksteel': { metal: '#4d6a92', dark: '#1f2f4c', rough: 0.24 },
  'finish.palesteel': { metal: '#e4e9ee', dark: '#8d969f', rough: 0.22 },
};

/** Limb lines markings are laid out along: [from joint, to joint] of the left side (the right mirrors it). */
export const LIMBS = {
  shoulders: ['upperarm_l', 'lowerarm_l'],
  hands: ['lowerarm_l', 'hand_l'],
  legs: ['calf_l', 'foot_l'],
};
