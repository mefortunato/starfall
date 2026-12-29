// Loot sources (DESIGN §4–5): how found gear enters a match.
//
// - Kill drops: a soldier killed by an enemy soldier may drop a 'kill' crate. The chance is the
//   band's kill.chance plus the killer's equipped lootChance effect (items.js itemEffects).
// - Supply crates: on a timer, a mirrored pair of 'supply' crates lands in the contested middle
//   (a site and its point reflection through the centre), with better tiers; a note announces it.
// - Budget bands: match.settings.gearBudget picks the tables (loot-data.js BANDS), including caps
//   on live crates and on total items per match.
//
// Crates and items belong to the inventory system (match.inventory); without it this system
// does nothing. Everything is rolled from seeded streams (match.seed), never Math.random().
//
// For the AI (bots go for supply crates), this exposes match.loot:
//   { band, nextSupplyAt, supplySites: [{ x, z }], liveSupply: [crate id], liveKill: [crate id], dropped }
// supplySites lists every candidate site (both halves of each pair), moved to a valid spot
// (refreshed at each drop).

import { mulberry32 } from '../../terrain.js';
import { SEA_LEVEL } from '../../constants.js';
import { TEAMS } from '../data.js';
import { walkableOn, onLanes, supplySites } from '../lanes.js';
import { LANES } from '../lanes-data.js';
import { rollItem, itemEffects, basesWhere } from '../items.js';
import {
  LOOT_SEED, DEFAULT_BUDGET, KIND_WEIGHTS, MAX_KILL_CHANCE, BANDS, PLACEMENT, SUPPLY_NOTE,
} from '../loot-data.js';

/** The budget band for a gearBudget (number, Infinity for Unlimited; missing → DEFAULT_BUDGET). */
export function bandFor(gearBudget) {
  const b = typeof gearBudget === 'number' && !Number.isNaN(gearBudget) ? gearBudget : DEFAULT_BUDGET;
  return BANDS.find((band) => b <= band.upTo) || BANDS[BANDS.length - 1];
}

function pickWeighted(rng, weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [k, w] of entries) {
    r -= w;
    if (r < 0) return k;
  }
  return entries[entries.length - 1][0];
}

/** Rolls one crate item description { base, tier, traits }. faction: limit faction bases to it (neutral always allowed). */
export function rollLoot(rng, tierWeights, faction) {
  const kind = pickWeighted(rng, KIND_WEIGHTS);
  const useFaction = faction && basesWhere({ kind, faction }).length ? faction : undefined;
  return rollItem(rng, { kind, tierWeights, faction: useFaction });
}

/**
 * Candidate supply sites as mirrored pairs of world points [[a, b], ...], each moved to a spot
 * above the sea and outside solids. The pair keeps its symmetry: the same offset is used for both
 * halves when one works for both.
 */
