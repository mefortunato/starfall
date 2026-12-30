// Field bonuses, Bulwark, dominance and bounties (DESIGN §8.4-§8.6, roadmap P3.4). Reads who holds which Control Field from match.fields (P3.2)
// and turns it into effects through the usual hooks; every number is in ../fields-data.js (BONUSES, BULWARK, DOMINANCE).
//
//  - Type bonuses while a team holds the field. Each field's bonus counts at the weight of its place in the team's list of held fields, the
//    one held longest first: BONUSES.returns = 100%, 100%, 80%, 60%, 50%. Flux: team flux per second. Forward: respawn delay (respawnDelay).
//    Salvage: kill-drop chance (reduce hook lootChance, loot.js) and a Tier 2-3 cache at the capture. Hive: alien XP (alienXp). Uplink: the
//    team sees 50 m around every held field (reduce hook visionSources, vision.js) and its power cooldowns shrink (powerCast).
//  - Majority (2 of 3, 3 of 5): the commander's perk offers get one more card (perks.js reads match.dominance.extraCard).
//  - Bulwark: a stronghold takes BULWARK.reduction less damage (modifyStructureDamage), the reduction halves when the enemy holds a majority and
//    is gone while it holds every field. Stronghold max hp is scaled by BULWARK.hpMul at the start (fields on only).
//  - Dominance: each held field adds 1 point per DOMINANCE.every s; every DOMINANCE.cacheEvery points a supply cache (2 Tier 1-3 items, a normal crate
//    anyone can take) drops on one of the team's held fields. A flip of a field held by the team ahead in dominance pays its capturers +50%
//    capture credits and the capturing team +200 alien XP (the perks system's XP).
//  Each held field's dominance also goes out as onDominance(n, team, points), which the contribution score counts (draft.js).
//  Not built (needs pieces that are absent): nests on fields (Hive's slower regrow).
//
// Wire: dom { d: [dominance points per team], fx: [{ type: weight } per team], bw: [Bulwark reduction on each team's stronghold], mj: [majority 0|1 per team],
//   cd: [points to the next cache per team] } to everyone, on every change of what it shows (a flip, a whole dominance point); the same object (without t)
//   is welcome.sys.fields.dom (the fields system's welcome adds it).
//   A cache is a normal `loot` crate (kind 'supply') plus an `alert`.
// API (match.dominance): fx(team) → { type: weight }, held(team) → [field n] longest first, dominance(team), bulwark(team) → damage reduction now,
//   majority(team), extraCard(team) → 0 | 1, ahead(team), dropCache(team, n, cfg) → crate id | null, state() → the wire object, stats.

import { mulberry32 } from '../../terrain.js';
import { MATCH, TEAMS } from '../data.js';
import { WINDOWS, BONUSES as B, BULWARK as BW, DOMINANCE as D } from '../fields-data.js';
import { rollLoot } from './loot.js';

