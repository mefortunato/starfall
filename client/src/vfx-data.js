// Combat VFX numbers (V.5). Data only: colours, sizes, lifetimes and counts for client/src/vfx.js and effects.js.
// What a preset can afford (pool sizes, density, trails) is a field of quality.js PRESETS (vfxDensity, vfxTrails,
// maxParticles, vfxSmoke, vfxStreaks, vfxDecals, vfxRings, vfxStructureSmoke); this file holds the look.
// Rules from artifacts/art-direction.md: effects are brighter and smaller than the world they hit, team colour reads
// on every shot, lethal Vey attacks tell 0.3-0.8 s ahead. Colours are hex strings; HDR is a multiplier (> 1 blooms).

/** Per team (0 Aurex, 1 Unbound): bolt colour, hot accent, and the muzzle tint. */
export const TEAM_FX = Object.freeze({
  0: Object.freeze({ core: '#37e8ff', accent: '#ffcf5a', hot: '#e8fdff' }),
  1: Object.freeze({ core: '#ffb347', accent: '#ff6a3d', hot: '#fff0d0' }),
});
export const NEUTRAL_FX = Object.freeze({ core: '#ffe9a8', accent: '#ffb060', hot: '#ffffff' });

/** How strongly a weapon's own tracer colour is pulled to the shooter's team colour (0 keeps the weapon colour). */
export const TRACER_TEAM_MIX = 0.55;

/**
 * Weapon fire. `bolt`: the travelling tracer (width m, speed m/s, tail m, life s); `flash`: muzzle star size m;
 * `charge`: seconds of the inward glint before the flash; `gas`: muzzle puff and sparks count; `rail` keeps a beam.
 */
export const FIRE = Object.freeze({
  pistol: Object.freeze({ bolt: { width: 0.05, speed: 340, tail: 2.2 }, flash: 0.3, charge: 0.025, sparks: 3 }),
  carbine: Object.freeze({ bolt: { width: 0.05, speed: 420, tail: 3.2 }, flash: 0.4, charge: 0.02, sparks: 4 }),
  sentry: Object.freeze({ bolt: { width: 0.07, speed: 380, tail: 3.6 }, flash: 0.55, charge: 0.03, sparks: 4 }),
  scatter: Object.freeze({ bolt: { width: 0.04, speed: 300, tail: 1.8, pellets: 5, spread: 0.06 }, flash: 0.75, charge: 0.04, sparks: 9 }),
  rail: Object.freeze({ bolt: { width: 0.11, speed: 0, tail: 0, life: 0.5, grow: 2.4 }, flash: 1.0, charge: 0.09, sparks: 8 }),
  launcher: Object.freeze({ bolt: null, flash: 1.1, charge: 0.05, sparks: 6 }),
  grenade: Object.freeze({ bolt: null, flash: 0.4, charge: 0.02, sparks: 2 }),
  cannon: Object.freeze({ bolt: null, flash: 1.2, charge: 0.06, sparks: 6 }),
  fallback: Object.freeze({ bolt: { width: 0.05, speed: 360, tail: 2.4 }, flash: 0.4, charge: 0.02, sparks: 3 }),
});

/** Impact looks by what was hit. `spark`/`puff`/`decal`: counts at density 1; colours are hex. */
export const IMPACT = Object.freeze({
  ground: Object.freeze({ spark: 4, puff: 2, decal: 0.5, sparkColor: '#ffd9a0', puffColor: '#7a6a4c', speed: 5, flash: 0.35 }),
  structure: Object.freeze({ spark: 9, puff: 1, decal: 0.7, sparkColor: '#fff0c8', puffColor: '#8a8680', speed: 8, flash: 0.55 }),
  flesh: Object.freeze({ spark: 3, puff: 2, decal: 0, sparkColor: '#ff7a5a', puffColor: '#b04a3a', speed: 3.2, flash: 0.3 }),
  alien: Object.freeze({ spark: 5, puff: 3, decal: 0, sparkColor: '#c2f02a', puffColor: '#6fae22', speed: 3.6, flash: 0.35 }),
  air: Object.freeze({ spark: 1, puff: 0, decal: 0, sparkColor: '#ffe9a8', puffColor: '#aaaaaa', speed: 3, flash: 0.2 }),
});
export const DECAL = Object.freeze({ color: '#0d0b09', alpha: 0.6, size: [0.35, 0.75], life: 9 });

/** Explosions: fireball billboards, debris, smoke and the ground shockwave. Sizes scale with the blast radius. */
export const BLAST = Object.freeze({
  flash: Object.freeze({ scale: 1.5, life: 0.13, hdr: 1.6 }),
  fire: Object.freeze({ count: 7, life: [0.45, 0.85], scale: [0.45, 0.8], color: '#ff9a3c', hot: '#fff0b0', speed: 3.2 }),
  debris: Object.freeze({ count: 16, life: [0.7, 1.4], speed: [7, 17], size: 0.22, gravity: 22, color: '#ffc060' }),
  smoke: Object.freeze({ count: 6, life: [1.6, 2.8], scale: [0.5, 0.9], color: '#2c2824', rise: 1.6 }),
  ring: Object.freeze({ life: 0.5, from: 0.25, to: 2.3, width: 0.16, color: '#ffe0a0', alpha: 0.9 }),
  scorch: Object.freeze({ scale: 0.7, life: 14 }),
});

