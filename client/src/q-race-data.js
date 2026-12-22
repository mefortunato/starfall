// How each race reads: which body, skin, hair and helm its soldiers get. Data only (no three.js) so tests can read it under Node.
//
//   Q_RACE_LOOK    per race: body mix (male / female), skin pool and tone, hair pools and tints, helm choices, skin glow
//   pickLook       the seeded pick: the same player id always gets the same body, skin, hair, brow tint and helm
//
// Proportions are in the bodies themselves (tools/characters/soldiers/bodies.py). Hitboxes (shared/races.js) are not touched: every body is
// scaled to `race.height`.

import { mulberry32 } from '../../shared/terrain.js';

// Weighted lists are [[value, weight], ...]; a plain entry has weight 1.
const W = (list) => list.map((v) => (Array.isArray(v) ? v : [v, 1]));

export const Q_RACE_LOOK = {
  terran: {
    female: 0.42,
    skins: W([['light', 3], ['dark', 2]]),
    skinTint: null,                                   // multiplies the skin texture (hex) or null
    hair: { male: W(['short', 'crop', 'side']), female: W(['tail', 'bob', 'braid', 'crop']) },
    hairTints: ['#4a3526', '#2a2018', '#8a6a3a', '#6a3a22', '#b49a6a', '#1c1814'],
    helm: W([['closed', 3], ['open', 2]]),            // open: a circlet, hair and face show
    skinGlow: null,
  },
  graven: {
    female: 0.12,
    skins: W([['dark', 1]]),
    skinTint: '#b9aea8',                              // ashen, rough
    hair: { male: W([['none', 2], 'crop']), female: W(['crop', 'none']) },
    hairTints: ['#1c1814', '#2a2622', '#463c36', '#6a6460'],
    helm: W([['brute', 4], ['bruteOpen', 1]]),
    skinGlow: null,
  },
  lumen: {
    female: 0.5,
    skins: W([['light', 1]]),
    skinTint: '#e3ecff',                              // pale, cool
    hair: { male: W(['side', 'none']), female: W(['bob', 'tail']) },
    hairTints: ['#e8eef6', '#b9c8dc', '#8fb6c9', '#d8d2e8', '#7a8aa8'],
    helm: W([['node', 3], ['nodeClosed', 1]]),        // temple nodes: implants showing
    skinGlow: { intensity: 0.35 },                    // a faint glow in the skin, in the faction's light colour
  },
  kestrel: {
    female: 0.5,
    skins: W([['light', 1], ['dark', 1]]),
    skinTint: '#e6c4a4',                              // sun-browned
    hair: { male: W(['crop', 'short']), female: W(['tail', 'braid']) },
    hairTints: ['#a04a22', '#d08a32', '#2a2018', '#c9c0b0', '#7a2a2a'],
    helm: W([['scout', 3], ['scoutOpen', 2]]),
    skinGlow: null,
  },
};

// What the picker may force for your own soldier (starfall.qbody / starfall.qhelm): 'auto' follows the seeded pick.
export const Q_BODY_CHOICES = ['auto', 'male', 'female'];
export const Q_HELM_CHOICES = ['auto', 'open', 'closed'];

// Faction accent lights: Lumen skin glow and suit lines. Aurex: cyan and gold. The Unbound: ember and rust.
export const Q_ACCENT = {
  aurex: { light: '#6fe3ff', gold: '#ffcf5a' },
  unbound: { light: '#ff8a3a', gold: '#d9742c' },
};

// ---------------------------------------------------------------- helms
// The helm choices of each race (shared/game/look-data.js has the same ids). `open`: the face and hair show (the open headset, or a family's own open helm).
export const Q_HELMS = {
  closed: { open: false }, open: { open: true },
  brute: { open: false }, bruteOpen: { open: true },
  node: { open: true }, nodeClosed: { open: false },
  scout: { open: false }, scoutOpen: { open: true },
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
  return { race: raceId, body, skin, hair: body === 'female' ? hairF : hairM, hairTint, helm, open: Q_HELMS[helm].open, tint: R.skinTint, glow: R.skinGlow };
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
