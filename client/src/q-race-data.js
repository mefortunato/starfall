// Track Q.4: how each race and faction reads on the Quaternius body. Data only (no three.js) so tests can read it under Node.
//
//   Q_RACE_LOOK    per race: body mix (male / female), skin pool and tone, hair pools and tints, helm variants, skin glow, armour style
//   Q_ARMOUR_STYLES   per armour style: which parts of Q_ARMOUR (q-character-data.js) are dropped, changed or added
//   Q_HELMS        the helm variants q-armour.js knows how to build
//   Q_ARMS         the first-person arms of each style (sleeve, bracer / gauntlet, hand; q-arms.js)
//   pickLook       the seeded pick: the same player id always gets the same body, skin, hair, brow tint and helm
//
// Race proportions (bone scales) are Q_RACE_SHAPE in q-character-data.js. Hitboxes (shared/races.js) are not touched: the body is
// still scaled to `race.height` whatever the proportions, so a Kestrel with longer legs has a shorter trunk, not a taller body.

import { mulberry32 } from '../../shared/terrain.js';

// Weighted lists are [[value, weight], ...]; a plain entry has weight 1.
const W = (list) => list.map((v) => (Array.isArray(v) ? v : [v, 1]));

export const Q_RACE_LOOK = {
  terran: {
    style: 'standard',
    female: 0.42,
    skins: W([['light', 3], ['dark', 2]]),
    skinTint: null,                                   // multiplies the skin texture (hex) or null
    hair: { male: W(['buzzed', 'parted', ['beard', 0.6]]), female: W(['buzzedFemale', 'long', 'buns']) },
    hairTints: ['#4a3526', '#2a2018', '#8a6a3a', '#6a3a22', '#b49a6a', '#1c1814'],
    helm: W([['closed', 3], ['open', 2]]),            // open: a circlet, hair and face show
    skinGlow: null,
  },
  graven: {
    style: 'heavy',
    female: 0.12,
    skins: W([['dark', 1]]),
    skinTint: '#a48f84',                              // ashen, rough
    hair: { male: W(['buzzed', ['beard', 1.5], 'parted']), female: W(['buzzedFemale']) },
    hairTints: ['#1c1814', '#2a2622', '#463c36', '#6a6460'],
    helm: W([['brute', 4], ['bruteOpen', 1]]),
    skinGlow: null,
  },
  lumen: {
    style: 'light',
    female: 0.5,
    skins: W([['light', 1]]),
    skinTint: '#e3ecff',                              // pale, cool
    hair: { male: W(['parted', 'buzzed']), female: W(['long', 'buns', 'buzzedFemale']) },
    hairTints: ['#e8eef6', '#b9c8dc', '#8fb6c9', '#d8d2e8', '#7a8aa8'],
    helm: W([['node', 3], ['nodeClosed', 1]]),        // temple nodes: implants showing
    skinGlow: { intensity: 0.35 },                    // a faint glow in the skin, in the faction's light colour
  },
  kestrel: {
    style: 'scout',
    female: 0.5,
    skins: W([['light', 1], ['dark', 1]]),
    skinTint: '#e6c4a4',                              // sun-browned
    hair: { male: W(['buzzed', 'parted']), female: W(['buzzedFemale', 'long', 'buns']) },
    hairTints: ['#a04a22', '#d08a32', '#2a2018', '#c9c0b0', '#7a2a2a'],
    helm: W([['scout', 3], ['scoutOpen', 2]]),
    skinGlow: null,
  },
};

/** What the skin textures look like as one flat colour (first-person hands have no texture): light / dark. */
export const Q_SKIN_RGB = { light: '#d9ab8e', dark: '#6e4631' };

// What the picker may force for your own soldier (starfall.qbody / starfall.qhelm): 'auto' follows the seeded pick.
export const Q_BODY_CHOICES = ['auto', 'male', 'female'];
export const Q_HELM_CHOICES = ['auto', 'open', 'closed'];

// Faction accent lights: Lumen skin glow and suit lines. Aurex: cyan and gold. The Unbound: ember and rust.
export const Q_ACCENT = {
  aurex: { light: '#6fe3ff', gold: '#ffcf5a' },
  unbound: { light: '#ff8a3a', gold: '#d9742c' },
};

