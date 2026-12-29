// Creature models (Q.7): which ready-made animated model (CC0, see docs/ASSETS.md) draws each of our creatures, how it is sized
// and tinted, and which clip plays for each state. Data only. Presentation only: hit boxes, hp, damage, attack timing and the
// tells all stay in shared/game/aliens-data.js and pets-data.js; the model's clips are time-scaled to those timings.
// Our creatures keep their own names (Skitter, Ridgeback, ...): the model names below are only the pack's file names.
// Every kind maps to a model or to null (keep the procedural creature); the same happens for all of them when the glb fails
// to load or `?proccreatures` is in the URL.

/** The clip states the rig plays. */
export const CLIP_STATES = ['idle', 'walk', 'run', 'attack', 'hit', 'death'];

/**
 * Every model baked into client/public/models/creatures.glb by tools/creatures/build-creatures.mjs.
 *   src    path under assets-src/ (without .gltf); name = node name in the glb (and prefix of its clips)
 *   ratio  share of triangles kept by the build (1 = untouched)
 */
export const KIT_MODELS = Object.freeze([
  { name: 'Blob_GreenSpikyBlob', src: 'monsters/Blob/glTF/GreenSpikyBlob', ratio: 0.5 },
  { name: 'Big_Alien', src: 'monsters/Big/glTF/Alien', ratio: 0.3 },
  { name: 'Blob_GreenBlob', src: 'monsters/Blob/glTF/GreenBlob', ratio: 0.8 },
  { name: 'Big_Dino', src: 'monsters/Big/glTF/Dino', ratio: 0.3 },
  { name: 'Big_Orc_Skull', src: 'monsters/Big/glTF/Orc_Skull', ratio: 0.3 },
  { name: 'Blob_Dog', src: 'monsters/Blob/glTF/Dog', ratio: 0.8 },
  // Camp creatures (Q.7b): wild beasts of the open land, from Ultimate Monsters models the Vey do not use.
  { name: 'Blob_Mushnub_Evolved', src: 'monsters/Blob/glTF/Mushnub_Evolved', ratio: 0.5 },
  { name: 'Big_Frog', src: 'monsters/Big/glTF/Frog', ratio: 0.3 },
  { name: 'Big_Fish', src: 'monsters/Big/glTF/Fish', ratio: 0.3 },
  { name: 'Big_Yeti', src: 'monsters/Big/glTF/Yeti', ratio: 0.3 },
  { name: 'Enemy_QuadShell', src: 'essentials-kit/glTF/Enemy_QuadShell', ratio: 0.3 },
  { name: 'Enemy_EyeDrone', src: 'essentials-kit/glTF/Enemy_EyeDrone', ratio: 0.4 },
]);

export const CREATURES_URL = '/models/creatures.glb';
/** Our own models (V.12), one file each with the same layout (a node named after the model, clips "<model>|<clip>"): built by tools/creatures/build-tyrant.mjs and build-rigged.mjs. */
export const OWN_MODELS = Object.freeze([
  { name: 'Hive_Tyrant', url: '/models/hive-tyrant.glb' },
  { name: 'Broodmother', url: '/models/broodmother.glb' },
  { name: 'Skitter', url: '/models/skitter.glb' },
  { name: 'Spitter', url: '/models/spitter.glb' },
  { name: 'Ridgeback', url: '/models/ridgeback.glb' },
  { name: 'Hoarfur', url: '/models/hoarfur.glb' },
  { name: 'Gravelmaw', url: '/models/gravelmaw.glb' },
  { name: 'Sporecap', url: '/models/sporecap.glb' },
  { name: 'Gloomtoad', url: '/models/gloomtoad.glb' },
  { name: 'Carapace', url: '/models/carapace.glb' },
  { name: 'Wisp_Drone', url: '/models/wisp-drone.glb' },
  { name: 'Hauler', url: '/models/hauler.glb' },
  { name: 'Skimmer', url: '/models/skimmer.glb' },
  { name: 'Scrap_Hornet', url: '/models/scrap-hornet.glb' },
  { name: 'Warden_Aurex', url: '/models/warden-aurex.glb' },
  { name: 'Wreck_Crawler', url: '/models/wreck-crawler.glb' },
  { name: 'Junk_Brute', url: '/models/junk-brute.glb' },
  { name: 'Siege_Crawler', url: '/models/siege-crawler.glb' },
]);

