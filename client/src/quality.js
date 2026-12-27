// Graphics quality: Low / Medium / High presets, auto-detection of a sensible default, the F3
// frame-time overlay and the selector on the title screen. Render code reads the active preset
// with getQuality() and listens for changes with onQualityChange(); nothing here touches rules.
//
// PRESETS is the data module for graphics tunables: balance the frame budget here, not in the
// render code. Some fields are read only by later packages (post, bloom, aa, ibl, cascades,
// particles).

import { BasicShadowMap, PCFShadowMap } from 'three';

// Styles load only in the browser, so the pure parts stay importable from Node tests.
if (globalThis.document) import('./quality.css');

const STORAGE_KEY = 'starfall.quality';
const OVERLAY_KEY = 'starfall.fpsOverlay';

export const PRESETS = Object.freeze({
  low: Object.freeze({
    name: 'low',
    label: 'Low',
    hint: 'Chromebooks, old laptops',
    pixelRatio: 0.75,        // cap on devicePixelRatio; below 1 renders under native resolution
    antialias: false,        // WebGL context option: needs a reload to change
    shadows: false,
    shadowMapSize: 512,
    shadowType: 'basic',     // 'basic' | 'pcf' | 'pcfsoft'
    drawDistance: 240,       // m: fog end for soldiers; terrain view radius follows it
    terrainSegments: 16,     // quads per terrain chunk edge
    exposure: 1,             // tone-mapping exposure (ACES) for this preset
    treeRadius: 300,         // m: trees are drawn within this distance of the camera (0 = none)
    treeLodDist: 13,         // m: full trees up to here, light ones up to treeCardDist, then one card each
    treeCardDist: 46,
    forestTexture: 'half',   // 'full' | 'half': size of the leaf atlas and the far-tree sheets (read once at start)
    bushRadius: 60,          // m: shrubs are drawn within this distance
    treeDensity: 0.7,        // 0..1: share of the seed's trees kept (deterministic thinning)
    treeShadows: false,      // near trees cast shadows
    pondStep: 4,             // m: water mesh grid (0 = no ponds); the shoreline follows the ground at this resolution
    pondRipple: 0.6,         // 0..1 strength of the waves on the water
    pondMarch: 0,            // steps of the screen-space reflection on water (0 = mirrored sky and treeline only; needs post)
    pondReeds: 0.5,          // pond-edge reed clumps and rocks (share of the full shoreline set, 0 = none)
    floraRadius: 26,         // m: grass tufts, flowers, pebbles and boulders are drawn within this distance (0 = none)
    floraDensity: 0.5,       // 0..1: share of the seed's flora kept (deterministic thinning)
    floraCommanderRadius: 0, // m: flora radius in the commander's top-down view (0 = none; saves draw calls)
    cloudTexture: 'half',    // 'half' | 'full': size of the cloud layer (4096 or 8192 px around)
    terrainDetail: 0,        // 0..1 strength of the terrain detail normal (0 skips it)
    terrainShader: 'lite',   // 'lite': 2 texture samples, no triplanar or texture roughness | 'full': V.4 triplanar PBR (~14 samples + detail normals)
    post: 'off',             // 'off' | 'low' | 'high' (V.2)
    bloom: false,            // V.2
    aa: 'none',              // 'none' | 'fxaa' | 'smaa' (V.2)
    ao: 0,                   // ambient occlusion: 0 off, else its resolution scale (needs post)
    aoSamples: 0,            // GTAO samples per pixel
    shafts: 0,               // sun shafts: 0 off, else march steps (needs post)
    grain: 0,                // film grain strength (needs post)
    grassRings: [],          // GPU grass field around the soldier camera: [radius m, tufts, blades per tuft, tuft spread factor] per ring
    ibl: false,              // V.3
    cascades: 1,             // V.3
    particles: 0.4,          // V.6: scale on particle counts, 0..1
    // ---- combat VFX (V.5): every cost of client/src/vfx.js is a field here
    vfxDensity: 0.5,          // share of burst and spark counts kept, 0..1
    vfxTrails: 0,             // 0 none, 1 short, 2 long: trail particles behind rockets, slashes, dashes
    maxParticles: 320,        // pooled glow/spark billboards (one draw call)
    vfxSmoke: 32,             // pooled soft smoke puffs (one draw call)
    vfxStreaks: 48,           // pooled tracer and beam streaks (one draw call)
    vfxDecals: 8,             // pooled ground scorch decals (one draw call)
    vfxRings: 16,             // pooled rings, telegraph discs, shockwaves (one draw call)
    vfxStructureSmoke: 2,     // damaged structures that smoke and burn at once
    // ---- render budget (V.2a): what is drawn, how detailed and how far
    propRadius: 2,           // chunks around the camera that scatter crystals, spires and obelisks
    structureLodDist: 80,    // m: structures farther than this draw as one merged vertex-coloured mesh
    trimDetail: 0.4,         // V.2e: structure trim and wear shader: 0 off, below 0.5 seams/dirt/edges only, 1 adds tone, patches, rust streaks
    kitDetail: 0,            // V.2e: 0 builds structures without small greeble parts and faction decals, 1 builds the full kit
    charLodDist: [10, 24],   // m: soldier model tier 0 -> 1 -> 2 (full, clustered, silhouette)
    charLodMin: 1,           // best tier a soldier may use (1 = never the full 40k-triangle mesh)
    charLodRes: [0, 72, 26], // vertex-clustering grid along the model's longest axis per tier (0 = original)
    rimLight: 0.4,           // V.4: fresnel rim on soldiers and bots, 0 off .. 1 strong (separates them from grass and sky)
    contactShadow: 'blob',   // V.4: 'blob' = one batched soft disc under every actor (presets without real shadows), 'none'
    actorFullRange: 16,      // m: Vey closer than this get the animated model ...
    actorFullMax: 4,         // ... at most this many (nearest first); the rest are batched impostors
    actorFarRange: 180,      // m: Vey and nests beyond this are not drawn (soldier view)
    actorFarCommander: 360,  // m: same in the commander's view
    shadowExtent: 45,        // m: half-size of the sun's shadow box
  }),
  medium: Object.freeze({
    name: 'medium',
    label: 'Medium',
    hint: 'Most laptops',
    pixelRatio: 1.25,
    antialias: true,
    shadows: true,
    shadowMapSize: 1024,
    shadowType: 'pcf',
    drawDistance: 330,
    terrainSegments: 32,
    exposure: 1,
    treeRadius: 440,
    treeLodDist: 20,
    treeCardDist: 54,
    forestTexture: 'full',
    bushRadius: 110,
    treeDensity: 1,
    treeShadows: true,
    pondStep: 3,
    pondRipple: 0.6,
    pondMarch: 14,
    pondReeds: 1,
    floraRadius: 46,
    floraDensity: 0.85,
    floraCommanderRadius: 0,
    cloudTexture: 'half',
    terrainDetail: 0.7,
    terrainShader: 'full',
    post: 'low',
    bloom: true,
    aa: 'fxaa',
    ao: 0.5,
    aoSamples: 8,
    shafts: 0,
    grain: 0.012,
    grassRings: [[13, 7000, 5, 1.3], [36, 9000, 5, 3]],
    ibl: true,
    cascades: 2,
    particles: 0.7,
    // ---- combat VFX (V.5): every cost of client/src/vfx.js is a field here
    vfxDensity: 0.8,          // share of burst and spark counts kept, 0..1
    vfxTrails: 1,             // 0 none, 1 short, 2 long: trail particles behind rockets, slashes, dashes
    maxParticles: 1100,       // pooled glow/spark billboards (one draw call)
    vfxSmoke: 96,             // pooled soft smoke puffs (one draw call)
    vfxStreaks: 64,           // pooled tracer and beam streaks (one draw call)
    vfxDecals: 24,            // pooled ground scorch decals (one draw call)
    vfxRings: 32,             // pooled rings, telegraph discs, shockwaves (one draw call)
    vfxStructureSmoke: 5,     // damaged structures that smoke and burn at once
    propRadius: 4,
    structureLodDist: 140,
    trimDetail: 0.75,
    kitDetail: 1,
    charLodDist: [14, 34],
    charLodMin: 0,
    charLodRes: [0, 90, 30],
    rimLight: 0.5,
    contactShadow: 'none',
    actorFullRange: 30,
    actorFullMax: 10,
    actorFarRange: 330,
    actorFarCommander: 700,
    shadowExtent: 55,
  }),
  high: Object.freeze({
    name: 'high',
    label: 'High',
    hint: 'Gaming PCs',
    pixelRatio: 2,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    shadowType: 'pcfsoft',
    drawDistance: 420,
    terrainSegments: 32,
    exposure: 1,
    treeRadius: 640,
    treeLodDist: 28,
    treeCardDist: 62,
    forestTexture: 'full',
    bushRadius: 190,
    treeDensity: 1,
    treeShadows: true,
    pondStep: 2.5,
    pondRipple: 1,
    pondMarch: 32,
    pondReeds: 1.5,
    floraRadius: 78,
    floraDensity: 1,
    floraCommanderRadius: 26,
    cloudTexture: 'full',
    terrainDetail: 1,
    terrainShader: 'full',
    post: 'high',
    bloom: true,
    aa: 'smaa',
    ao: 0.5,
    aoSamples: 16,
    shafts: 20,
    grain: 0.016,
    grassRings: [[16, 27000, 6, 1], [34, 30000, 6, 1.9], [62, 30000, 7, 3.4]],
    ibl: true,
    cascades: 3,
    particles: 1,
    // ---- combat VFX (V.5): every cost of client/src/vfx.js is a field here
    vfxDensity: 1,            // share of burst and spark counts kept, 0..1
    vfxTrails: 2,             // 0 none, 1 short, 2 long: trail particles behind rockets, slashes, dashes
    maxParticles: 2400,       // pooled glow/spark billboards (one draw call)
    vfxSmoke: 192,            // pooled soft smoke puffs (one draw call)
    vfxStreaks: 96,           // pooled tracer and beam streaks (one draw call)
    vfxDecals: 64,            // pooled ground scorch decals (one draw call)
    vfxRings: 48,             // pooled rings, telegraph discs, shockwaves (one draw call)
    vfxStructureSmoke: 10,    // damaged structures that smoke and burn at once
    propRadius: 8,
    structureLodDist: 220,
    trimDetail: 1,
    kitDetail: 1,
    charLodDist: [20, 46],
    charLodMin: 0,
    charLodRes: [0, 110, 36],
    rimLight: 0.6,
    contactShadow: 'none',
    actorFullRange: 44,
    actorFullMax: 18,
    actorFarRange: 420,
    actorFarCommander: 800,
    shadowExtent: 70,
  }),
});

