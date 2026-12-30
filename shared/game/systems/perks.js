// Alien XP and perk cards (docs/DESIGN.md §7.3, docs/contracts/perks-escalation.md).
//
// Every alien killed by a team (onAlienKilled, from the aliens system) gives that whole team XP:
// the alien type's xp value x catch-up (+40% per level behind the other team) x the Xenologist
// module and Trophy Hunters card. 10 levels; each level-up offers the team's commander 3 cards
// (more with the Xenoscope module: match.teamModules(t).extraPerkCard). They have 20 s to pick, then
// the best-scoring offered card is taken. A team without a human commander picks at once with the
// same score (the AI commander and the auto-pick share match.perks.score). Offers queue when
// several levels come at once.
//
// Capstones: a team holding two cards of a branch is offered that branch's capstone at the level-ups
// to level 5 and 10; a team has at most one capstone (so the branches exclude each other).
//
// Effects go through the usual hooks (playerStats, respawnDelay, structureCost, structureMaxHp,
// buildTime, turretRange, teamIncome, modifyStructureDamage, powerCost, powerCast) and the
// stronghold regeneration in tick. Numbers and cards: ../perks-data.js.
//
// Tamer and Requisition have their own systems (tamer.js, requisition.js). Not built (see the TODO notes in
// perks-data.js): Blitz's field-window instant relay. The Vault slot card is only offered when match.vault exists. Their ownership is tracked: match.perks.has(team, id).
//
// API: match.perks = { level(t), xp(t), next(t), owned(t) → [ids], has(t, id), pick(t, id) → null|error,
//   offer(t) → cards|null, score(t, id), value(t, fxKey), grant(t, id) }.
// Wire: { t: 'perk', id } (commander → match); { t: 'xp', team, level, xp, next } to the team (at most 1/s);
//   { t: 'perks', team, offer, until } to the team; { t: 'perks', team, picked, level, owned } to everyone;
//   welcome.sys.perks = { teams: [{ level, xp, next, owned }, …], offer, until }.

import { mulberry32 } from '../../terrain.js';
import { combineStats } from '../stats.js';
import { STRUCTURES } from '../data.js';
import { PERKS, CARDS, CARD_BY_ID, ADDITIVE_FX } from '../perks-data.js';

const isTurret = (type) => !!STRUCTURES[type]?.turret;
const isWall = (type) => !!STRUCTURES[type]?.wall;
const wire = (c) => ({ id: c.id, branch: c.branch, name: c.name, desc: c.desc, capstone: !!c.capstone });
const r1 = (v) => Math.round(v * 10) / 10;

/** XP needed to go from `level` to the next one (0 at the top level). */
export function xpToNext(level) {
  return level >= PERKS.maxLevel ? 0 : Math.round(PERKS.baseXp * PERKS.growth ** (level - 1));
}