const BIG = { idle: 'Idle', walk: 'Walk', run: 'Run', attack: 'Punch', hit: 'HitReact', death: 'Death' };
const QUAD = { idle: 'Idle', walk: 'Walk', run: 'Run', attack: 'Attack', hit: 'Hit', death: 'TurnOff' };
const EYE = { idle: 'Idle', attack: 'Attack', hit: 'Hit' };
const CAMP_GLOW = ['#1a1612', 0.8];   // warm self-light: the camp beasts are not green Vey
const TYRANT = { idle: 'Idle', walk: 'Walk', attack: 'Swipe', hit: 'Hit', death: 'Death' };
const BROOD = { idle: 'Idle', attack: 'Heave', hit: 'Hit', death: 'Death' };   // rooted in her hive: no walk
const BEAST = { idle: 'Idle', walk: 'Walk', attack: 'Bite', hit: 'Hit', death: 'Death' };
const OWNER_BLUE = { over: 1.25, full: 1.7, bright: 0.72 };   // see `paint` below
const BLOB = { idle: 'Idle', walk: 'Walk', attack: 'Bite_Front', hit: 'HitRecieve', death: 'Death' };

/**
 * Per creature kind (Vey types and pet kinds):
 *   model     node name in the glb (KIT_MODELS)
 *   height    metres the model's bounding box is scaled to (close to the hit box's height)
 *   tint      colour multiplied into the model's colours (null = as authored); glow: self-light colour and strength so a
 *             creature is never a black silhouette at dusk
 *   clips     state -> clip name of the model; attackBy: attack kind ('spit', 'slam', 'melee') -> clip, when it differs
 *   stride    metres the feet cover per walk cycle (sets the walk time scale from the real speed); runSpeed/runStride: the
 *             speed from which the run clip plays instead
 *   strike    fraction of the attack clip at which the blow lands (aligns the clip with our strike moment)
 *   shadow    radius (m) of the contact blob under it
 *   flash     emissive colour of the hit flash
 *   paint     the blue parts of the model take the owner's colour: from blue = over x red (none of it) to full x red (all of it);
 *             a part of brightness `bright` (0..1) gets the colour as it is, darker and lighter parts are shaded from it; `glow`: also
 *             in the model's own light, so that a warm colour is not lit blue
 *   barY      health bar height (m)
 *   seat      where the rank III pet carries its extra (m from its feet; -z is forward), and the bone it moves with (`seatBone`)
 */