for (const p of Object.values(PRESETS)) for (const v of Object.values(p)) if (Array.isArray(v)) Object.freeze(v);

export const QUALITY_NAMES = Object.freeze(['low', 'medium', 'high']);

/** Tunables for how presets map onto the scene (also data, not logic). */
export const QUALITY_TUNING = Object.freeze({
  fogReference: 420,     // m: the soldier fog end Game's fog values were tuned for (scaled by drawDistance)
  chunkMeters: 84,       // m of draw distance per terrain chunk of view radius (420 m → 5 chunks)
  minViewRadius: 2,      // chunks
  cameraFarMin: 1000,    // m: must stay beyond the sky dome (radius 900)
  cameraFarScale: 3,     // camera far = max(cameraFarMin, drawDistance × this)
  statsWindow: 60,       // frames in the rolling frame-time average
  shadowRadius: { basic: 1, pcf: 1, pcfsoft: 3 }, // PCF filter radius on the sun's shadow
});

// ---------------------------------------------------------------- state

let active = null;           // preset object
let detected = null;         // name of the detected default
let contextAntialias = null; // what the live WebGL context was created with
const listeners = new Set();

const storage = {
  get(k) { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  set(k, v) { try { globalThis.localStorage?.setItem(k, v); } catch { /* private mode */ } },
};

/** The active preset (Medium until initQuality() has run). */
export function getQuality() { return active || PRESETS.medium; }

/** Name of the preset detectQuality() picked on this device (null before initQuality()). */
export function detectedQuality() { return detected; }

/** Switch preset, persist the choice and notify listeners. Unknown names are ignored. */
export function setQuality(name, { persist = true } = {}) {
  const preset = PRESETS[name];
  if (!preset) return getQuality();
  if (persist) storage.set(STORAGE_KEY, name);
  if (preset === active) return active;
  const prev = active;
  active = preset;
  for (const fn of [...listeners]) {
    try { fn(preset, prev); } catch (e) { console.warn('quality listener failed', e); }
  }
  return preset;
}

/** Subscribe to preset changes: fn(preset, previous). Returns an unsubscribe function. */
export function onQualityChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ---------------------------------------------------------------- detection

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i;
const WEAK_GPU = /mali|adreno|powervr|videocore|apple gpu|intel\(r\) hd graphics( [2-5]\d{2,3})?\b|hd graphics [2-5]\d{2,3}|gma|uhd graphics 6\d\d|intel.*(celeron|pentium)/i;
const INTEGRATED = /intel|iris|uhd graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics|radeon r[4-7]/i;
const DISCRETE = /geforce|nvidia|rtx|gtx|quadro|radeon rx|radeon pro|arc a\d|apple m\d/i;

/** Reads what the browser tells us about the device; detectQuality() takes the same shape for tests. */
export function probeDevice() {
  const nav = globalThis.navigator || {};
  const ua = nav.userAgent || '';
  let renderer = '';
  try {
    const c = globalThis.document?.createElement('canvas');
    const gl = c?.getContext('webgl2') || c?.getContext('webgl');
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch { /* no WebGL: everything else will fail too */ }
  return {
    renderer,
    deviceMemory: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    mobile: nav.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(ua),
    chromeOS: /CrOS/.test(ua),
  };
}

/**
 * Heuristic default preset. `device` is { renderer, deviceMemory, hardwareConcurrency, mobile,
 * chromeOS } (from probeDevice() when omitted). Errs on the low side: a smooth Low beats a
 * stuttering High, and players can raise it.
 */
export function detectQuality(device = probeDevice()) {
  const gpu = String(device.renderer || '');
  const mem = Number(device.deviceMemory) || 0;        // GB, rounded down by the browser, capped at 8
  const cores = Number(device.hardwareConcurrency) || 0;

  if (SOFTWARE.test(gpu)) return 'low';
  if (device.mobile) return 'low';
  if ((mem && mem <= 2) || (cores && cores <= 2)) return 'low';
  if (WEAK_GPU.test(gpu)) return 'low';
  if (device.chromeOS && !DISCRETE.test(gpu)) return 'low';

  let tier = DISCRETE.test(gpu) ? 'high' : INTEGRATED.test(gpu) ? 'medium' : 'medium';
  if (tier === 'high' && ((mem && mem <= 4) || (cores && cores <= 4))) tier = 'medium';
  if (tier === 'medium' && mem && mem <= 4 && cores && cores <= 4) tier = 'low';
  return tier;
}

// ---------------------------------------------------------------- applying presets

/** Number of terrain chunks to keep in each direction for a preset. */
export function viewRadiusFor(preset = getQuality()) {
  return Math.max(QUALITY_TUNING.minViewRadius, Math.round(preset.drawDistance / QUALITY_TUNING.chunkMeters));
}

/** Camera far plane for a preset. */
export function cameraFarFor(preset = getQuality()) {
  return Math.max(QUALITY_TUNING.cameraFarMin, preset.drawDistance * QUALITY_TUNING.cameraFarScale);
}

// three r18x removed PCFSoftShadowMap: 'pcfsoft' is PCF with a wider filter radius (see applyToGame).
const SHADOW_TYPES = { basic: BasicShadowMap, pcf: PCFShadowMap, pcfsoft: PCFShadowMap };

/** Human-readable active renderer backend ('WebGPU' or 'WebGL2'). */
export function rendererBackend(renderer) {
  if (!renderer) return 'WebGL2';
  if (renderer.backend?.isWebGPUBackend) return 'WebGPU';
  if (renderer.backend?.isWebGLBackend) return 'WebGL2';
  return renderer.isWebGPURenderer ? 'WebGPU' : 'WebGL2';
}

/** Renderer options to create the renderer with (antialias can't change afterwards). */
export function rendererOptions(preset = getQuality()) {
  return { antialias: preset.antialias, ...(preset.name === 'low' ? {} : { powerPreference: 'high-performance' }) };   // WebGPU refuses unknown values, 'default' included: that sent Low to WebGL 2
}

let boundRenderer = null;

/** Pixel ratio and shadow map settings. Call again after a change (main.js does). */
export function applyToRenderer(renderer, preset = getQuality()) {
  boundRenderer = renderer;
  if (contextAntialias === null) {
    try {
      contextAntialias = !!(renderer.getContext?.()?.getContextAttributes?.()?.antialias ?? renderer.antialias ?? preset.antialias);
    } catch {
      contextAntialias = preset.antialias;
    }
  }
  const dpr = globalThis.devicePixelRatio || 1;
  const ratio = Math.min(dpr, preset.pixelRatio);
  if (renderer.getPixelRatio() !== ratio) {
    renderer.setPixelRatio(ratio);
    renderer.setSize(globalThis.innerWidth, globalThis.innerHeight);
  }
  renderer.toneMappingExposure = preset.exposure;
  const sm = renderer.shadowMap;
  const type = SHADOW_TYPES[preset.shadowType] ?? PCFShadowMap;
  if (sm && (sm.enabled !== preset.shadows || sm.type !== type)) {
    sm.enabled = preset.shadows;
    sm.type = type;
    sm.needsUpdate = true;
  }
}

/**
 * Applies the preset to a running Game: shadows and shadow map size on the sun, camera far
 * plane, fog distance (scaled from whatever Game sets for the current view) and terrain draw
 * distance. Call after each new Game and on every preset change (main.js does).
 */
export function applyToGame(game, preset = getQuality()) {
  if (!game || game.disposed) return;
  if (boundRenderer && game.renderer === boundRenderer) applyToRenderer(boundRenderer, preset);

  if (game.camera) {
    game.camera.far = cameraFarFor(preset);
    game.camera.updateProjectionMatrix();
  }

  if (game.lighting?.setQuality) {
    game.lighting.setQuality(preset, game.mode);
  } else if (game.sun) {
    const sun = game.sun;
    sun.castShadow = preset.shadows;
    if (sun.shadow) sun.shadow.radius = QUALITY_TUNING.shadowRadius[preset.shadowType] ?? 1;
    if (sun.shadow) {
      const e = preset.shadowExtent, c = sun.shadow.camera;
      if (c.right !== e) { Object.assign(c, { left: -e, right: e, top: e, bottom: -e }); c.updateProjectionMatrix(); }
    }
    if (sun.shadow && sun.shadow.mapSize.x !== preset.shadowMapSize) {
      sun.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }

  game.world?.setDetail?.({
    viewRadius: viewRadiusFor(preset), segments: preset.terrainSegments, propRadius: preset.propRadius, shadowExtent: preset.shadowExtent, terrainDetail: preset.terrainDetail,
    terrainShader: preset.terrainShader,
  });

  // Fog: Game changes fog per view (soldier vs commander). Keep its ratio, scale to the preset.
  const scene = game.scene;
  if (scene?.fog) {
    const st = scene.userData.qualityFog || (scene.userData.qualityFog = { baseNear: scene.fog.near, baseFar: scene.fog.far, near: NaN, far: NaN });
    st.scale = preset.drawDistance / QUALITY_TUNING.fogReference;
    const fit = () => {
      const f = scene.fog;
      if (!f) return;
      if (f.near !== st.near || f.far !== st.far) { st.baseNear = f.near; st.baseFar = f.far; } // Game set new values
      st.near = f.near = st.baseNear * st.scale;
      st.far = f.far = st.baseFar * st.scale;
    };
    fit();
    if (!st.hooked) {
      const prev = scene.onBeforeRender;
      scene.onBeforeRender = function (...a) { fit(); return prev.apply(this, a); };
      st.hooked = true;
    }
  }

  // Shadow on/off and shadow type change the shader programs: recompile what's in the scene.
  const key = `${preset.shadows}|${preset.shadowType}`;
  if (scene && scene.userData.qualityShaderKey !== undefined && scene.userData.qualityShaderKey !== key) {
    scene.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) m.needsUpdate = true;
    });
  }
  if (scene) scene.userData.qualityShaderKey = key;
}

