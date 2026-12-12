// Numbers and looks of the client half of vision and the fog of war (B.2, DESIGN §17.13). Rules and radii come from the match
// (welcome.sys.vision, shared/game/vision-data.js); this file only holds what the client alone decides: how fast it hides a
// vanished enemy, the fog's look and refresh, the minimap's beacon marks, the beacon model and the placement ghost.

export const VISION_UI = {
  // An enemy soldier that has not been in a snapshot for this long is out of the team's vision (snapshots come 20 times a second).
  hideAfter: 0.45,          // s
  // The faded "last seen" ghost of an enemy soldier on the minimap.
  ghostSeconds: 5,          // s on the map after the last sighting
  ghostFade: 3,             // s of those during which it fades out
  ghostAlpha: 0.55,         // opacity when fresh

  // The fog: one small image over the whole battlefield, dark where the team sees nothing, soft at the edges. Redrawn a few
  // times a second (never per frame) and shared by the minimap and the commander's terrain.
  fog: {
    res: 160,               // pixels across the map square
    refresh: 0.25,          // s between two redraws
    color: [6, 8, 26],      // the fog's colour (rgb)
    alpha: 0.72,            // opacity of the fog on the minimap over ground the team has explored (out of vision now)
    unexploredAlpha: 0.86,  // U.4: opacity over ground nobody of the team has seen yet (the faint "unexplored" shade)
    feather: 0.12,          // soft edge as a fraction of each radius
    terrainDarken: 0.42,    // brightness kept by the commander's terrain under full fog (0..1)
    terrainTint: [0.7, 0.78, 1.0], // multiplier of the fogged terrain colour (a cool, desaturated look)
    terrainDesat: 0.55,     // how much colour the fogged terrain loses (0..1)
  },

  // U.4: remembered marks (a discovered location out of vision now): dimmed, without live state.
  remembered: {
    alpha: 0.5,             // opacity of a remembered mark on the minimap
    camp: '#a89c84', nest: '#8c7a96', field: '#8a8fa6', seam: '#6f8a90', well: '#6aa392', outpost: '#9a9486',
    outpostHalf: 3,         // css px half-size of an outpost mark
  },

  // Own Scout Beacons on the minimap: a diamond with a ring of the vision it gives.
  map: {
    beaconHalf: 3.4,        // css px half-size of the marker
    beaconFill: '#7dffd0', beaconEdge: '#03140e',
    ring: 'rgba(125, 255, 208, 0.55)', ringFill: 'rgba(125, 255, 208, 0.07)', ringWidth: 1.2,
    foundFill: '#ff9a3a',   // an enemy beacon the team has found (a target)
    ghostFill: '#ff3040', ghostEdge: '#240208', ghostHalf: 3.2,
  },

  // The beacon in the world: a dark, ground-coloured stake with a short antenna and a tiny lens; the own team also sees a ring on
  // the ground and a soft glint, and an hp bar. Sizes in metres.
  beacon: {
    stake: { r0: 0.05, r1: 0.11, h: 0.7 }, antenna: { r: 0.018, h: 0.32 }, lens: 0.055, foot: 0.17,
    color: '#34402a', colorDark: '#242b1d', lensOwn: '#7dffd0', lensEnemy: '#ff6a4a',
    ring: { r: 0.62, width: 0.05, opacity: 0.55, pulse: 0.5 },
    glint: { size: 0.9, opacity: 0.5 },
    bar: { w: 0.8, h: 0.09, y: 1.25, back: '#101820', fill: '#7dffd0', low: '#ff6a4a', lowAt: 0.35 },
    barShowDistance: 40,    // m: the hp bar is drawn within this of the camera (commander view: always)
    breakFx: { ring: 3.2, life: 0.7, color: '#7dffd0', enemyColor: '#ff9a3a' },
    expireFx: { ring: 2, life: 1.1 },
  },

  // The placement ghost while planting.
  place: {
    ok: '#5dff8a', bad: '#ff4a3a', opacity: 0.55, ringR: 0.7,
    hint: 'Click or press the key again to plant; Esc cancels',
    cancelled: 'Planting cancelled',
  },

  text: {
    outOfSight: 'out of sight',
    entry: 'Scout Beacon',
    entryBlurb: (carry, channel, reveal) => `Plant a hidden beacon (${channel} s) that shows your team everything within ${reveal} m. Carries ${carry}.`,
    inPack: 'In your pack. ',
    lost: { destroyed: 'Scout Beacon destroyed', expired: 'Scout Beacon burned out', left: 'A Scout Beacon went with its owner', lost: 'An enemy Scout Beacon is lost to view', replaced: '' },
  },
};