export const CREATURE_MODELS = Object.freeze({
  skitter: { model: 'Skitter', height: 1.2, gain: 1.55, tint: '#ffffff', glow: ['#ffffff', 1.1], clips: BEAST, stride: 1.5, strike: 0.5, shadow: 0.55, flash: '#e64d33', barY: 1.4 },
  spitter: { model: 'Spitter', height: 2.1, gain: 1.55, tint: '#ffffff', glow: ['#ffffff', 1.1], clips: { ...BEAST, attack: 'Spit' }, stride: 1.6, strike: 0.5, shadow: 0.7, flash: '#e64d33', barY: 2.35 },
  carapace: { model: 'Carapace', height: 2.5, gain: 1.55, tint: '#ffffff', glow: ['#ffffff', 1.1], clips: { ...BEAST, attack: 'Gore' }, stride: 2.4, strike: 0.5, shadow: 1.5, flash: '#e64d33', barY: 2.9 },
  // V.15: our own model, standing in the mouth of her hive (HIVE.brood lifts and sizes her to it). The heave is a birth.
  broodmother: { model: 'Broodmother', height: 4.7, gain: 1.55, tint: '#ffffff', glow: ['#ffffff', 1.1], clips: BROOD, stride: 2.4, strike: 0.5, shadow: 2.2, flash: '#e64d33', barY: 4.9 },
  // V.12: our own model (hive-tyrant.glb), with its own ground slam. The glow drives its sacs and eyes, not the whole body.
  tyrant: { model: 'Hive_Tyrant', height: 5.6, gain: 1.55, tint: '#ffffff', glow: ['#ffffff', 1.1], clips: TYRANT, attackBy: { slam: 'Slam' }, stride: 3.4, strike: 0.5, shadow: 3.2, flash: '#e64d33', barY: 9.5 },
  warden: { model: 'Big_Orc_Skull', height: 3.8, tint: '#a9c9bd', glow: ['#06201a', 1], clips: BIG, stride: 3.0, strike: 0.5, shadow: 1.9, flash: '#e64d33', barY: 5.4 },
  // Camp creatures (Q.7b, shared/game/aliens-data.js `camp: true`): same heights and timings as the Vey they stand in for.
  sporecap: { model: 'Sporecap', height: 1.35, gain: 1.45, tint: '#ffffff', glow: ['#ffffff', 1], clips: BEAST, stride: 1.1, strike: 0.5, shadow: 0.55, flash: '#e64d33', barY: 1.4 },
  gloomtoad: { model: 'Gloomtoad', height: 1.8, gain: 1.45, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, attack: 'Spit' }, stride: 1.6, strike: 0.5, shadow: 0.7, flash: '#e64d33', barY: 2.1 },
  gravelmaw: { model: 'Gravelmaw', height: 2.4, gain: 1.45, tint: '#ffffff', glow: ['#ffffff', 1], clips: BEAST, stride: 2.4, strike: 0.5, shadow: 1.5, flash: '#e64d33', barY: 2.9 },
  hoarfur: { model: 'Hoarfur', height: 4.2, gain: 1.45, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, attack: 'Slam' }, stride: 2.4, strike: 0.5, shadow: 1.9, flash: '#e64d33', barY: 5.4 },
  beast: { model: 'Ridgeback', height: 1.4, gain: 1.4, tint: '#ffffff', glow: ['#ffffff', 0.8], clips: { ...BEAST, run: 'Run' }, stride: 1.6, runSpeed: 5, runStride: 3.4, strike: 0.5, shadow: 0.7, flash: '#e64d33', barY: 1.6, paint: OWNER_BLUE, seat: [0, 1.06, 0.12], seatBone: 'chest' },
  drone: { model: 'Wisp_Drone', height: 0.8, gain: 1.4, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, walk: 'Fly', attack: 'Shoot' }, stride: 8, strike: 0.3, shadow: 0.5, flash: '#e64d33', barY: 1.2, hover: true, paint: OWNER_BLUE, seat: [0, 0.82, -0.2], seatBone: 'body' },
  // The Warband (V.21, unit-model.js), in the colours of their faction. hoverAt: m the lowest point floats above the ground; jet: an engine's flame.
  skimmer: { model: 'Skimmer', height: 1.4, gain: 1.1, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, walk: 'Fly', attack: 'Shoot' }, stride: 10, strike: 0.3, shadow: 0.8, flash: '#e64d33', barY: 2.1, hover: true, hoverAt: 0.45, jet: { at: [0, 0.64, 0.93], size: 0.3, color: '#1f9fe0', bone: 'body' } },
  scrapHornet: { model: 'Scrap_Hornet', height: 1.1, gain: 1.3, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, walk: 'Fly', attack: 'Shoot' }, stride: 10, strike: 0.3, shadow: 0.8, flash: '#e64d33', barY: 2.0, hover: true, hoverAt: 0.45, jet: { at: [0, 0.6, 1.24], size: 0.24, color: '#e0701f', bone: 'body' } },
  wardenAurex: { model: 'Warden_Aurex', height: 2.5, gain: 1.15, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, attack: 'Shoot' }, stride: 2.4, strike: 0.15, shadow: 1.1, flash: '#e64d33', barY: 2.8 },
  wreckCrawler: { model: 'Wreck_Crawler', height: 3.3, gain: 1.3, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, attack: 'Shoot' }, stride: 4, strike: 0.06, shadow: 1.8, flash: '#e64d33', barY: 3.7 },
  junkBrute: { model: 'Junk_Brute', height: 2.5, gain: 1.3, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, attack: 'Shoot' }, stride: 2.4, strike: 0.15, shadow: 1.1, flash: '#e64d33', barY: 2.8 },
  siegeCrawler: { model: 'Siege_Crawler', height: 3.2, gain: 1.1, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, attack: 'Shoot' }, stride: 4, strike: 0.06, shadow: 1.8, flash: '#e64d33', barY: 3.6, lamps: { at: [[-0.19, 0.91, 1.93], [0.19, 0.91, 1.93]], size: 0.2, color: '#7fefff', bone: 'hull' } },
  // The commander's hired worker (V.21, worker-model.js). Its two looping jobs are clip states of their own.
  hauler: { model: 'Hauler', height: 1.95, gain: 1.4, tint: '#ffffff', glow: ['#ffffff', 1], clips: { ...BEAST, run: 'Run', attack: 'Dig', dig: 'Dig', weld: 'Weld' }, stride: 1.2, runSpeed: 3, runStride: 2.5, strike: 0.6, shadow: 0.55, flash: '#e64d33', barY: 2.15, paint: { over: 1.25, full: 1.7, bright: 0.95, glow: true } },
});