/** True when the preset wants a different antialias setting than the live context has. */
export function needsReload(preset = getQuality()) {
  return contextAntialias !== null && contextAntialias !== preset.antialias;
}

// ---------------------------------------------------------------- frame stats and the F3 overlay

const times = [];
let lastFrame = 0, sum = 0, worst = 0;

function sample(now) {
  if (lastFrame) {
    const ms = Math.min(now - lastFrame, 1000);
    times.push(ms);
    sum += ms;
    if (times.length > QUALITY_TUNING.statsWindow) sum -= times.shift();
  }
  lastFrame = now;
}

/** Rolling average over the last statsWindow frames: { fps, ms, worst } (worst = slowest frame in the window). */
export function frameStats() {
  if (!times.length) return { fps: 0, ms: 0, worst: 0 };
  const ms = sum / times.length;
  worst = Math.max(...times);
  return { fps: 1000 / ms, ms, worst };
}

/** Clears the rolling window (e.g. after a preset switch, to measure cleanly). */
export function resetFrameStats() { times.length = 0; sum = 0; lastFrame = 0; }

let overlay = null, overlayT = 0;

function overlayVisible() { return !!overlay && !overlay.hidden; }

export function toggleOverlay(show = !overlayVisible()) {
  if (!overlay) return;
  overlay.hidden = !show;
  storage.set(OVERLAY_KEY, show ? '1' : '0');
}

