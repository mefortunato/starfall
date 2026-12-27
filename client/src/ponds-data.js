// Pond tunables (V.2c): where basins become water and how the water looks. Data only. Ponds are visual:
// no rule in shared/ reads them and the ground under the water stays walkable. Per-preset detail
// (pondStep, pondRipple, pondMarch) lives in quality.js PRESETS.

export const PONDS = Object.freeze({
  seedSalt: 0x90d5,
  scanStep: 8,            // m: grid used to find basin floors
  scanRadius: 470,        // m: only inside the arena
  minorRadius: 3,         // grid cells a floor must be the lowest within
  maxPonds: 9,
  maxFloor: 14,           // m: basins on high hills are skipped (ponds belong in the lowlands)
  minSeparation: 70,      // m between pond centres
  rimMargin: 70,          // m kept clear at the arena rim
  clearingMargin: 14,     // m beyond a flat's radius + blend that a pond may not reach
  depth: [0.9, 1.8],      // m of water above the basin floor (hash picks within; the flood may lower it to stay closed)
  maxRadius: 42,          // m: a basin that leaks beyond this is lowered until it holds
  minArea: 260,           // m^2: smaller puddles are dropped
  levelStep: 0.15,        // m the water level is lowered per attempt
  // Lane maps have few basins on the walkable ground and room for tarns on the wooded highland: looser rules, lane water first.
  lanes: Object.freeze({ maxFloor: 27, minArea: 110, minorRadius: 2, minSeparation: 45, scanStep: 6, depth: [1.1, 2.0], clearingMargin: 2 }),
  look: Object.freeze({
    absorb: [1.0, 0.74, 0.86],            // 1/m: how fast red, green and blue are lost along the light's way through the water
    scatter: '#1c2a2a', murk: 0.62,        // colour of the water itself and how much of it (1/m)
    refract: 0.055,                       // how far waves shift what lies under the water
    f0: 0.03, grazing: 4.0, gloss: 1.25,  // reflection looking straight down, how soon it grows towards the horizon, brightness of what is mirrored
    shore: 0.07,                          // m of depth over which the water's edge appears
    wave: Object.freeze({ scale: [0.16, 0.43], speed: [0.034, 0.055], slope: 0.115, calm: 0.35, calmScale: 0.035, far: [14, 130] }),   // 1/m, tiles/s; far: m over which waves flatten to their average
    glint: Object.freeze({ near: 420, far: 90, strength: 9 }),   // sun glitter: sharp up close, broad far away
    trees: Object.freeze({ height: [0.1, 0.34], color: '#20291d' }), // dark treeline mirrored where the screen has no answer
    march: Object.freeze({ length: 90, thick: 3.5, blur: 1.6 }),  // screen-space reflection: m searched, m an object is taken to be deep
  }),
  margin: 3,              // m beyond the waterline where trees are kept out
});
