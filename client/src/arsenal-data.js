// The weapons' look (arsenal.js): paint per faction, what each gear tier adds, and where each weapon sits in the first-person view. Data only.
// The models, and the points where hands, shoulder and muzzle go, come from tools/weapons (client/public/models/arsenal.sfm), in metres:
// barrel or blade along -Z, up +Y, the middle of the grip at the origin.

export const ARSENAL_URL = '/models/arsenal.sfm';

/** Paint per faction and class: colour, roughness, metalness. `bare`: metal under worn paint; `wear`, `dirt` 0..1; `glow` light strength at tier 1. */
export const WEAPON_PAINT = {
  aurex: {
    paint: ['#c9cfd6', 0.40, 0.10], second: ['#2b3542', 0.48, 0.25], metal: ['#30343a', 0.38, 0.85], steel: ['#a9b2bb', 0.24, 0.95], trim: ['#c1933f', 0.28, 0.95],
    grip: ['#17191c', 0.82, 0], glow: ['#1fb4f0', 0.4, 0], glass: ['#0c2430', 0.06, 0.4], bare: '#8b929a', wear: 0.55, dirt: 0.35,
  },
  unbound: {
    paint: ['#54645a', 0.58, 0.20], second: ['#7c3f22', 0.62, 0.25], metal: ['#2c2825', 0.46, 0.80], steel: ['#93887c', 0.34, 0.90], trim: ['#a8743c', 0.40, 0.90],
    grip: ['#2a1c14', 0.90, 0], glow: ['#ff5a14', 0.4, 0], glass: ['#2a0f05', 0.08, 0.4], bare: '#85796c', wear: 1.0, dirt: 0.75,
  },
};
/** Light strength of the lit parts, per gear tier. */
export const TIER_GLOW = { 1: 0.9, 2: 1.2, 3: 1.6, 4: 2.1, 5: 2.8 };

/** First-person placement by `kind` of hold, with changes per weapon: `pos` metres from the eye (right, up, back), `rot` radians, `scale`. */
export const VIEW = {
  rifle: { pos: [0.130, -0.150, -0.350], rot: [0.02, 0.05, 0], scale: 0.86 },
  pistol: { pos: [0.075, -0.135, -0.440], rot: [0.02, 0.04, 0], scale: 0.95 },
  heavy: { pos: [0.200, -0.205, -0.260], rot: [0.02, 0.05, 0], scale: 0.80 },
  blade: { pos: [0.210, -0.195, -0.460], rot: [0.75, 0.30, -0.25], scale: 0.90 },
  maul: { pos: [0.190, -0.215, -0.430], rot: [0.85, 0.45, -0.20], scale: 0.85 },
  ram: { pos: [0.165, -0.280, -0.430], rot: [0.18, 0.08, 0], scale: 0.80 },
  throw: { pos: [0.150, -0.145, -0.420], rot: [0, 0, 0], scale: 0.95 },
};
/** The first-person arms hang from here (metres from the eye; right side, the left is mirrored) and the elbows point this way. */
export const VIEW_ARMS = { shoulder: [0.17, -0.27, 0.06], elbow: [0.65, -0.75, 0.15] };

/** The same while fighting; the forearm's direction then comes from the move (blade-moves-data.js). */
export const VIEW_BLADE_ARMS = { shoulder: [0.34, -0.12, 0.02], elbow: [0.60, -0.70, 0.10] };

/**
 * How a soldier carries each kind, in the soldier's own axes (x left, y up, z forward; metres on a 1.8 m body). `butt`: where the stock sits,
 * measured from the point `along` the line collarbone to shoulder; `ready`: position from the chest, muzzle direction and up when running; `at`: position
 * from the chest when aimed, for weapons without a stock; `blade`: how far the chest turns side-on; `cheek`: the head's lean to the sights.
 */