function drawOverlay(now) {
  if (!overlayVisible() || now - overlayT < 250) return;
  overlayT = now;
  const s = frameStats();
  const q = getQuality();
  const rInfo = boundRenderer?.info?.render;
  const info = boundRenderer?.info?.lastFrame
    ? { calls: boundRenderer.info.lastFrame.calls, triangles: boundRenderer.info.lastFrame.triangles }
    : (rInfo ? { calls: rInfo.calls ?? rInfo.drawCalls ?? 0, triangles: rInfo.triangles ?? 0 } : null);
  const backend = rendererBackend(boundRenderer);
  const lines = [
    `${s.fps.toFixed(0).padStart(3)} fps  ${s.ms.toFixed(1)} ms  (worst ${s.worst.toFixed(1)})`,
    `${q.label} · ${backend}${needsReload() ? ' (reload for AA)' : ''} · ${(boundRenderer?.getPixelRatio?.() ?? 1).toFixed(2)}x`,
  ];
  if (info) lines.push(`${info.calls} calls · ${(info.triangles / 1000).toFixed(0)}k tris`);
  overlay.textContent = lines.join('\n');
  overlay.classList.toggle('slow', s.ms > 33.4);
  overlay.classList.toggle('ok', s.ms <= 17.5);
}

let initDone = false;