export default function dominance(match) {
  const total = match.fields?.list().length ?? 0;
  const enabled = total > 0;
  const rnd = mulberry32((match.seed ^ 0xd031a7) >>> 0);
  const dom = [0, 0];
  const dropped = [0, 0];              // caches dropped per team
  const fx = [{}, {}];                 // team → { type: weight }
  const heldList = [[], []];           // team → field numbers, longest held first
  const major = [false, false];
  const bulwark = [0, 0];              // the damage reduction on team's stronghold now
  let acc = 0, lastKey = '';
  const stats = {
    flux: [0, 0], caches: [0, 0], salvageCaches: [0, 0], bounties: 0, bountyCredits: 0, bountyXp: 0, bulwarkBlocked: [0, 0],
    strippedSeconds: [0, 0], halvedSeconds: [0, 0], majoritySeconds: [0, 0], dominance: dom, weighted: [0, 0], peakHeld: [0, 0],
  };

  // ---------------------------------------------------------------- state

  function recompute() {
    if (!enabled) return;
    const fs = match.fields.list();
    for (const t of [0, 1]) {
      const held = fs.filter((f) => f.owner === t).sort((a, b) => a.since - b.since || a.n - b.n);
      heldList[t] = held.map((f) => f.n);
      const w = {};
      held.forEach((f, i) => { w[f.type] = (w[f.type] ?? 0) + B.returns[Math.min(i, B.returns.length - 1)]; });
      fx[t] = w;
      major[t] = held.length * 2 > total;
      stats.peakHeld[t] = Math.max(stats.peakHeld[t], held.length);
    }
    for (const t of [0, 1]) {
      const e = heldList[1 - t].length;
      bulwark[t] = BW.reduction * (e >= total ? BW.stages.all : e * 2 > total ? BW.stages.majority : 1);
    }
  }

  const weight = (t, type) => fx[t]?.[type] ?? 0;
  const ahead = (t) => dom[t] > dom[1 - t];

  function stateMsg() {
    return {
      d: dom.map((v) => Math.floor(v)), fx: fx.map((w) => Object.fromEntries(Object.entries(w).map(([k, v]) => [k, Math.round(v * 100) / 100]))),
      bw: bulwark.map((v) => Math.round(v * 100) / 100), mj: major.map((v) => (v ? 1 : 0)),
      cd: dom.map((v) => Math.round((D.cacheEvery - (v % D.cacheEvery)) * 10) / 10),
    };
  }
  function send(force = false) {
    const m = stateMsg();
    const key = JSON.stringify([m.d, m.fx, m.bw, m.mj]);
    if (!force && key === lastKey) return;
    lastKey = key;
    match.broadcast({ t: 'dom', ...m });
  }

  // ---------------------------------------------------------------- caches

  /** Drops a crate of `cfg.items` items (tierWeights) on field n for `team`'s sake. Returns the crate id or null (no inventory, or the item budget is spent). */
  function dropCache(team, n, cfg = D.cache) {
    const inv = match.inventory, f = match.fields.get(n);
    if (!inv || !f) return null;
    const band = match.loot?.band;
    const items = [];
    for (let i = 0; i < cfg.items; i++) {
      if (band?.maxItems != null && match.loot.dropped >= band.maxItems) break;
      items.push(inv.newItem(rollLoot(rnd, cfg.tierWeights, TEAMS[team]?.faction), { found: true }));
      if (match.loot) match.loot.dropped++;
    }
    if (!items.length) return null;
    const a = rnd() * Math.PI * 2, off = D.cache.offset;
    return inv.spawnCrate({ x: f.x + Math.cos(a) * off, z: f.z + Math.sin(a) * off, items, kind: 'supply', ttl: cfg.ttl });
  }

  function dominanceCaches(team) {
    while (Math.floor(dom[team] / D.cacheEvery) > dropped[team]) {
      dropped[team]++;
      const held = heldList[team];
      if (!held.length) continue;
      const n = held[Math.floor(rnd() * held.length)];
      if (dropCache(team, n) !== null) {
        stats.caches[team]++;
        match.broadcast({ t: 'alert', m: D.cache.note(match.fields.get(n).name) });
      }
    }
  }

  // ---------------------------------------------------------------- the stronghold's hp

  if (enabled && match.settings.bulwark !== false) {
    for (const t of match.teams) {
      const s = t.stronghold;
      if (!s) continue;
      s.maxHp = Math.round(s.maxHp * BW.hpMul);
      s.hp = s.maxHp;
    }
  }
  recompute();

  match.dominance = {
    fx: (t) => ({ ...fx[t] }),
    held: (t) => [...heldList[t]],
    dominance: (t) => dom[t],
    bulwark: (t) => bulwark[t],
    majority: (t) => major[t],
    extraCard: (t) => (major[t] ? 1 : 0),
    ahead,
    dropCache,
    state: stateMsg,
    stats,
  };

  // ---------------------------------------------------------------- hooks

  return {
    id: 'dominance',

    tick(dt) {
      if (!enabled || match.over) return;
      acc += dt;
      if (acc < B.tick) return;
      const step = acc;
      acc = 0;
      recompute();
      for (const t of [0, 1]) {
        const held = heldList[t].length;
        if (held) {
          const flux = B.flux.perSecond * weight(t, 'flux') * step;
          if (flux > 0) { match.teams[t].flux += flux; stats.flux[t] += flux; }
          dom[t] += held * step / D.every;
          for (const n of heldList[t]) match.hook('onDominance', n, t, step / D.every);
          dominanceCaches(t);
          stats.weighted[t] += Object.values(fx[t]).reduce((a, b) => a + b, 0) * step;
          if (major[t]) stats.majoritySeconds[t] += step;
        }
        if (bulwark[t] <= 0) stats.strippedSeconds[t] += step;
        else if (bulwark[t] < BW.reduction) stats.halvedSeconds[t] += step;
      }
      send();
    },

    onFieldFlip(field, from, to, capturers = []) {
      if (!enabled) return;
      const wasAhead = from >= 0 && dom[from] > dom[to];
      recompute();
      if (wasAhead) {
        const extra = Math.round(WINDOWS.captureCredits * D.bounty.creditsMul);
        for (const p of capturers) { p.credits = Math.min(MATCH.maxCredits, p.credits + extra); stats.bountyCredits += extra; }
        match.perks?.addXp?.(to, D.bounty.alienXp);
        stats.bounties++;
        stats.bountyXp += D.bounty.alienXp;
        match.toTeam(to, { t: 'note', m: `Bounty: ${field.name} was held by the team ahead (+${extra} credits each, +${D.bounty.alienXp} alien XP).` });
      }
      if (field.type === 'salvage' && dropCache(to, field.n, B.salvage.cache) !== null) {
        stats.salvageCaches[to]++;
        match.broadcast({ t: 'alert', m: D.cache.note(field.name) });
      }
      send(true);
    },

    respawnDelay: (seconds, p) => seconds + B.forward.respawn * weight(p.team, 'forward'),
    alienXp: (xp, alien, team) => (team === 0 || team === 1 ? xp * (1 + B.hive.alienXp * weight(team, 'hive')) : xp),
    lootChance: (chance, killer) => (killer && (killer.team === 0 || killer.team === 1) ? chance * (1 + B.salvage.lootChance * weight(killer.team, 'salvage')) : chance),

    powerCast(cast, team) {
      const w = weight(team, 'uplink');
      if (w > 0 && cast.cooldown) cast.cooldown *= Math.max(0.4, 1 + B.uplink.powerCooldown * w);
      return cast;
    },

    visionSources(list, team) {
      if (!enabled || !(weight(team, 'uplink') > 0)) return list;
      const fs = match.fields.list();
      return [...list, ...fs.filter((f) => f.owner === team).map((f) => ({ o: { x: f.x, z: f.z }, r: B.uplink.reveal }))];
    },

    modifyStructureDamage(dmg, s) {
      if (!enabled || s.type !== 'stronghold' || !(bulwark[s.team] > 0) || match.settings.bulwark === false) return dmg;
      const out = dmg * (1 - bulwark[s.team]);
      stats.bulwarkBlocked[s.team] += dmg - out;
      return out;
    },

  };
}
