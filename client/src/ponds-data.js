// Pond tunables (V.2c): where basins become water and how the water looks. Data only. Ponds are visual:
// no rule in shared/ reads them and the ground under the water stays walkable. Per-preset detail
// (pondStep, pondRipple) lives in quality.js PRESETS.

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
  shoreFade: 0.55,        // m of water depth over which the shoreline fades in
  look: Object.freeze({
    shallow: '#6fb1a8', deep: '#2f6f93', fullDepth: 1.6,   // tinted by depth (m to reach the deep colour)
    reflectStrength: 0.85, fresnelPower: 3.2, baseOpacity: 0.78,
    sunSpec: 1.4, sunPower: 220,
    rippleScale: 0.9, rippleSpeed: 0.7,
  }),
  margin: 3,              // m beyond the waterline where trees are kept out
});