/**
 * Loads the saved preset, or detects one on first run (the detected value isn't saved, so a
 * better heuristic later still applies until the player picks). Installs the F3 overlay and the
 * frame-time sampler. Safe to call more than once.
 */
export function initQuality() {
  if (initDone) return getQuality();
  initDone = true;
  const saved = storage.get(STORAGE_KEY);
  try { detected = detectQuality(); } catch { detected = 'medium'; }
  setQuality(PRESETS[saved] ? saved : detected, { persist: false });

  const doc = globalThis.document;
  if (doc) {
    overlay = doc.createElement('pre');
    overlay.id = 'quality-overlay';
    overlay.hidden = storage.get(OVERLAY_KEY) !== '1';
    doc.body.append(overlay);
    globalThis.addEventListener('keydown', (e) => {
      if (e.code !== 'F3' || e.repeat) return;
      e.preventDefault(); // browsers bind F3 to find-next
      toggleOverlay();
    }, true);
    const loop = (now) => { sample(now); drawOverlay(now); globalThis.requestAnimationFrame(loop); };
    globalThis.requestAnimationFrame(loop);
  }
  return getQuality();
}

// ---------------------------------------------------------------- title-screen selector

/**
 * Builds the Graphics selector and inserts it into `parent` (the menu's option grid). Returns
 * the element. Uses the menu's .opts/.opt button style.
 */
