// Tunables and texts of the deploy map (client/src/deploy-ui.js, deploy-map.js): the map on the "ready to deploy" screen
// that shows where the chosen spawn point is, and the same marker on the minimap. Sizes are CSS pixels at the displayed
// map size (minimap.js markScale turns them into canvas units).

export const DEPLOY_MAP = {
  canvas: 220,          // canvas pixels (square, drawn as a round map like the minimap)
  zoom: 1.8,            // how many times closer than the whole battlefield the deploy map looks at the chosen point
  ease: 7,              // 1/s: how fast the view pans and zooms to a new point (higher = snappier)
  pickRadius: 45,       // m: a click on the deploy map picks the nearest spawn point within this distance
  minDisplay: 120,      // css px: below this the map is shown larger than its canvas ratio suggests (marker boost, see markScale)
};

export const DEPLOY_COLORS = {
  marker: '#ffd24a', halo: '#1a1204', label: '#ffe9a6', labelBg: 'rgba(13, 8, 32, 0.9)', labelEdge: '#ffd24a',
  spawn: '#ffffff', spawnEdge: '#1a1204', other: 'rgba(255, 255, 255, 0.85)',
};

export const DEPLOY_SIZES = {
  dot: 3,               // centre dot radius
  ring: 9,              // fixed ring radius
  pulseGrow: 10,        // extra radius the pulse ring grows by
  pulseSeconds: 1.4,
  width: 2,             // ring line width
  spawnHalf: 4,         // half side of the square drawn around every other spawn point
  font: 11, maxLabel: 0.8, labelPadX: 5, labelPadY: 3, labelGap: 6,
  rim: 6,               // half size of the arrow that points at an off-map marker
};

export const DEPLOY_TEXT = {
  heading: 'Deploy at',
  hint: 'Hover or tap an option, or a spawn point on the map: the map shows where you will appear.',
  mapTitle: 'Where you will deploy',
  label: (name) => name,   // short: the map is small (a phone shows it about 110 px wide); the caption says "Deploying at"
  caption: (name, meters) => `Deploying at ${name} · ${meters} m from the enemy stronghold`,
  option: (meters) => `${meters} m from the enemy`,
  numbered: (name, n) => `${name} ${n}`,
};
