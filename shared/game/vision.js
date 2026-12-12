// Pure rules of vision and the Scout Beacon (B.1, DESIGN §17.13). No match state here: the system (systems/vision.js), the
// bots and the client call the same functions with plain data. Numbers: vision-data.js. Deterministic (no randomness at all).

import { VISION as V, SCOUT as S } from './vision-data.js';
import { STRUCTURES } from './data.js';

/** Metres a structure of `type` sees around itself. */
export function structureRadius(type, VV = V) {
  const def = STRUCTURES[type];
  if (!def) return 0;
  if (type === 'stronghold') return VV.radius.stronghold;
  if (type === 'beacon') return VV.radius.relay;
  if (def.turret) return Math.max(VV.radius.structure, def.turret.range + VV.radius.turretMargin);
  return VV.radius.structure;
}

/**
 * A team's vision sources as [{ x, z, r }] from plain lists: soldiers [{ pos }] (living only), structures [{ x, z, type }],
 * beacons [{ pos | x, z }], pets [{ pos }]. Turret range changes (systems) can be passed as turretRange(s).
 */
export function sourcesOf({ soldiers = [], structures = [], beacons = [], pets = [] } = {}, { VV = V, SS = S, turretRange = null } = {}) {
  const out = [];
  for (const q of soldiers) out.push({ x: q.pos.x, z: q.pos.z, r: VV.radius.soldier });
  for (const s of structures) {
    let r = structureRadius(s.type, VV);
    if (turretRange && STRUCTURES[s.type]?.turret) r = Math.max(r, turretRange(s) + VV.radius.turretMargin);
    out.push({ x: s.x, z: s.z, r });
  }
  for (const b of beacons) out.push({ x: b.pos?.x ?? b.x, z: b.pos?.z ?? b.z, r: SS.reveal });
  for (const e of pets) out.push({ x: e.pos.x, z: e.pos.z, r: VV.radius.pet });
  return out;
}

/** Is (x, z) within any source's radius (plus `pad`, e.g. a structure's own radius)? */
export function pointVisible(sources, x, z, pad = 0) {
  for (let i = 0; i < sources.length; i++) {
    const s = sources[i], r = s.r + pad, dx = s.x - x, dz = s.z - z;
    if (dx * dx + dz * dz <= r * r) return true;
  }
  return false;
}

/**
 * Does a team find an enemy beacon? viewers: its living soldiers [{ pos }]; turrets: [{ x, y, z, range, muzzle }];
 * los(a, b): line of sight between two [x, y, z] points. Within detect.near always; within detect.sight with a clear line
 * from the eye; a turret within its range with a clear line from its muzzle.
 */
export function beaconSeen(beacon, viewers, turrets, los, SS = S) {
  const D = SS.detect, b = beacon.pos, top = [b.x, b.y + SS.height, b.z];
  for (const q of viewers) {
    const d = Math.hypot(q.pos.x - b.x, q.pos.z - b.z);
    if (d <= D.near) return true;
    if (d <= D.sight && los([q.pos.x, q.pos.y + D.eye, q.pos.z], top)) return true;
  }
  if (D.turrets) {
    for (const t of turrets) {
      if (Math.hypot(t.x - b.x, t.z - b.z) > t.range) continue;
      if (los([t.x, t.y + t.muzzle, t.z], top)) return true;
    }
  }
  return false;
}

/**
 * Why a beacon cannot go at (x, z), or null. ctx: { y (ground height), sea (sea level), radius (arena), blocked (bool:
 * a solid there), own: [{ x, z }] the team's beacons, teamCount, from: { x, z } where the channel ended }.
 */
export function placementError({ x, z, y, sea, radius, blocked, own = [], teamCount = 0 }, SS = S) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 'blocked';
  if (Math.hypot(x, z) > radius - SS.edge) return 'edge';
  if (y < sea - 0.2) return 'water';
  if (blocked) return 'blocked';
  if (teamCount >= SS.perTeam) return 'team';
  for (const b of own) if (Math.hypot((b.pos?.x ?? b.x) - x, (b.pos?.z ?? b.z) - z) < SS.spacing) return 'spacing';
  return null;
}

/** Charges a soldier with `credits` can buy now, up to `want` more (carry cap counted by the caller). */
export const affordable = (credits, want, SS = S) => Math.max(0, Math.min(want, Math.floor(credits / SS.cost)));

/** Would a bot with `credits` (after its loadout) buy charges at spawn? How many. */
export const botBuys = (credits, have = 0, SS = S) => (credits >= SS.bot.reserve + SS.cost ? Math.min(SS.bot.buy, SS.carry - have) : 0);

/** Is a bot at distance `d` from its stronghold, at `dc` from the map centre while the stronghold is at `hc`, out on the approach? */
export const botOnApproach = (d, dc, hc, SS = S) => d >= SS.bot.min && d <= SS.bot.max && dc < hc;

// ---------------------------------------------------------------- exploration (U.4)

/** The explored-cells grid over a map of radius R: n x n square cells of `cell` metres (VISION.discover.cell), cell 0 at (-R, -R). */
export function exploreGrid(R, cell = V.discover.cell) {
  const n = Math.max(1, Math.ceil((2 * R) / cell));
  return { R, cell: (2 * R) / n, n };
}

/** The cell number of a world point, or -1 outside the grid. */
export function cellOf(g, x, z) {
  const i = Math.floor((x + g.R) / g.cell), j = Math.floor((z + g.R) / g.cell);
  return i < 0 || j < 0 || i >= g.n || j >= g.n ? -1 : j * g.n + i;
}

/** The centre of cell c as [x, z]. */
export const cellCentre = (g, c) => [((c % g.n) + 0.5) * g.cell - g.R, (Math.floor(c / g.n) + 0.5) * g.cell - g.R];

/** Cell numbers whose centre lies within r of (x, z) (and inside the map circle). */
export function cellsInCircle(g, x, z, r) {
  const out = [], i0 = Math.max(0, Math.floor((x - r + g.R) / g.cell)), i1 = Math.min(g.n - 1, Math.floor((x + r + g.R) / g.cell));
  const j0 = Math.max(0, Math.floor((z - r + g.R) / g.cell)), j1 = Math.min(g.n - 1, Math.floor((z + r + g.R) / g.cell)), r2 = r * r;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const cx = (i + 0.5) * g.cell - g.R, cz = (j + 0.5) * g.cell - g.R;
    if ((cx - x) ** 2 + (cz - z) ** 2 <= r2 && cx * cx + cz * cz <= g.R * g.R) out.push(j * g.n + i);
  }
  return out;
}

/** A set of cell numbers as a hex string of n*n bits (4 cells per character, cell 0 in the lowest bit of the first character). */
export function encodeCells(cells, g) {
  const len = Math.ceil((g.n * g.n) / 4), nib = new Array(len).fill(0);
  for (const c of cells) if (c >= 0 && c < g.n * g.n) nib[c >> 2] |= 1 << (c & 3);
  return nib.map((v) => v.toString(16)).join('');
}

/** The cell numbers of an encodeCells string. */
export function decodeCells(hex, g) {
  const out = [];
  const s = typeof hex === 'string' ? hex : '';
  for (let k = 0; k < s.length; k++) {
    const v = parseInt(s[k], 16) || 0;
    for (let b = 0; b < 4; b++) if (v & (1 << b)) { const c = k * 4 + b; if (c < g.n * g.n) out.push(c); }
  }
  return out;
}

/** The key of a location: 'camp:c0', 'nest:n1', 'field:2', 'seam:m3', 'well:4', 'outpost:o1'. */
export const locKey = (kind, id) => `${kind}:${id}`;
