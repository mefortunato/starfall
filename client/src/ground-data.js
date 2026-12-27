// Tunables of the ground map (ground-map.js) and of what the terrain shader makes of it. Data only.
export const GROUND_MAP = Object.freeze({
  size: 512,                 // texels along each side ...
  reach: 640,                // ... over -reach..reach metres
  crown: [6.2, 3.4],         // m: crown radius of a broadleaf and a conifer at scale 1
  height: [7.5, 9.5],        // m: height of the middle of their crowns
  bank: 7,                   // m around a pond's water that know its level ...
  bankFall: 0.25,            // ... which counts as this much lower per metre in the outer half
  dry: -100,                 // level where there is no water near
});
export const GROUND_LOOK = Object.freeze({
  litter: [0.105, 0.088, 0.05],  // linear colour of old leaves and needles under trees
  litterMix: 0.72,
  sward: 0.62,                   // brightness of the soil between the blades of the grass field, near the eye
  farShade: 0.52,                // brightness of ground in tree shade beyond the shadow maps ...
  farShadeRange: [120, 200],     // ... faded in over these metres
  wet: Object.freeze({ rise: [0.04, 0.42], dark: 0.45, gloss: 0.32 }),   // m above the water that stay wet
  mud: [0.075, 0.066, 0.043],    // the bed
});