export default function perks(match) {
  const rng = mulberry32(match.seed ^ 0x9e7c4b);
  const teams = match.teams.map(() => ({
    level: 1, xp: 0, owned: [], queue: [], offer: null, fx: null, xpDirty: false, xpSent: -99, cmd: null,
  }));

  // ------------------------------------------------------------ effects
  function computeFx(t) {
    const fx = { stats: null };
    for (const id of teams[t].owned) {
      for (const [k, v] of Object.entries(CARD_BY_ID[id].fx)) {
        if (k === 'stats') fx.stats = combineStats(fx.stats, v);
        else if (ADDITIVE_FX.includes(k)) fx[k] = (fx[k] ?? 0) + v;
        else fx[k] = (fx[k] ?? 1) * v;
      }
    }
    return fx;
  }
  const fxOf = (t) => (teams[t] ? (teams[t].fx ??= computeFx(t)) : {});
  const value = (t, key) => fxOf(t)[key] ?? (ADDITIVE_FX.includes(key) ? 0 : 1);

  // ------------------------------------------------------------ cards and scoring
  const owns = (t, id) => teams[t].owned.includes(id);
  const capstoneOf = (t) => teams[t].owned.find((id) => CARD_BY_ID[id].capstone) ?? null;
  const branchCount = (t, branch) => teams[t].owned.filter((id) => CARD_BY_ID[id].branch === branch && !CARD_BY_ID[id].capstone).length;
  const available = (c) => !c.needs || !!match[c.needs];

  function score(t, id) {
    const c = CARD_BY_ID[id];
    if (!c) return -Infinity;
    const S = PERKS.score;
    let s = c.weight + S.sameBranch * branchCount(t, c.branch);
    if (c.capstone) {
      s += S.capstone;
      // Teams end up with different capstones when they can.
      const other = teams[1 - t] && capstoneOf(1 - t);
      if (other === id) s -= S.sameCapstone;
    }
    return s;
  }

  /** Cards to offer team t for the level-up to `level`. */
  function makeOffer(t, level) {
    const size = PERKS.offerSize + Math.max(0, Math.round((match.teamModules?.(t)?.extraPerkCard ?? 0) + (match.dominance?.extraCard(t) ?? 0))); // P3.4: a majority of fields
    const picks = [];
    if (PERKS.capstoneLevels.includes(level) && !capstoneOf(t)) {
      const caps = CARDS.filter((c) => c.capstone && available(c) && branchCount(t, c.branch) >= PERKS.capstoneNeeds);
      caps.sort((a, b) => branchCount(t, b.branch) - branchCount(t, a.branch));
      picks.push(...caps.slice(0, Math.min(PERKS.maxCapstoneCards, size - 1)));
    }
    const pool = CARDS.filter((c) => !c.capstone && available(c) && !owns(t, c.id));
    while (picks.length < size && pool.length) picks.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
    return picks;
  }

  const best = (t) => teams[t].offer.cards.reduce((a, b) => (score(t, b.id) > score(t, a.id) ? b : a));
  const hasHuman = (t) => match.teams[t].commander !== null;

  // ------------------------------------------------------------ offer / pick flow
  function nextOffer(t) {
    const T = teams[t];
    while (!T.offer && T.queue.length) {
      const level = T.queue.shift();
      const cards = makeOffer(t, level);
      if (!cards.length) continue;
      T.offer = { cards, level, until: match.time + PERKS.pickSeconds };
      T.cmd = match.teams[t].commander;
      if (hasHuman(t)) match.toTeam(t, { t: 'perks', team: t, offer: cards.map(wire), until: r1(T.offer.until) });
      else apply(t, best(t).id); // no human commander: the AI picks at once
    }
  }

  /** Team t takes card id (for `level`): effects start, the match is told. */
  function take(t, id, level) {
    const c = CARD_BY_ID[id];
    teams[t].owned.push(id);
    teams[t].fx = null;
    match.log(`perks: team ${t} takes ${id} (level ${level})`);
    match.broadcast({ t: 'perks', team: t, picked: wire(c), level, owned: [...teams[t].owned] });
    for (const p of match.players.values()) if (p.team === t) match.refreshStats(p);
  }

  function apply(t, id) {
    const level = teams[t].offer.level;
    teams[t].offer = null;
    take(t, id, level);
    nextOffer(t);
  }

  function pick(t, id) {
    const T = teams[t];
    if (!T) return 'No such team.';
    if (typeof id !== 'string') return 'Pick a card.';
    if (!T.offer) return 'No perk cards on offer.';
    const c = T.offer.cards.find((x) => x.id === id);
    if (!c) return 'That card is not on offer.';
    if (c.capstone && capstoneOf(t)) return 'Your team already has a capstone.';
    apply(t, id);
    return null;
  }

  // ------------------------------------------------------------ xp
  function addXp(t, amount) {
    const T = teams[t];
    if (!T || !(amount > 0) || T.level >= PERKS.maxLevel) return;
    T.xp += amount;
    T.xpDirty = true;
    while (T.level < PERKS.maxLevel && T.xp >= xpToNext(T.level)) {
      T.xp -= xpToNext(T.level);
      T.level++;
      T.queue.push(T.level);
      match.log(`perks: team ${t} reaches alien level ${T.level}`);
    }
    if (T.level >= PERKS.maxLevel) T.xp = 0;
    nextOffer(t);
  }

  const xpMsg = (t) => ({ t: 'xp', team: t, level: teams[t].level, xp: Math.floor(teams[t].xp), next: xpToNext(teams[t].level) });
  const teamData = (t) => ({ level: teams[t].level, xp: Math.floor(teams[t].xp), next: xpToNext(teams[t].level), owned: [...teams[t].owned] });

  match.perks = {
    level: (t) => teams[t].level,
    xp: (t) => teams[t].xp,
    next: (t) => xpToNext(teams[t].level),
    owned: (t) => [...teams[t].owned],
    has: (t, id) => owns(t, id),
    pick,
    offer: (t) => (teams[t]?.offer ? teams[t].offer.cards.map(wire) : null),
    score,
    value,
    addXp: (t, v) => addXp(t, v), // P3.4: field bounties
    // Gives a card without an offer (tests, sandbox tools); not on the wire as a request.
    grant: (t, id) => { if (CARD_BY_ID[id] && !owns(t, id)) take(t, id, teams[t].level); },
  };

  return {
    id: 'perks',

    tick(dt) {
      for (const t of match.teams) {
        const T = teams[t.id];
        if (T.offer) {
          if (!hasHuman(t.id) || match.time >= T.offer.until) apply(t.id, best(t.id).id);
          else if (T.cmd !== t.commander) { // a new commander took the chair: show them the cards
            T.cmd = t.commander;
            match.toTeam(t.id, { t: 'perks', team: t.id, offer: T.offer.cards.map(wire), until: r1(T.offer.until) });
          }
        }
        if (T.xpDirty && match.time - T.xpSent >= PERKS.xpMessageEvery) {
          T.xpDirty = false;
          T.xpSent = match.time;
          match.toTeam(t.id, xpMsg(t.id));
        }
        const regen = value(t.id, 'strongholdRegen');
        const s = t.stronghold;
        if (regen > 0 && s && s.hp > 0 && s.hp < s.maxHp && !match.over) {
          s.hp = Math.min(s.maxHp, s.hp + regen * dt);
          match.dirty.add(s.id);
        }
      }
    },

    onAlienKilled(alien, killer, team) {
      if (team === null || team === undefined || !teams[team]) return;
      const base = match.reduce('alienXp', alien.def?.xp ?? 0, alien, team); // camps (0) and nests (boosted) scale it, N.5c
      const behind = Math.max(0, teams[1 - team].level - teams[team].level);
      const mods = (match.teamModules?.(team)?.teamAlienXp ?? 1) * value(team, 'alienXp');
      addXp(team, base * (1 + PERKS.catchUp * behind) * mods);
    },

    messages: {
      perk(p, msg) {
        if (p.role !== 'commander') return p.client?.send({ t: 'err', m: 'Only the commander picks perks.' });
        const err = pick(p.team, msg.id);
        if (err) p.client?.send({ t: 'err', m: err });
        else match.hook('onPerkPick', p, msg.id); // the commander's own choice (the score counts it; auto-picks do not)
      },
    },

    // ---- hooks
    playerStats(stats, p) {
      const s = fxOf(p.team).stats;
      return s ? combineStats(stats, s) : stats;
    },
    respawnDelay: (seconds, p) => seconds + value(p.team, 'respawn'),
    structureCost: (cost, team, type) => (isWall(type) ? Math.round(cost * value(team, 'wallCost')) : cost),
    structureMaxHp: (hp, team, type) => (isTurret(type) ? hp * value(team, 'turretHp') : hp),
    buildTime: (seconds, team, type) => seconds * value(team, 'buildTime') * (type === 'beacon' ? value(team, 'relayBuildTime') : 1),
    turretRange: (range, s) => range * value(s.team, 'turretRange'),
    teamIncome: (amount, team) => amount * value(team, 'income'),
    modifyStructureDamage: (dmg, s) => dmg * value(s.team, 'structDmgTaken'),
    powerCost: (cost, team) => Math.round(cost * value(team, 'powerCost')),
    powerCast(cast, team) {
      if (cast.kind === 'surge' && cast.repair !== undefined) cast.repair *= value(team, 'surgeRepair');
      return cast;
    },

    welcome(p) {
      const T = teams[p.team];
      return {
        teams: teams.map((_, i) => teamData(i)),
        offer: T.offer ? T.offer.cards.map(wire) : null,
        until: T.offer ? r1(T.offer.until) : 0,
      };
    },
  };
}