export function mountQualitySelector(parent) {
  const doc = globalThis.document;
  const wrap = doc.createElement('div');
  wrap.className = 'quality-pick';
  const h = doc.createElement('h4');
  const box = doc.createElement('div');
  box.className = 'opts';
  const note = doc.createElement('p');
  note.className = 'quality-note';
  wrap.append(h, box, note);

  const render = () => {
    const q = getQuality();
    h.textContent = 'Graphics ';
    const small = doc.createElement('span');
    small.textContent = detected ? `(auto: ${PRESETS[detected].label}) · F3 frame time` : '· F3 frame time';
    h.append(small);
    box.replaceChildren(...QUALITY_NAMES.map((name) => {
      const p = PRESETS[name];
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = `opt ${q === p ? 'on' : ''}`;
      b.dataset.quality = name;
      const t = doc.createElement('b'); t.textContent = p.label;
      const s = doc.createElement('span'); s.textContent = p.hint;
      b.append(t, s);
      b.onclick = () => setQuality(name);
      return b;
    }));
    note.replaceChildren();
    if (needsReload()) {
      note.append('Anti-aliasing changes on reload. ');
      const a = doc.createElement('a');
      a.href = '#';
      a.textContent = 'Reload now';
      a.onclick = (e) => { e.preventDefault(); globalThis.location.reload(); };
      note.append(a);
    } else {
      note.textContent = 'Applies at once (anti-aliasing after a reload).';
    }
  };
  render();
  onQualityChange(render);
  parent.append(wrap);
  return wrap;
}