/** The models of the Warband by unit kind: [Aurex, the Unbound]. null: the procedural machine stays (unit-model.js). */
export const UNIT_LOOKS = Object.freeze({ skimmer: ['skimmer', 'scrapHornet'], warden: ['wardenAurex', 'junkBrute'], crawler: ['siegeCrawler', 'wreckCrawler'] });
export const UNIT_VIEW = Object.freeze({
  bob: 0.1,                          // m a hovering unit rises and sinks
  shootTime: { skimmer: 0.35, warden: 0.45, crawler: 1.2 },   // s its shot clip takes
  jet: { idle: 0.9, perSpeed: 0.17, flicker: 0.12 },   // flame length in flame widths: standing, more per m/s, and how much it trembles
});

/** What a Hauler holds and carries (worker-model.js), in metres from its feet, facing -Z, as the model stands in the file (arms out). */
export const WORKER_GEAR = Object.freeze({
  grip: [0.74, 0.7, -0.22],          // the right fist
  pick: { handle: 0.8, head: 0.36 },
  seat: [0, 1.58, 0.24],              // the middle of the hopper's mouth
  ore: [[0, 0.02, 0, 0.2], [-0.24, 0.01, 0.01, 0.21], [0.25, 0.01, -0.01, 0.21], [-0.12, 0.04, 0, 0.18], [0.13, 0.04, 0.01, 0.19]],   // x, y, z, size
  workBelow: 1.2,                    // m/s: slower than this it works, faster it is still on its way
});

/** Mixers and cost (presentation only). */
export const CREATURE_VIEW = Object.freeze({
  moveThreshold: 0.25,     // m/s below which a creature stands (idle clip)
  walkScaleMin: 0.5, walkScaleMax: 2.6,
  hitTime: 0.25,           // s the hit reaction is fitted to at most
  metalCap: 0.1, roughnessMin: 0.55,   // there is no environment map: kit metal reads black, so cap it (as props-kit does)
  flashGain: 0.6,          // emissive strength of the hit flash (added to the model's own colour)
  accentGlow: 0.12,        // pets: share of the owner's colour added as self-light
  fade: 0.15,              // s crossfade between clips
  mixerFullRange: 45,      // m: the mixer runs every frame within this distance of the camera
  mixerSlowRange: 110,     // m: ... every `slowEvery`-th frame up to here (dt accumulated), and frozen beyond
  slowEvery: 3,
  deathTime: 0.7,          // s the corpse stays (the clip is fitted to deathClipShare of it, the rest sinks and shrinks)
  deathClipShare: 0.75,
  sink: 0.35,              // fraction of its height a corpse sinks while it shrinks away
});
