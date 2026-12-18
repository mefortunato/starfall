// Trim and wear styles for structure and city materials (V.2e-a, upgraded with V.5 PBR textures).
// Data only: structure-trim.js turns a style into a shader patch, quality.js PRESETS.trimDetail scales
// every effect at run time. Lengths are metres in the model's local space; colours are hex. Team colour
// is never used here: these styles only shade large surfaces (panel seams, tone, dirt, rust, edge wear,
// PBR normal relief & roughness). Accent colour comes from emissive trim and decals in the kit.

export const STRUCTURE_TEXTURES = Object.freeze({
  aurexNormal: '/textures/struct_aurex_normal.png',
  aurexRough: '/textures/struct_aurex_rough.png',
  unboundNormal: '/textures/struct_unbound_normal.png',
  unboundRough: '/textures/struct_unbound_rough.png',
});

export const TRIM_STYLES = Object.freeze({
  // Aurex hull: poured stone and white panels. Clean seams, faint tone per panel, light dirt, bright chamfers.
  aurexHull: Object.freeze({
    panel: [3.2, 1.6], seam: 0.045, seamAmt: 0.32, tone: 0.07,
    patch: 0, patchColor: '#ffffff', streak: 0.06, streakColor: '#8a8f98',
    dirtHeight: 1.3, dirtAmt: 0.34, dirtColor: '#7d776c',
    edgeWidth: 0.16, edgeAmt: 0.5, edgeColor: '#ffffff',
    texPack: 'aurex', texScale: 0.28, normalStrength: 0.55, roughMix: 0.45, grainMix: 0.12,
  }),
  // Aurex metal (steel, graphite, gold): fine seams and a hot edge, almost no dirt, brushed metal grain.
  aurexMetal: Object.freeze({
    panel: [1.8, 1.2], seam: 0.03, seamAmt: 0.36, tone: 0.05,
    patch: 0, patchColor: '#ffffff', streak: 0, streakColor: '#000000',
    dirtHeight: 0.7, dirtAmt: 0.14, dirtColor: '#4a4540',
    edgeWidth: 0.12, edgeAmt: 0.6, edgeColor: '#fff3d0',
    texPack: 'aurex', texScale: 0.38, normalStrength: 0.42, roughMix: 0.5, grainMix: 0.1,
  }),
  // Unbound plate and containers: irregular patched panels, rust streaks from above, heavy base dirt, worn edges.
  unboundPlate: Object.freeze({
    panel: [1.9, 1.3], seam: 0.07, seamAmt: 0.5, tone: 0.16,
    patch: 0.28, patchColor: '#6b625a', streak: 0.8, streakColor: '#5a2c18',
    dirtHeight: 2.0, dirtAmt: 0.55, dirtColor: '#2e261f',
    edgeWidth: 0.22, edgeAmt: 0.45, edgeColor: '#a7978a',
    texPack: 'unbound', texScale: 0.32, normalStrength: 0.95, roughMix: 0.65, grainMix: 0.24,
  }),
  // Unbound ground-level mass (concrete, sand bags): big slabs, thick dirt, no patches.
  unboundGround: Object.freeze({
    panel: [2.6, 2.0], seam: 0.06, seamAmt: 0.4, tone: 0.12,
    patch: 0, patchColor: '#ffffff', streak: 0.3, streakColor: '#3a3128',
    dirtHeight: 1.6, dirtAmt: 0.5, dirtColor: '#2c261f',
    edgeWidth: 0.2, edgeAmt: 0.2, edgeColor: '#b3a898',
    texPack: 'unbound', texScale: 0.24, normalStrength: 0.78, roughMix: 0.5, grainMix: 0.2,
  }),
  // Unbound timber: narrow planks.
  unboundWood: Object.freeze({
    panel: [0.35, 4.0], seam: 0.03, seamAmt: 0.55, tone: 0.22,
    patch: 0, patchColor: '#ffffff', streak: 0.2, streakColor: '#2a1d12',
    dirtHeight: 1.0, dirtAmt: 0.4, dirtColor: '#241b13',
    edgeWidth: 0.12, edgeAmt: 0.25, edgeColor: '#a28a68',
    texPack: 'unbound', texScale: 0.42, normalStrength: 0.7, roughMix: 0.55, grainMix: 0.22,
  }),
});

// Detail tiers within PRESETS.trimDetail (0 off .. 1 full): below `noise` only seams, base dirt and edges are drawn
// (no noise or PBR texture lookups); at and above it the tone, patches, streaks, dirt noise, and triplanar PBR maps are added.
export const TRIM_TUNING = Object.freeze({
  noiseAt: 0.5,
  chamferFacet: Object.freeze([0.06, 0.28]), // 1 - max|normal axis| range over which a facet counts as a chamfer
});
