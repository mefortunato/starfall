// Track G.4 (was Q.3 + Q.5): data-driven armor pieces per body part, armor family, and tier.
// Pure data module — no three.js imports so shared/test code can import it directly.
//
// Maps the 6 armor pieces in shared/game/items-data.js (`head`, `shoulders`, `chest`, `hands`, `legs`, `feet`)
// onto Q_ARMOUR part ids and builders (q-armour.js), defines the 8 armor families' shapes (`GEAR_FAMILIES`),
// and defines the 5 tier material modifiers (`TIER_VISUALS`).

import { ARMOR_PIECES } from '../../shared/game/items-data.js';

export { ARMOR_PIECES };

/**
 * Which Q_ARMOUR part ids belong to each of the 6 equipment pieces (base set before family skip/add).
 * Empty slots produce no parts for that piece, leaving the bodysuit visible.
 */
export const PIECE_PARTS = Object.freeze({
  head: ['helmet'],
  shoulders: ['pauldronL', 'pauldronR'],
  chest: ['chest', 'collar', 'belly', 'pack'],
  hands: ['upperarmL', 'upperarmR', 'bracerL', 'bracerR'],
  legs: ['thighL', 'thighR', 'kneeL', 'kneeR', 'greaveL', 'greaveR'],
  feet: ['bootL', 'bootR'],
});

/**
 * Per-family armor shapes (all 8 families from ARMOR_FAMILIES in shared/game/items-data.js).
 *   helm: key in Q_HELMS (q-race-data.js)
 *   style: base Q_ARMOUR_STYLES preset ('standard' | 'heavy' | 'light' | 'scout')
 *   skip: additional Q_ARMOUR part ids to omit
 *   over: per-part overrides merged onto the base Q_ARMOUR / style spec
 *   add: extra parts (each tagged with `piece` so it equips/unequips with that body slot)
 *   patches: whether Unbound-style riveted salvage patches are added to chest/legs
 */
