// Tunables of the minimap (U.1): zoom steps, marker sizes, colours, pulse timing. Sizes are in CSS pixels at the
// displayed map size (the maths in minimap.js turns them into canvas units), so a marker stays readable when the map
// is shrunk for a phone.

/** Zoom steps: how many times closer than the whole map. Index 0 shows the whole battlefield. */
export const ZOOMS = [1, 1.8, 3];

/** How the map is turned: `fixed` keeps your base at the bottom, `rotate` keeps the way you face at the top. */
export const ORIENTS = ['fixed', 'rotate'];
export const ORIENT_LABEL = { fixed: 'Map fixed, your base at the bottom (click for: map turns with you)', rotate: 'Map turns with you, you face up (click for: fixed map)' };
export const ORIENT_BUTTON = { fixed: 'Fix', rotate: 'Turn' };

export const DEFAULTS = { orient: 'fixed', zoom: 0 };
export const PREF_KEY = 'starfall.minimap';

export const SIZES = {
  own: 8,            // half length of your arrow (css px)
  ownOutline: 2.2,   // dark outline width, then a white ring around the arrow
  cone: 34,          // reach of the view cone
  ally: 3, enemy: 3.6, dotOutline: 1.2,
  strongholdHalf: 5,
  minMapPx: 150,     // below this displayed size markers are enlarged
  maxBoost: 1.5,
};

export const COLORS = {
  own: '#38f2ff', ownEdge: '#04121a', ownRing: '#ffffff',
  cone: 'rgba(56, 242, 255, 0.28)', coneEdge: 'rgba(56, 242, 255, 0.85)',
  allyEdge: '#1a1204', enemy: '#ff3040', enemyEdge: '#240208',
  homeArrow: '#ffffff',
};

/** Targeted enemies (the fighting target: a pulsing red double ring with cross ticks; the aim: a white ring), css px. */
export const TARGET = {
  fight: '#ff3040', aim: '#ffffff', edge: '#240208',
  ringInner: 7, ringOuter: 11, tick: 4, pulseSeconds: 1.1, pulseGrow: 4, width: 2, rim: 6,
};

/** Spawn pulse: two rings that grow from the marker. */
export const PULSE = { seconds: 1.8, rings: 2, gap: 0.25, maxRadius: 30 };

/** View cone half-angle when the camera field of view is unknown, and the limits we draw. */
export const CONE = { fallbackHalf: 0.75, minHalf: 0.25, maxHalf: 1.25 };

/** The Deep Scan commander module's marks (systems/modules.js): a ring on every alien nest, a square on every loot crate. */
export const DEEP_SCAN_MARKS = {
  line: 1.2, nestRadius: 7, nest: '#d58cff', deadNest: '#77707f',
  crateHalf: 2, supplyHalf: 2.8, crate: '#e8e2c8', supply: '#ffd24a', crateEdge: '#1b1a14',
};