// ---------------------------------------------------------------- armour styles
// `skip` ids of Q_ARMOUR that this style does not wear; `over` field overrides per id; `add` extra parts (kinds known to q-armour.js).
// Knobs read by the builders: fin { len, from, to, w }, gauntlet { size }, pauldron { size, layers, spikes }, chest { thick, back, core }, belt { h }, knee { size, spike }, boot { size, light }.
export const Q_ARMOUR_STYLES = {
  standard: { skip: [], over: {}, add: [] },
  heavy: {   // Graven: bulk plates
    skip: [],
    over: {
      pauldronL: { size: 0.82, layers: 3, spikes: 3 }, pauldronR: { size: 0.82, layers: 3, spikes: 3 },   // Q.4b: was 1.16 (-29%): heavy but inside the hitbox width
      chest: { thick: 2.0 }, belly: { h: 0.12 },
      upperarmL: { pad: 0.03, r: 1.08 }, upperarmR: { pad: 0.03, r: 1.08 },
      bracerL: { from: 0.12, pad: 0.036, r: 1.1 }, bracerR: { from: 0.12, pad: 0.036, r: 1.1 },
      thighL: { from: 0.06, to: 0.9, pad: 0.03, r: 1.06 }, thighR: { from: 0.06, to: 0.9, pad: 0.03, r: 1.06 },
      kneeL: { size: 1.45, spike: true }, kneeR: { size: 1.45, spike: true },
      greaveL: { pad: 0.032, r: 1.08 }, greaveR: { pad: 0.032, r: 1.08 },
      bootL: { size: 1.12 }, bootR: { size: 1.12 },
      collar: { h: 0.1 },
    },
    add: [
      { id: 'gorget', kind: 'gorget', bone: 'spine_03', names: ['spine_03', 'clavicle_l', 'clavicle_r'] },
      { id: 'fistL', kind: 'gauntlet', bone: 'hand_l', size: 0.8 }, { id: 'fistR', kind: 'gauntlet', bone: 'hand_r', size: 0.8 },
    ],
  },
  light: {   // Lumen: lighter plates, glowing suit lines
    skip: ['pack', 'thighL', 'thighR', 'kneeL', 'kneeR', 'upperarmL', 'upperarmR'],
    over: {
      pauldronL: { size: 0.72, layers: 1 }, pauldronR: { size: 0.72, layers: 1 },
      chest: { thick: 0.6, back: false },
      bracerL: { from: 0.45, pad: 0.008, r: 0.98 }, bracerR: { from: 0.45, pad: 0.008, r: 0.98 },
      greaveL: { from: 0.4, to: 0.86, pad: 0.008, r: 0.98 }, greaveR: { from: 0.4, to: 0.86, pad: 0.008, r: 0.98 },
      bootL: { light: true }, bootR: { light: true },
      belly: { h: 0.07 },
    },
    add: [
      { id: 'spire', kind: 'spire', bone: 'spine_03', names: ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'], from: 'spine_01', to: 'clavicle_l' },
      { id: 'linesThighL', kind: 'lines', bone: 'thigh_l', child: 'calf_l', from: 0.1, to: 0.9, side: 1 }, { id: 'linesThighR', kind: 'lines', bone: 'thigh_r', child: 'calf_r', from: 0.1, to: 0.9, side: -1 },
      { id: 'linesShinL', kind: 'lines', bone: 'calf_l', child: 'foot_l', from: 0.05, to: 0.4, side: 1 }, { id: 'linesShinR', kind: 'lines', bone: 'calf_r', child: 'foot_r', from: 0.05, to: 0.4, side: -1 },
      { id: 'linesArmL', kind: 'lines', bone: 'upperarm_l', child: 'lowerarm_l', from: 0.1, to: 0.95, side: 1 }, { id: 'linesArmR', kind: 'lines', bone: 'upperarm_r', child: 'lowerarm_r', from: 0.1, to: 0.95, side: -1 },
    ],
  },
  scout: {   // Kestrel: minimal plates, blade fins
    skip: ['pack', 'thighL', 'thighR', 'kneeL', 'kneeR', 'upperarmL', 'upperarmR', 'belly'],
    over: {
      pauldronL: { size: 0.62, layers: 1 }, pauldronR: { size: 0.62, layers: 1 },
      chest: { thick: 0.55, back: false, core: false },
      bracerL: { from: 0.5, pad: 0.008, r: 0.98 }, bracerR: { from: 0.5, pad: 0.008, r: 0.98 },
      greaveL: { from: 0.45, to: 0.9, pad: 0.008, r: 0.98 }, greaveR: { from: 0.45, to: 0.9, pad: 0.008, r: 0.98 },
      bootL: { light: true }, bootR: { light: true },
    },
    add: [
      { id: 'finArmL', kind: 'fin', bone: 'lowerarm_l', child: 'hand_l', side: 1, len: 0.3, from: 0.4, to: 0.85 }, { id: 'finArmR', kind: 'fin', bone: 'lowerarm_r', child: 'hand_r', side: -1, len: 0.3, from: 0.4, to: 0.85 },
      { id: 'finLegL', kind: 'fin', bone: 'calf_l', child: 'foot_l', side: 1, len: 0.26, from: 0.35, to: 0.85 }, { id: 'finLegR', kind: 'fin', bone: 'calf_r', child: 'foot_r', side: -1, len: 0.26, from: 0.35, to: 0.85 },
      { id: 'sash', kind: 'sash', bone: 'spine_01', names: ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r'], at: 'spine_01' },
    ],
  },
};

// ---------------------------------------------------------------- helms
// `open`: no shell over the face, a circlet leaves the hair and face visible; `crest`: 'ridge' | 'fin' | none; `jaw` and `visor` the closed
// face parts; `brute` heavy brow (and `tusks`); `nodes` glowing temple implants; `gem` a forehead light; `goggles` an eye band pushed up.
export const Q_HELMS = {
  closed: { open: false, visor: true, jaw: true, crest: 'ridge' },
  open: { open: true, ear: true, crest: null },
  brute: { open: false, visor: true, jaw: true, crest: null, brute: true, tusks: true },
  bruteOpen: { open: true, ear: true, crest: null, brute: true },
  node: { open: true, ear: true, nodes: true, crest: null, gem: true },
  nodeClosed: { open: false, visor: true, jaw: true, crest: null, nodes: true },
  scout: { open: false, visor: true, jaw: false, crest: 'fin', wide: true },
  scoutOpen: { open: true, ear: false, crest: 'fin', goggles: true },
};

// ---------------------------------------------------------------- first-person arms
// Sleeve radius, bracer radius and length (view-model units), hand size, extras. Per armour style.
export const Q_ARMS = {
  standard: { sleeve: 0.075, bracer: 0.095, bracerLen: 0.34, hand: 1.0, knuckle: false, fin: false, lines: false },
  heavy: { sleeve: 0.1, bracer: 0.135, bracerLen: 0.42, hand: 1.18, knuckle: true, fin: false, lines: false },
  light: { sleeve: 0.06, bracer: 0.072, bracerLen: 0.26, hand: 0.94, knuckle: false, fin: false, lines: true },
  scout: { sleeve: 0.062, bracer: 0.074, bracerLen: 0.24, hand: 0.92, knuckle: false, fin: true, lines: false },
};

// ---------------------------------------------------------------- the seeded pick

/** A uint32 from a player id (number or string). */
export function hashSeed(seed) {
  const s = String(seed ?? '0');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function pickW(rnd, list) {
  let total = 0;
  for (const [, w] of list) total += w;
  let r = rnd() * total;
  for (const [v, w] of list) { r -= w; if (r <= 0) return v; }
  return list[list.length - 1][0];
}

/**
 * The look of one soldier: { race, body, skin, hair, hairTint, helm, open, tint, glow, style }. `seed` is the player id, so the same player
 * always looks the same (bots included). `prefs` may force `body` ('male' | 'female') and `helm` ('open' | 'closed') for your own soldier.
 */
export function pickLook(raceId, seed, prefs = {}) {
  const R = Q_RACE_LOOK[raceId] || Q_RACE_LOOK.terran;
  const rnd = mulberry32(hashSeed(`${raceId}:${seed}`));
  const female = rnd() < R.female;
  const skin = pickW(rnd, R.skins);
  const hairM = pickW(rnd, R.hair.male), hairF = pickW(rnd, R.hair.female);
  const hairTint = R.hairTints[Math.floor(rnd() * R.hairTints.length)];
  let helm = pickW(rnd, R.helm);
  const body = prefs.body === 'male' || prefs.body === 'female' ? prefs.body : female ? 'female' : 'male';
  if (prefs.helmId && R.helm.some(([v]) => v === prefs.helmId)) helm = prefs.helmId;   // Q.4b: an exact helm id the player chose (validated by the match)
  else if (prefs.helm === 'open' || prefs.helm === 'closed') {
    const want = prefs.helm === 'open';
    if (Q_HELMS[helm].open !== want) helm = R.helm.map(([v]) => v).find((k) => Q_HELMS[k].open === want) || helm;
  }
  return { race: raceId, body, skin, hair: body === 'female' ? hairF : hairM, hairTint, helm, open: Q_HELMS[helm].open, tint: R.skinTint, glow: R.skinGlow, style: R.style };
}

/**
 * Q.4b: the `look` a client sends with `join` ({ body: 'm' | 'f', helm: helm id }, a field left out when the choice is 'auto'), or undefined
 * when nothing is forced. The match checks it against shared/game/look-data.js.
 */
export function joinLook(raceId, prefs = {}) {
  const R = Q_RACE_LOOK[raceId] || Q_RACE_LOOK.terran;
  const look = {};
  if (prefs.body === 'male') look.body = 'm'; else if (prefs.body === 'female') look.body = 'f';
  if (prefs.helm === 'open' || prefs.helm === 'closed') {
    const h = R.helm.map(([v]) => v).find((k) => Q_HELMS[k].open === (prefs.helm === 'open'));
    if (h) look.helm = h;
  }
  return Object.keys(look).length ? look : undefined;
}

/** Q.4b: the roster's `look` ({ body?: 'm' | 'f', helm?: id }) as pickLook prefs; null for none. */
export function lookPrefs(look) {
  if (!look) return null;
  return { body: look.body === 'm' ? 'male' : look.body === 'f' ? 'female' : 'auto', helmId: look.helm };
}
