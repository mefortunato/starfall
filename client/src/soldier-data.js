// The soldiers' bodies, paint and textures (soldier-kit.js). Models are built by tools/characters/soldiers (see its README).

export const SOLDIER = {
  dir: '/models/soldier/',
  height: 1.8,          // m, every body as modelled; the game scales it to the race
  lods: 3,
};

/** Bodies are `<race>-<m|f>`; the skins and hair each may wear (files skin-*.webp, hair-*.webp). `none` is a shaved head. */
export const SOLDIER_LOOKS = {
  terran: { male: { skins: { light: 'm-light', dark: 'm-dark' } }, female: { skins: { light: 'f-light', dark: 'f-dark' } }, eyes: 'brown' },
  graven: { male: { skins: { light: 'm-old', dark: 'm-old' } }, female: { skins: { light: 'f-dark', dark: 'f-dark' } }, eyes: 'brown' },
  lumen: { male: { skins: { light: 'm-light', dark: 'm-light' } }, female: { skins: { light: 'f-light', dark: 'f-light' } }, eyes: 'ice' },
  kestrel: { male: { skins: { light: 'm-tan', dark: 'm-dark' } }, female: { skins: { light: 'f-tan', dark: 'f-dark' } }, eyes: 'green' },
};

/** Vertex classes of the armour meshes, in file order. */
export const CLASSES = ['plate', 'second', 'dark', 'trim', 'cloth', 'glow', 'visor'];

// Paint per faction and class: colour, roughness, metalness. `metal` shows where paint has worn through, `accent` is the painted stripe.
export const PAINT = {
  aurex: {
    plate: ['#cfd3d8', 0.42, 0.08], second: ['#33414f', 0.5, 0.15], dark: ['#1d2127', 0.55, 0.35], trim: ['#b98d3c', 0.32, 0.9], cloth: ['#23282f', 0.88, 0],
    glow: ['#59dcff', 0.4, 0], visor: ['#0b1a22', 0.1, 0.55], metal: '#8f959c', accent: '#d39a32', grime: '#5b4f40', wear: 0.55, dirt: 0.45, suit: '#66737f', pad: '#333c46', glove: '#24292f', glowPower: 5,
  },
  unbound: {
    plate: ['#3d5c58', 0.62, 0.2], second: ['#74452a', 0.7, 0.3], dark: ['#1c1e1f', 0.68, 0.4], trim: ['#8d7a64', 0.45, 0.85], cloth: ['#3a3129', 0.95, 0],
    glow: ['#ff7a2c', 0.4, 0], visor: ['#1d0c05', 0.16, 0.5], metal: '#8a7d70', accent: '#b8532a', grime: '#4a3524', wear: 1.0, dirt: 0.8, suit: '#6b5f4a', pad: '#3a332a', glove: '#2a2723', glowPower: 5,
  },
};
/** How a family changes its faction's paint: multipliers on the plate, second and cloth colours, roughness and wear. A faction's own entry goes over the rest. */
export const FAMILY_PAINT = {
  packs: { cloth: [14, 15, 13], rough: 0.04, aurex: { cloth: [36, 24, 11], second: [13, 5.4, 0.7], plate: [0.42, 0.45, 0.5] } },   // (cloth is the horn and the claws here)
  base: {}, weave: { cloth: [2.7, 3.3, 1.8], wear: 1.1, aurex: { cloth: [6.7, 7, 6.7], second: [17, 6, 0.5] } }, aegis: { plate: [0.93, 0.95, 1.0], second: [0.8, 0.85, 1.0], rough: -0.06 }, scrapmail: { plate: [0.8, 0.72, 0.62], second: [1.15, 0.9, 0.7], rough: 0.14, wear: 1.5 },
  rig: { plate: [0.62, 0.6, 0.52], second: [1.1, 1.0, 0.8], rough: 0.12 }, graven: { plate: [0.42, 0.41, 0.42], second: [1.35, 0.8, 0.62], rough: 0.06, wear: 1.1, aurex: { plate: [0.17, 0.18, 0.2], second: [2.2, 2.3, 2.6] } },
  kestrel: { plate: [0.86, 0.78, 0.66], second: [1.3, 0.95, 0.7], rough: -0.02, aurex: { second: [0.7, 2.6, 2.7] } }, lumen: { plate: [1.06, 1.08, 1.12], second: [0.95, 1.1, 1.35], rough: -0.16, wear: 0.4, aurex: { second: [13, 5.4, 0.7] } }, sapper: { plate: [0.86, 0.66, 0.34], second: [0.9, 0.9, 0.9], rough: 0.1, wear: 1.2 },
};
/** The profession items worn on the back: pieces of `packs.sfm`, named after the profession. `back` is where the wearer's back ends in the model;
 *  in the game an item sits where the worn chest armour ends, measured between the heights `from` and `to` and `half` metres either side of the spine. */
export const PACK = { family: 'packs', bone: 'spine_03', back: -0.2, from: 1.29, to: 1.43, half: 0.07, sink: 0.004 };
/** Families whose helm leaves the face free by design. */
export const OPEN_HELMS = ['rig', 'lumen'];
/** What an empty slot shows: pieces of the `base` kit (soft boots, carrier harness). */
export const BASE_PIECES = ['chest', 'feet'];