export const GEAR_FAMILIES = Object.freeze({
  weave: {
    helm: 'closed',
    helmOpen: 'open',
    style: 'standard',
    skip: [],
    over: {
      chest: { thick: 0.9 },
      pauldronL: { size: 0.9, layers: 2 },
      pauldronR: { size: 0.9, layers: 2 },
    },
    add: [],
    patches: false,
  },
  aegis: {
    helm: 'closed',
    helmOpen: 'closed',
    style: 'heavy',
    skip: [],
    over: {
      pauldronL: { size: 0.92, layers: 3, spikes: 0 },
      pauldronR: { size: 0.92, layers: 3, spikes: 0 },
      chest: { thick: 2.0 },
      kneeL: { size: 1.3, spike: false },
      kneeR: { size: 1.3, spike: false },
    },
    add: [
      { id: 'gorget', piece: 'shoulders', kind: 'gorget', bone: 'spine_03', names: ['spine_03', 'clavicle_l', 'clavicle_r'] },
    ],
    patches: false,
  },
  scrapmail: {
    helm: 'brute',
    helmOpen: 'bruteOpen',
    style: 'standard',
    skip: [],
    over: {
      pauldronL: { size: 1.0, layers: 2, spikes: 1 },
      pauldronR: { size: 0.85, layers: 3, spikes: 0 },
      chest: { thick: 1.45 },
      kneeL: { size: 1.25, spike: true },
      kneeR: { size: 1.25, spike: false },
      bootL: { size: 1.1 },
      bootR: { size: 1.1 },
    },
    add: [],
    patches: true,
  },
  rig: {
    helm: 'scoutOpen',
    helmOpen: 'scoutOpen',
    style: 'standard',
    skip: ['upperarmL', 'upperarmR', 'thighL', 'thighR'],
    over: {
      pauldronL: { size: 0.72, layers: 1 },
      pauldronR: { size: 0.72, layers: 1 },
      chest: { thick: 0.75, back: false },
      belly: { h: 0.11 },
      bracerL: { from: 0.35, pad: 0.01 },
      bracerR: { from: 0.35, pad: 0.01 },
      greaveL: { from: 0.3, pad: 0.012 },
      greaveR: { from: 0.3, pad: 0.012 },
      bootL: { light: true },
      bootR: { light: true },
    },
    add: [],
    patches: true,
  },
  graven: {
    helm: 'brute',
    helmOpen: 'bruteOpen',
    style: 'heavy',
    skip: [],
    over: {
      pauldronL: { size: 0.85, layers: 3, spikes: 3 },
      pauldronR: { size: 0.85, layers: 3, spikes: 3 },
      chest: { thick: 2.0 },
      kneeL: { size: 1.45, spike: true },
      kneeR: { size: 1.45, spike: true },
    },
    add: [
      { id: 'gorget', piece: 'shoulders', kind: 'gorget', bone: 'spine_03', names: ['spine_03', 'clavicle_l', 'clavicle_r'] },
      { id: 'fistL', piece: 'hands', kind: 'gauntlet', bone: 'hand_l', size: 0.8 },
      { id: 'fistR', piece: 'hands', kind: 'gauntlet', bone: 'hand_r', size: 0.8 },
    ],
    patches: false,
  },
  kestrel: {
    helm: 'scout',
    helmOpen: 'scoutOpen',
    style: 'scout',
    skip: ['pack', 'thighL', 'thighR', 'kneeL', 'kneeR', 'upperarmL', 'upperarmR', 'belly'],
    over: {},
    add: [
      { id: 'finArmL', piece: 'hands', kind: 'fin', bone: 'lowerarm_l', child: 'hand_l', side: 1, len: 0.3, from: 0.4, to: 0.85 },
      { id: 'finArmR', piece: 'hands', kind: 'fin', bone: 'lowerarm_r', child: 'hand_r', side: -1, len: 0.3, from: 0.4, to: 0.85 },
      { id: 'finLegL', piece: 'legs', kind: 'fin', bone: 'calf_l', child: 'foot_l', side: 1, len: 0.26, from: 0.35, to: 0.85 },
      { id: 'finLegR', piece: 'legs', kind: 'fin', bone: 'calf_r', child: 'foot_r', side: -1, len: 0.26, from: 0.35, to: 0.85 },
      { id: 'sash', piece: 'chest', kind: 'sash', bone: 'spine_01', names: ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'], at: 'spine_01' },
    ],
    patches: false,
  },
  lumen: {
    helm: 'node',
    helmOpen: 'node',
    style: 'light',
    skip: ['pack', 'thighL', 'thighR', 'kneeL', 'kneeR', 'upperarmL', 'upperarmR'],
    over: {},
    add: [
      { id: 'spire', piece: 'chest', kind: 'spire', bone: 'spine_03', names: ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'], from: 'spine_01', to: 'clavicle_l' },
      { id: 'linesThighL', piece: 'legs', kind: 'lines', bone: 'thigh_l', child: 'calf_l', from: 0.1, to: 0.9, side: 1 },
      { id: 'linesThighR', piece: 'legs', kind: 'lines', bone: 'thigh_r', child: 'calf_r', from: 0.1, to: 0.9, side: -1 },
      { id: 'linesShinL', piece: 'legs', kind: 'lines', bone: 'calf_l', child: 'foot_l', from: 0.05, to: 0.4, side: 1 },
      { id: 'linesShinR', piece: 'legs', kind: 'lines', bone: 'calf_r', child: 'foot_r', from: 0.05, to: 0.4, side: -1 },
      { id: 'linesArmL', piece: 'hands', kind: 'lines', bone: 'upperarm_l', child: 'lowerarm_l', from: 0.1, to: 0.95, side: 1 },
      { id: 'linesArmR', piece: 'hands', kind: 'lines', bone: 'upperarm_r', child: 'lowerarm_r', from: 0.1, to: 0.95, side: -1 },
    ],
    patches: false,
  },
  sapper: {
    helm: 'nodeClosed',
    helmOpen: 'open',
    style: 'standard',
    skip: [],
    over: {
      chest: { thick: 1.35 },
      collar: { h: 0.095 },
      belly: { h: 0.11 },
      pauldronL: { size: 0.85, layers: 2 },
      pauldronR: { size: 0.85, layers: 2 },
      kneeL: { size: 1.2 },
      kneeR: { size: 1.2 },
      bootL: { size: 1.08 },
      bootR: { size: 1.08 },
    },
    add: [],
    patches: false,
  },
});

/**
 * Q.5: Tier visual progression (1 Standard .. 5 Relic).
 * Changes trim colour/metalness/emissive and glow/visor emissive intensity.
 *   trimTint: optional hex color override or blend toward brighter metallic/energy trim
 *   trimMetal: metalness delta (clamped 0..1)
 *   trimRough: roughness delta (clamped 0.05..1)
 *   trimEmissive: emissive intensity on trim (0 at tier 1-2, subtle at 3, brighter at 4-5)
 *   glowScale: multiplier on faction glow emissiveIntensity
 *   visorScale: multiplier on faction visor emissiveIntensity
 */
export const TIER_VISUALS = Object.freeze({
  1: { name: 'Standard', trimMetal: -0.15, trimRough: 0.15, trimEmissive: 0, glowScale: 0.25, visorScale: 0.7 },
  2: { name: 'Refined', trimMetal: 0.0, trimRough: 0.0, trimEmissive: 0.05, glowScale: 0.65, visorScale: 0.9 },
  3: { name: 'Superior', trimMetal: 0.1, trimRough: -0.08, trimEmissive: 0.22, glowScale: 1.1, visorScale: 1.15 },
  4: { name: 'Prototype', trimMetal: 0.15, trimRough: -0.14, trimEmissive: 0.45, glowScale: 1.55, visorScale: 1.4 },
  5: { name: 'Relic', trimMetal: 0.2, trimRough: -0.2, trimEmissive: 0.8, glowScale: 2.1, visorScale: 1.75 },
});

/** Default full-set family for a race when previewing outside a match (e.g. race picker). */
export const RACE_DEFAULT_FAMILY = Object.freeze({
  terran: 'weave',
  graven: 'graven',
  lumen: 'lumen',
  kestrel: 'kestrel',
});

/** Build a full-set `worn` map `{ head: { f, t }, ... }` for previews and sheets. */
export function fullSetWorn(family = 'weave', tier = 1) {
  const out = {};
  for (const piece of ARMOR_PIECES) out[piece] = { f: family, t: tier };
  return out;
}