export function supplySitePairs(match) {
  const { angle } = match.map;
  const cu = Math.cos(angle), su = Math.sin(angle);
  const toWorld = (u, v) => ({ x: u * cu - v * su, z: u * su + v * cu });
  const ok = (p) => {
    const y = match.terrain.heightAt(p.x, p.z);
    if (y < SEA_LEVEL + PLACEMENT.minAboveSea) return false;
    if (Math.hypot(p.x, p.z) > match.map.radius - 20) return false;
    if (!walkableOn(match.map, p.x, p.z, 2)) return false; // lane maps: not up in the highland
    if (match.map.lanes && match.map.fields?.some((f) => Math.hypot(f.x - p.x, f.z - p.z) < LANES.place.supply.fieldMin)) return false; // nor in a field
    const c = match.colliders;
    return !c?.pointBlocked(p.x, y + 0.3, p.z) && !c?.pointBlocked(p.x, y + 1.2, p.z);
  };
  const offsets = [[0, 0]];
  for (let r = PLACEMENT.step; r <= PLACEMENT.maxRadius; r += PLACEMENT.step) {
    for (let i = 0; i < PLACEMENT.angles; i++) {
      const a = (i / PLACEMENT.angles) * Math.PI * 2;
      offsets.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  return supplySites(match.map).map(({ u, v }) => {
    const at = (du, dv, sign) => toWorld(sign * (u + du), sign * (v + dv));
    for (const [du, dv] of offsets) {
      const a = at(du, dv, 1), b = at(du, dv, -1);
      if (ok(a) && ok(b)) return [a, b];
    }
    const first = (sign) => offsets.map(([du, dv]) => at(du, dv, sign)).find(ok) || onLanes(match.map, at(0, 0, sign), 2);
    return [first(1), first(-1)];
  });
}

export default function loot(match) {
  const settings = match.settings ?? {};
  const band = bandFor(settings.gearBudget);
  const killRng = mulberry32((match.seed ^ LOOT_SEED.kill) >>> 0);
  const supplyRng = mulberry32((match.seed ^ LOOT_SEED.supply) >>> 0);
  let pairs = supplySitePairs(match);
  const live = { kill: [], supply: [] };
  const state = {
    band: band.id,
    nextSupplyAt: band.supply.firstAt,
    supplySites: pairs.flat().map((p) => ({ x: p.x, z: p.z })),
    liveSupply: live.supply,
    liveKill: live.kill,
    dropped: 0,              // items put into the match so far
  };
  match.loot = state;
  let lastPair = -1;

  const inv = () => match.inventory;
  const itemsLeft = () => (band.maxItems == null ? Infinity : band.maxItems - state.dropped);

  // Forget crates the inventory no longer has (picked up, expired); remove ours past their ttl.
  function prune() {
    const crates = inv()?.crates;
    if (!crates) return;
    for (const list of [live.kill, live.supply]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const c = crates.get(list[i]);
        if (c && c.until != null && match.time >= c.until) inv().removeCrate(c.id);
        if (!crates.has(list[i])) list.splice(i, 1);
      }
    }
  }

  function makeItems(rng, n, tierWeights, faction) {
    const out = [];
    for (let i = 0; i < n && itemsLeft() > 0; i++) {
      out.push(inv().newItem(rollLoot(rng, tierWeights, faction), { found: true }));
      state.dropped++;
    }
    return out;
  }

  function dropSupply() {
    const s = band.supply;
    // Sites are re-checked every drop: structures built since may block the last spot.
    pairs = supplySitePairs(match);
    state.supplySites = pairs.flat().map((p) => ({ x: p.x, z: p.z }));
    let k = Math.floor(supplyRng() * pairs.length);
    if (pairs.length > 1 && k === lastPair) k = (k + 1) % pairs.length;
    const [lo, hi] = s.items;
    const n = lo + Math.floor(supplyRng() * (hi - lo + 1));
    if (live.supply.length + 2 > s.cap || itemsLeft() < 2 * n) return false;
    lastPair = k;
    for (const p of pairs[k]) {
      const items = makeItems(supplyRng, n, s.tierWeights);
      live.supply.push(inv().spawnCrate({ x: p.x, z: p.z, items, kind: 'supply', ttl: s.ttl }));
    }
    match.broadcast({ t: 'note', m: SUPPLY_NOTE });
    return true;
  }

  return {
    id: 'loot',

    tick() {
      if (!inv()) return;
      prune();
      while (match.time >= state.nextSupplyAt) {
        dropSupply();
        state.nextSupplyAt += band.supply.interval;
      }
    },

    onKill(victim, killer) {
      if (!inv() || !killer || killer === victim || killer.team === victim.team || !victim.pos) return;
      const k = band.kill;
      const bonus = itemEffects(inv().equipped?.(killer) || []).lootChance || 0;
      const chance = Math.min(MAX_KILL_CHANCE, match.reduce('lootChance', k.chance + bonus, killer, victim)); // P3.4: Salvage fields
      // One draw per enemy kill, whatever happens next, so the stream doesn't depend on caps.
      if (killRng() >= chance) return;
      prune();
      if (live.kill.length >= k.cap || itemsLeft() <= 0) return;
      const items = makeItems(killRng, k.items, k.tierWeights, TEAMS[victim.team]?.faction);
      if (!items.length) return;
      live.kill.push(inv().spawnCrate({ x: victim.pos.x, z: victim.pos.z, items, kind: 'kill', ttl: k.ttl }));
    },
  };
}