export const CARRY = {
  rifle: { along: 0.74, butt: [0, 0.005, 0.105], ready: { pos: [-0.115, -0.170, 0.250], dir: [0.80, -0.42, 0.42], up: [0.25, 0.85, 0.45] }, blade: 0.62, cheek: [0.16, 0.20] },
  heavy: { along: 0.86, butt: [0, 0.085, 0.19], ready: { pos: [-0.170, -0.020, 0.230], dir: [0.18, 0.30, 0.94], up: [0, 1, -0.3] }, blade: 0.40, cheek: [0.0, 0.05] },
  pistol: { at: [-0.035, 0.125, 0.560], ready: { pos: [-0.090, -0.180, 0.340], dir: [0.30, -0.28, 0.92], up: [0, 0.85, 0.5] }, blade: 0.18, cheek: [0.05, 0.03] },
  maul: { at: [-0.160, -0.090, 0.330], dir: [-0.42, 0.85, 0.30], up: [0.1, -0.35, 0.93], ready: { pos: [-0.180, -0.170, 0.290], dir: [-0.62, 0.62, 0.48], up: [0.1, -0.5, 0.86] }, blade: 0.25, cheek: [0, 0] },
  ram: { at: [-0.230, -0.250, 0.130], ready: { pos: [-0.200, -0.260, 0.120], dir: [0.42, 0.10, 0.90], up: [0, 1, 0] }, blade: 0.45, cheek: [0.05, 0], thrust: 0.42 },
};
export const CARRY_MOVE = {
  readyAt: { jog: 0.42, sprint: 1 },   // how far the weapon comes down at these gaits (0 aimed, 1 carried)
  afterShot: 1.4,                      // s: stays up this long after a shot
  withChest: 0.4,                      // how much of the chest's turn and lean a carried weapon follows
  rate: 7,                             // 1/s, how fast it moves between the two
  bob: [0.016, 0.014, 0.010],          // m, sway with the step: sideways, up, forward (carried)
  roll: 0.07,                          // rad
  elbowR: [-0.75, -1, -0.35], elbowL: [0.55, -1, 0.05],   // where the elbows point
};
/** Lead (extra time in the stance pose) of the arms of a soldier with a blade: `idle` standing, `run` moving; right (blade) and left arm. The rest is the running swing. */
export const BLADE_ARMS = { right: { idle: 1, run: 0.45 }, left: { idle: 1, run: 0.05 } };
/** The ram's blow along its own axis, share of `thrust` at these points of the swing: [time, push]. */
export const RAM_BLOW = [[0, 0], [0.38, -0.55], [0.52, 1], [0.66, 0.85], [1, 0]];
/** Weapon size on the soldier and holds of the plain built-in weapons (metres, weapon axes). */
export const WEAPON_SIZE = 1.06;
const FIST_HOLD = { p: [0.012, -0.03, 0], along: [0, -0.42, -1], palm: [-1, 0, -0.1] }, UNDER = { p: [0.02, -0.03, -0.24], along: [0.6, 0.1, -0.8], palm: [0, 1, 0] }, SWORD = { p: [0.012, 0, 0], along: [0, -1, -0.3], palm: [-1, 0, 0] };
export const PLAIN_HOLDS = {
  rifle: { kind: 'rifle', right: FIST_HOLD, left: UNDER, stock: [0, 0, 0.2] }, heavy: { kind: 'heavy', right: FIST_HOLD, left: UNDER, stock: [0, 0, 0.15] }, pistol: { kind: 'pistol', right: FIST_HOLD },
  blade: { kind: 'blade', right: SWORD }, maul: { kind: 'blade', right: SWORD }, ram: { kind: 'blade', right: SWORD }, throw: { kind: 'throw', right: { p: [0.03, 0, 0], along: [0, 0.1, -1], palm: [-1, 0, 0] } },
};
export const KIND_OF = { pistol: 'pistol', mender: 'pistol', grenade: 'throw', blade: 'blade', arcblade: 'blade', breaker: 'maul', ram: 'ram', launcher: 'heavy' };   // else 'rifle'

/** Half the thickness (m) of the handle a fist closes round, by kind of weapon. */
export const HANDLE = { blade: 0.0125, maul: 0.0175 };
/** Where a fist sits on such a handle against the fitted open grip (m): [deeper into the palm, further back from the guard]. */
export const FIST_SEAT = { blade: [0.009, 0], arcblade: [0.009, 0.018], breaker: [0.009, 0] };

/** How far the fingers close per hold (radians per joint, first to last) and the thumb. */
export const FIST = { fingers: [0.95, 1.15, 0.7], thumb: [0.25, 0.35, 0.45] };
export const CUP = { fingers: [0.55, 0.85, 0.55], thumb: [0.1, 0.2, 0.2] };

/** Two hands on a pistol: the right closed round the grip, the left wrapped over its fingers; thumbs forward. */
export const GRIP = { fingers: [0.80, 1.00, 0.75], thumb: [0.10, 0.20, 0.20], drop: 0.75 };
export const WRAP = { fingers: [0.70, 0.95, 0.70], thumb: [0.05, 0.15, 0.15], drop: 0.30 };
/** The finger pose of a hand on a weapon of `kind`; `under`: the palm carries the weapon from below. */
export const curlFor = (kind, side, under) => (kind === 'pistol' ? (side === 'left' ? WRAP : GRIP) : side === 'left' && under && kind === 'rifle' ? CUP : FIST);

/** Tier clamped to 1..5 (anything else is tier 1). */
export function clampTier(tier) { const t = Math.floor(Number(tier)); return t >= 1 ? Math.min(5, t) : 1; }
/** True when `?procgun` is in a query string (the plain built-in weapons). */
export function procGunRequested(search) { return /(^|[?&])procgun(=|&|$)/.test(search || ''); }
/**
 * Gear tier shown on the weapon in hand: the highest tier among the equipped weapon mods that fit `weapon`.
 * `items` = [{ base, tier }], `getBase(id)` = the item catalog lookup (shared/game/items.js); 1 when no mod fits.
 */
export function weaponTier(items, weapon, getBase) {
  let tier = 1;
  for (const it of items || []) {
    const b = it && getBase(it.base);
    if (b && b.kind === 'mod' && b.fits === weapon) tier = Math.max(tier, clampTier(it.tier));
  }
  return tier;
}
