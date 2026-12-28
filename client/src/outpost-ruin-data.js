// How the abandoned outposts are ruined and overgrown (art-direction "Abandoned outposts: target"). Presentation only: solids and layout
// come from shared/game/outposts-data.js. Colours are neutral on purpose: no gold, cyan, ember or amber, so neither side owns one.

export const RUIN = Object.freeze({
  palette: Object.freeze({
    stone: ['#b3aa98', '#a59c8b', '#bcb4a3', '#aba290', '#c0b9aa'],   // pale, sun-bleached limestone
    stoneDark: '#6d6557',
    slate: ['#64645e', '#6e6d64', '#5a5a54'],
    rust: ['#7a5342', '#6f5145', '#866050'],
    iron: '#46433f',
    bronze: '#5f7f70',                                                  // verdigris: bells and instruments
    wood: ['#8a7f6e', '#7b7162', '#968b7a', '#6a6154'],                // silvered by the weather
    moss: '#66793f',
    dirt: '#7a6a50',
  }),
  props: Object.freeze({ wash: 0.85, tint: [1.25, 1.1, 0.88] }),       // the props kit's bright blue plastic, faded to drab
  // Ivy: patches climbing the walls, one instanced mesh for the map.
  ivy: Object.freeze({ leaves: 26, leaf: 0.24, width: 2.3, height: 2.7, perMetre: 0.34, sway: 0.006, root: '#2c4a22', tip: '#6f9a44' }),
  // Roofs: holes in the tiles (share of whole roofs, count, radius in m) and how much of a broken roof is left (its boards reach `boards` m past the last tiles).
  roof: Object.freeze({ holeChance: 0.75, holes: [1, 2], radius: [0.55, 1.15], brokenLeft: [0.45, 0.65], ragged: 0.5, boards: 0.9, rafterGap: 1.0, rafter: 0.13 }),
  plaza: Object.freeze({ rings: [1.1, 2.15, 3.2, 4.25], missing: 0.28, clear: 0.35 }),
  // What still stands on each pair's watch platform, so an outpost can be told from far away. In turn by pair.
  landmarks: Object.freeze(['bell', 'windpump', 'dome']),
  motion: Object.freeze({ rotor: 0.35, sway: 0.05, swayRate: 0.9 }),   // rad/s; rad; rad/s
  aging: Object.freeze({ foot: 0.42, footHeight: 1.1, moss: 0.55, mossColor: '#7d8f4a', spread: 0.16 }),   // village kit: damp foot, moss on what faces up
});