/** Telegraphs (Readability rule 5): a ground disc that fills up to the strike moment, edge glow, inward glints. */
export const TELEGRAPH = Object.freeze({
  color: '#ffb35c', edge: '#ff6a3a', alpha: 0.7, glints: 14, glintColor: '#ffd9a0', lift: 0.18,
});

/** Healing: green and white motes rising, a soft ground ring. */
export const HEAL = Object.freeze({ color: '#7dffb0', white: '#f0fff6', motes: 12, life: [0.8, 1.4], rise: [1.2, 2.4], ring: 0.9 });

/** Stagger and other stuns: a short amber shockwave and a halo of glints. */
export const STUN = Object.freeze({ color: '#ffd24a', ring: 1.4, glints: 8 });

/** Damaged structures: smoke from this share of hp down, fire below the second. Rates are puffs per second at density 1. */
export const STRUCTURE_DAMAGE = Object.freeze({
  smokeBelow: 0.6, fireBelow: 0.3, smokeRate: 1.6, fireRate: 6, poll: 0.18, maxRange: 140,
  smokeColor: '#3a3430', fireColor: '#ff8a3a', riseSpeed: [2.2, 3.6],
  sizeRef: 5, sizeMin: 0.7, sizeMax: 3.2,   // puff size and rate scale with radius / sizeRef, clamped
});

/** Melee swings: arc colour mix toward the team, spark spray at the tip, and the hit flash. */
export const SWING = Object.freeze({
  teamMix: 0.35, sparks: 7, heavySparks: 12, hitFlash: Object.freeze({ light: 1.4, heavy: 2.6 }), hot: '#ffffff',
});

/** Committed blades (vfx.js clash, cut): sparks of a blow on a guard and of a cut that lands. */
export const CLASH = Object.freeze({
  strong: Object.freeze({ flash: 1.0, flashFor: 0.10, sparks: 24, speed: Object.freeze([5, 15]) }), soft: Object.freeze({ flash: 0.5, flashFor: 0.08, sparks: 12, speed: Object.freeze([3, 7]) }),
  spread: 1.15, ring: 0.65, ember: '#ffb45a', slit: Object.freeze({ light: 0.42, heavy: 0.62 }),
});

/** Projectile exhaust (rocket and shell) and the grenade's fuse sparks. */
export const EXHAUST = Object.freeze({ interval: [0, 0.03, 0.02], smokeLife: 0.9, glint: '#ffd9a0' });

/** Vey attack tells (client side): the Tyrant's slam disc, the quick eye flare before other bites. */
export const VEY = Object.freeze({ flare: '#ffb35c', flareLife: 0.22, flareSize: 0.9 });

/**
 * Action-bar actions (C.2 `act` message: { a, id, v?, at? }) by action id: what they draw. `kind`: ring (a ground pulse
 * around the actor), dome (stacked pulses, a shield), heal (green and white motes on the target or the actor), mark
 * (a flare on the target), strike (sparks and a flash on the target), pillar (a column of light over the actor), tether (a
 * thin beam from the actor to the target with a flare and a ground pulse on the target: the Lure).
 * Any id not listed gets `ACTION_DEFAULT`.
 */
export const ACTION_FX = Object.freeze({
  'melee.stagger': Object.freeze({ kind: 'stun' }),
  'prof.aegis.provoke': Object.freeze({ kind: 'ring', color: '#ff8a5a', r: 9 }),
  'prof.aegis.stance': Object.freeze({ kind: 'dome', color: '#8fd8ff', r: 1.6 }),
  'prof.aegis.secondwind': Object.freeze({ kind: 'heal' }),
  'prof.lifewright.mend': Object.freeze({ kind: 'heal' }),
  'prof.lifewright.renewal': Object.freeze({ kind: 'heal' }),
  'prof.lifewright.resurrect': Object.freeze({ kind: 'pillar', color: '#d8ffe8', r: 3 }),
  'prof.herald.chant': Object.freeze({ kind: 'ring', color: '#ffd24a', r: 14 }),
  'prof.herald.fleet': Object.freeze({ kind: 'ring', color: '#9ff4ff', r: 4 }),
  'prof.herald.expose': Object.freeze({ kind: 'mark', color: '#ff5a5a' }),
  'prof.ravager.execute': Object.freeze({ kind: 'strike', color: '#ff7a4a' }),
  'prof.ravager.frenzy': Object.freeze({ kind: 'ring', color: '#ff4a3a', r: 3 }),
  'prof.deadeye.steady': Object.freeze({ kind: 'ring', color: '#cfe8ff', r: 2.4 }),
  'prof.deadeye.pinpoint': Object.freeze({ kind: 'strike', color: '#9fc0ff' }),
  'prof.beastcaller.summon': Object.freeze({ kind: 'ring', color: '#9affb0', r: 4 }),
  'prof.dronewright.deploy': Object.freeze({ kind: 'ring', color: '#9ff4ff', r: 4 }),
  // The Lure (N.5c): a thin tether from the caster to the pulled Vey, a snarl flare and a small pulse at its feet.
  'basic.lure': Object.freeze({ kind: 'tether', color: '#ffb35c', r: 2.2 }),
});
export const ACTION_DEFAULT = Object.freeze({ kind: 'ring', color: '#ffffff', r: 1.8 });
/** Actions with their own drawing elsewhere (weapon fire, Lunge's `dash`, pet commands): no cast pulse. */
export const ACTION_SKIP = /^(extra\.|weapon\.|melee\.dash|item\.recall|item\.scout|item\.gather|item\.build|prof\.[a-z]+\.command)/;
