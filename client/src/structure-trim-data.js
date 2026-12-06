// Trim and wear styles for structure and city materials (V.2e-a). Data only: structure-trim.js turns a
// style into a shader patch, quality.js PRESETS.trimDetail scales every effect at run time. Lengths are
// metres in the model's local space; colours are hex. Team colour is never used here: these styles only
// shade large surfaces (panel seams, tone, dirt, rust, edge wear). Accent colour comes from emissive
// trim and decals in the kit.

export const TRIM_STYLES = Object.freeze({
  // Aurex hull: poured stone and white panels. Clean seams, faint tone per panel, light dirt, bright chamfers.
  aurexHull: Object.freeze({
    panel: [3.2, 1.6], seam: 0.045, seamAmt: 0.32, tone: 0.07,
    patch: 0, patchColor: '#ffffff', streak: 0.06, streakColor: '#8a8f98',
    dirtHeight: 1.3, dirtAmt: 0.34, dirtColor: '#7d776c',
    edgeWidth: 0.16, edgeAmt: 0.5, edgeColor: '#ffffff',
  }),
  // Aurex metal (steel, graphite, gold): fine seams and a hot edge, almost no dirt.
  aurexMetal: Object.freeze({
    panel: [1.8, 1.2], seam: 0.03, seamAmt: 0.36, tone: 0.05,
    patch: 0, patchColor: '#ffffff', streak: 0, streakColor: '#000000',
    dirtHeight: 0.7, dirtAmt: 0.14, dirtColor: '#4a4540',
    edgeWidth: 0.12, edgeAmt: 0.6, edgeColor: '#fff3d0',
  }),
  // Unbound plate and containers: irregular patched panels, rust streaks from above, heavy base dirt, worn edges.
  unboundPlate: Object.freeze({
    panel: [1.9, 1.3], seam: 0.07, seamAmt: 0.5, tone: 0.16,
    patch: 0.28, patchColor: '#6b625a', streak: 0.8, streakColor: '#5a2c18',
    dirtHeight: 2.0, dirtAmt: 0.55, dirtColor: '#2e261f',
    edgeWidth: 0.22, edgeAmt: 0.45, edgeColor: '#a7978a',
  }),
  // Unbound ground-level mass (concrete, sand bags): big slabs, thick dirt, no patches.
  unboundGround: Object.freeze({
    panel: [2.6, 2.0], seam: 0.06, seamAmt: 0.4, tone: 0.12,
    patch: 0, patchColor: '#ffffff', streak: 0.3, streakColor: '#3a3128',
    dirtHeight: 1.6, dirtAmt: 0.5, dirtColor: '#2c261f',
    edgeWidth: 0.2, edgeAmt: 0.2, edgeColor: '#b3a898',
  }),
  // Unbound timber: narrow planks.
  unboundWood: Object.freeze({
    panel: [0.35, 4.0], seam: 0.03, seamAmt: 0.55, tone: 0.22,
    patch: 0, patchColor: '#ffffff', streak: 0.2, streakColor: '#2a1d12',
    dirtHeight: 1.0, dirtAmt: 0.4, dirtColor: '#241b13',
    edgeWidth: 0.12, edgeAmt: 0.25, edgeColor: '#a28a68',
  }),
});

// Detail tiers within PRESETS.trimDetail (0 off .. 1 full): below `noise` only seams, base dirt and edges are drawn
// (no noise lookups); at and above it the tone, patches, streaks and dirt noise are added.
export const TRIM_TUNING = Object.freeze({
  noiseAt: 0.5,
  chamferFacet: Object.freeze([0.06, 0.28]), // 1 - max|normal axis| range over which a facet counts as a chamfer
});
