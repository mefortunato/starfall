// Personal perks (docs/DESIGN.md §16.5, contract docs/contracts/combat.md "Personal perks"). Not the commander's team
// perk cards (perks.js, §7.3): these are per soldier and reset every match.
//
// XP: kills and assists (onKill), damage to enemy structures and healing or repair (onAttack), destroyed structures
// (onStructureDestroyed), alien kills (onAlienKilled). Levels give perk points; a point buys the next rank of a line
// (breacher, marksman, medic, vanguard; perk ids `<line>.<rank>`, a rank needs the one before). Passives go through
// playerStats and modifyAttack; ranks 2 and 4 unlock a perk action, registered with match.actions.register once the
// actions system exists (C.2) and written as plain functions so they can be tested alone (exported as `handlers`).
// Bots spend their points by themselves (best match.pperks.score first); C.5 teaches them to use the actions.
//
// API: match.pperks = { level(p), xp(p), next(p), points(p), owned(p) → [ids], has(p, id), rank(p, line),
//   buy(p, id) → null|error, score(p, id), addXp(p, amount), actions(p) → [action ids], handlers }.
// Wire: { t: 'pperk', id } (soldier → match, buy); { t: 'pperks', level, xp, next, points, owned } to that soldier
//   when something changes (XP at most once a second, level-ups and buys at once); welcome.sys.pperks has the same.
// Numbers, lines and action records: ../personal-perks-data.js.

import { combineStats } from '../stats.js';
import { PP, LINES, LINE_IDS, PERKS_BY_ID, PERK_FX, PERK_ACTIONS, PERK_ACTION_BY_ID } from '../personal-perks-data.js';

const ID = { charge: 'perk.breacher.charge', over: 'perk.breacher.overpressure', called: 'perk.marksman.called', mark: 'perk.marksman.mark',
  triage: 'perk.medic.triage', revive: 'perk.medic.revive', bulwark: 'perk.vanguard.bulwark', taunt: 'perk.vanguard.taunt' };

/** XP needed to go from `level` to the next one (0 at the top level). */
export function xpToNext(level) {
  return level >= PP.maxLevel ? 0 : Math.round(PP.baseXp * PP.growth ** (level - 1));
}

const isStructureId = (id) => typeof id === 'string' && /^s\d+$/.test(id);

export default function personalPerks(match) {
  const states = new WeakMap(); // soldier → state
  const fresh = () => ({
    xp: 0, level: 1, spent: 0, owned: [], fx: null, dirty: false, sentAt: -99,
    over: null, called: 0, bulwark: 0, taunt: null, // temporary effects: over { left, until }, called/bulwark = until
  });
  const isPlayer = (a) => !!a && typeof a === 'object' && a.pos !== undefined && match.players.get(a.id) === a;
  const stateOf = (p) => { let s = states.get(p); if (!s) { s = fresh(); states.set(p, s); } return s; };
  const peek = (p) => (isPlayer(p) ? stateOf(p) : null);
  const marks = new Map(); // target id → { team, until }

  // ------------------------------------------------------------ perks, points, scoring
  const pointsOf = (p) => (isPlayer(p) ? (stateOf(p).level - 1) * PP.pointsPerLevel - stateOf(p).spent : 0);
  const rankOf = (p, line) => (isPlayer(p) ? stateOf(p).owned.filter((id) => PERKS_BY_ID[id].line === line).length : 0);
  const has = (p, id) => isPlayer(p) && stateOf(p).owned.includes(id);

  function fxOf(S) {
    if (S.fx) return S.fx;
    const fx = { stats: null, structDmgMul: 1 };
    for (const id of S.owned) {
      const r = PERKS_BY_ID[id];
      if (r.stats) fx.stats = combineStats(fx.stats, r.stats);
      if (r.attack?.structDmgMul) fx.structDmgMul *= r.attack.structDmgMul;
    }
    return (S.fx = fx);
  }

  /** How much p wants perk `id` right now (bots buy the best; C.5 can read it to choose by style). -Infinity if it cannot be bought. */
  function score(p, id) {
    const perk = PERKS_BY_ID[id];
    if (!perk || !isPlayer(p)) return -Infinity;
    const S = PP.score, owned = rankOf(p, perk.line);
    if (perk.rank !== owned + 1) return -Infinity;
    let s = S.base + S.sameLine * owned - S.rankDrop * perk.rank;
    if (S.weaponLine[p.arsenal?.cur] === perk.line) s += S.weapon;
    if (S.styleLine[p.bot?.style] === perk.line) s += S.style;
    if (perk.action) s += 0.5;
    return s;
  }

  const nextRanks = (p) => LINE_IDS.map((l) => `${l}.${rankOf(p, l) + 1}`).filter((id) => PERKS_BY_ID[id]);

  function push(p, S) {
    S.dirty = false;
    S.sentAt = match.time;
    p.client?.send({ t: 'pperks', ...data(p) });
  }

  function data(p) {
    const S = stateOf(p);
    return { level: S.level, xp: Math.floor(S.xp), next: xpToNext(S.level), points: pointsOf(p), owned: [...S.owned] };
  }

  function buy(p, id) {
    if (!isPlayer(p)) return 'No such soldier.';
    if (typeof id !== 'string' || !Object.hasOwn(PERKS_BY_ID, id)) return 'No such perk.';
    const S = stateOf(p), perk = PERKS_BY_ID[id];
    if (S.owned.includes(id)) return 'You already have that perk.';
    if (perk.rank > 1 && !S.owned.includes(`${perk.line}.${perk.rank - 1}`)) return 'Buy the previous rank first.';
    if (pointsOf(p) < 1) return 'No perk points to spend.';
    S.owned.push(id);
    S.spent++;
    S.fx = null;
    match.refreshStats(p);
    match.log?.(`pperks: ${p.name} takes ${id}`);
    push(p, S);
    return null;
  }

  function autoBuy(p) {
    while (pointsOf(p) > 0) {
      const best = nextRanks(p).reduce((a, b) => (score(p, b) > score(p, a) ? b : a));
      if (buy(p, best)) break;
    }
  }

  // ------------------------------------------------------------ xp
  function addXp(p, amount) {
    if (!isPlayer(p) || !(amount > 0)) return;
    const S = stateOf(p);
    if (S.level >= PP.maxLevel) return;
    S.xp += amount;
    S.dirty = true;
    let up = false;
    while (S.level < PP.maxLevel && S.xp >= xpToNext(S.level)) {
      S.xp -= xpToNext(S.level);
      S.level++;
      up = true;
    }
    if (S.level >= PP.maxLevel) S.xp = 0;
    if (up) {
      match.log?.(`pperks: ${p.name} reaches level ${S.level}`);
      if (p.bot) autoBuy(p);
      push(p, S);
    }
  }

  // ------------------------------------------------------------ perk actions (handlers: (p, ctx) → null | error)
  // ctx = { target: targetId|null, ground: [x, z]|null } (as in match.actions.use); `targetId` is accepted as well.
  const targetOfCtx = (ctx) => ctx?.target ?? ctx?.targetId ?? null;
  const live = (p) => isPlayer(p) && !!p.alive;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const owns = (p, action) => has(p, PERK_ACTION_BY_ID[action].requires.perk);
  const guard = (p, action) => (!live(p) ? 'You are dead.' : !owns(p, action) ? 'You have not unlocked that perk.' : null);

  const handlers = {
    [ID.charge](p, ctx) {
      const bad = guard(p, ID.charge);
      if (bad) return bad;
      const id = targetOfCtx(ctx), t = isStructureId(id) ? match.combat.resolve(id) : null;
      if (!t || !t.alive) return 'Select an enemy structure.';
      if (t.team === p.team) return 'That structure is yours.';
      const why = match.combat.canAttack(p, id, PERK_FX.charge.range); // the charge is planted: line of sight does not matter
      if (why === 'range' || why === 'invalid') return 'Too far from the structure.';
      match.combat.resolveAttack(p, id, { weapon: ID.charge, dmg: PERK_FX.charge.dmg, noMiss: true, source: ID.charge });
      return null;
    },
    [ID.over](p) {
      const bad = guard(p, ID.over);
      if (bad) return bad;
      const F = PERK_FX.overpressure;
      stateOf(p).over = { left: F.attacks, until: match.time + F.window };
      return null;
    },
    [ID.called](p) {
      const bad = guard(p, ID.called);
      if (bad) return bad;
      stateOf(p).called = match.time + PERK_FX.called.window;
      return null;
    },
    [ID.mark](p, ctx) {
      const bad = guard(p, ID.mark);
      if (bad) return bad;
      const id = targetOfCtx(ctx), t = match.combat.resolve(id);
      if (!t || !t.alive || t.team === p.team || isStructureId(id)) return 'Select an enemy to mark.';
      if (match.combat.canAttack(p, id, PERK_FX.mark.range)) return 'Target out of range or sight.';
      marks.set(id, { team: p.team, until: match.time + PERK_FX.mark.duration });
      return null;
    },
    [ID.triage](p) {
      const bad = guard(p, ID.triage);
      if (bad) return bad;
      const F = PERK_FX.triage, amount = F.heal * match.statsOf(p).heal;
      for (const q of match.players.values()) {
        if (!q.alive || q.team !== p.team || q.hp >= q.maxHp || dist(q.pos, p.pos) > F.radius) continue;
        const before = q.hp;
        q.hp = Math.min(q.maxHp, q.hp + amount);
        if (q !== p) addXp(p, (q.hp - before) * PP.xp.heal);
      }
      return null;
    },
    [ID.revive](p, ctx) {
      const bad = guard(p, ID.revive);
      if (bad) return bad;
      const want = targetOfCtx(ctx);
      let best = null, bd = PERK_FX.revive.radius;
      for (const q of match.players.values()) {
        if (q.alive || q.team !== p.team || q.role !== 'soldier' || q === p) continue;
        if (want && match.combat.idOf(q) !== want) continue;
        const d = dist(q.pos, p.pos);
        if (d <= bd) { bd = d; best = q; }
      }
      if (!best) return 'No fallen ally in reach.';
      match.spawn(best);
      if (!best.alive) return 'Nowhere to redeploy.';
      const a = (best.id * 2.399) % (Math.PI * 2);
      best.pos.x = p.pos.x + Math.sin(a) * 1.6;
      best.pos.z = p.pos.z + Math.cos(a) * 1.6;
      best.pos.y = match.terrain.heightAt(best.pos.x, best.pos.z) + 0.2;
      best.hp = Math.max(1, best.maxHp * PERK_FX.revive.hpFrac);
      best.spawnedAt = match.time;
      match.broadcast({ t: 'spawn', id: best.id, pos: [best.pos.x, best.pos.y, best.pos.z].map((v) => Math.round(v * 100) / 100), yaw: best.yaw, items: best.arsenal.items, hp: best.hp, credits: best.credits });
      addXp(p, PP.xp.revive);
      return null;
    },
    [ID.bulwark](p) {
      const bad = guard(p, ID.bulwark);
      if (bad) return bad;
      stateOf(p).bulwark = match.time + PERK_FX.bulwark.duration;
      match.refreshStats(p);
      return null;
    },
    [ID.taunt](p) {
      const bad = guard(p, ID.taunt);
      if (bad) return bad;
      stateOf(p).taunt = { until: match.time + PERK_FX.taunt.duration, next: 0 };
      applyTaunt(p);
      return null;
    },
  };

  /** Aliens within reach go for p; so do enemy bots (they get p as their enemy target). */
  function applyTaunt(p) {
    const R = PERK_FX.taunt.radius;
    for (const e of match.entities.values()) {
      const ai = e.ai;
      if (!ai || !e.alive || !e.pos || ai.state === 'return' || dist(e.pos, p.pos) > R) continue;
      ai.tp = p; ai.ts = null;
      ai.thinkAt = Math.min(ai.thinkAt ?? 0, match.time + 0.05);
    }
    for (const q of match.players.values()) {
      if (!q.bot || !q.alive || q.team === p.team || dist(q.pos, p.pos) > R) continue;
      q.bot.target = p.id;
    }
  }

  let registered = false;
  /** Registers the perk actions once match.actions exists (C.2); safe to call repeatedly. */
  function register() {
    if (registered || !match.actions?.register) return;
    registered = true;
    for (const rec of PERK_ACTIONS) match.actions.register(rec, (p, ctx) => handlers[rec.id](p, ctx));
  }

  // ------------------------------------------------------------ the public API
  match.pperks = {
    level: (p) => (isPlayer(p) ? stateOf(p).level : 1),
    xp: (p) => (isPlayer(p) ? stateOf(p).xp : 0),
    next: (p) => xpToNext(isPlayer(p) ? stateOf(p).level : 1),
    points: pointsOf,
    owned: (p) => (isPlayer(p) ? [...stateOf(p).owned] : []),
    has,
    rank: rankOf,
    buy,
    score,
    addXp,
    /** Perk action ids p has unlocked. */
    actions: (p) => (isPlayer(p) ? stateOf(p).owned.map((id) => PERKS_BY_ID[id].action).filter(Boolean) : []),
    handlers,
  };
  register();

  // ------------------------------------------------------------ hooks
  function clearTemp(p) {
    const S = states.get(p);
    if (!S) return;
    const was = S.bulwark > 0;
    S.over = null; S.called = 0; S.bulwark = 0; S.taunt = null;
    if (was) match.refreshStats(p);
  }

  return {
    id: 'pperks',

    tick() {
      register();
      const t = match.time;
      for (const [id, m] of marks) if (t >= m.until || !match.combat.resolve(id)?.alive) marks.delete(id);
      for (const p of match.players.values()) {
        const S = states.get(p);
        if (!S) continue;
        if (S.bulwark && t >= S.bulwark) { S.bulwark = 0; match.refreshStats(p); }
        if (S.taunt) {
          if (t >= S.taunt.until || !p.alive) S.taunt = null;
          else if (t >= S.taunt.next) { S.taunt.next = t + PP.tauntEvery; applyTaunt(p); }
        }
        if (S.dirty && t - S.sentAt >= PP.messageEvery) push(p, S);
      }
    },

    onSpawn(p) { register(); clearTemp(p); },

    onKill(victim, killer) {
      clearTemp(victim);
      if (isPlayer(killer) && killer !== victim && killer.team !== victim.team) addXp(killer, PP.xp.kill);
      for (const [id, at] of victim.damagers ?? []) {
        const q = match.players.get(id);
        if (!q || q === killer || q.team === victim.team || match.time - at > PP.assistWindow) continue;
        addXp(q, PP.xp.assist);
      }
    },

    onAttack(a, targetId, result, info) {
      if (!isPlayer(a) || !(result?.n > 0)) return;
      if (info?.heal) {
        addXp(a, result.n * (isStructureId(targetId) ? PP.xp.repair : PP.xp.heal));
      } else if (isStructureId(targetId)) {
        addXp(a, result.n * PP.xp.structDamage);
      }
    },

    onStructureDestroyed(s, by) {
      if (!isPlayer(by) || by.team === s.team) return;
      addXp(by, PP.xp.structDestroyed + (s.maxHp ?? 0) * PP.xp.structDestroyedHp);
    },

    onAlienKilled(alien, killer) {
      if (isPlayer(killer)) addXp(killer, (alien?.def?.xp ?? 0) * PP.xp.alien);
    },

    modifyAttack(info, a, targetId) {
      const S = peek(a);
      if (S) {
        const structure = isStructureId(targetId);
        if (structure) {
          const fx = fxOf(S);
          if (fx.structDmgMul !== 1) info = { ...info, dmgMul: info.dmgMul * fx.structDmgMul };
          if (S.over && info.source !== ID.charge) {
            if (match.time >= S.over.until) S.over = null;
            else {
              info = { ...info, dmgMul: info.dmgMul * PERK_FX.overpressure.mul };
              if (--S.over.left <= 0) S.over = null;
            }
          }
        } else if (S.called) {
          if (match.time < S.called && info.source !== ID.called) {
            info = { ...info, noMiss: true, critAdd: info.critAdd + PERK_FX.called.critAdd };
            S.called = 0;
          } else if (match.time >= S.called) S.called = 0;
        }
      }
      const mark = marks.get(targetId);
      if (mark && a?.team === mark.team && match.time < mark.until) info = { ...info, arMul: info.arMul * PERK_FX.mark.arMul };
      return info;
    },

    playerStats(stats, p) {
      const S = states.get(p);
      if (!S) return stats;
      let out = fxOf(S).stats ? combineStats(stats, fxOf(S).stats) : stats;
      if (S.bulwark > match.time) out = combineStats(out, PERK_FX.bulwark.stats);
      return out;
    },

    messages: {
      pperk(p, msg) {
        if (!isPlayer(p)) return;
        const err = buy(p, msg?.id);
        if (err) p.client?.send({ t: 'err', m: err });
      },
    },

    welcome(p) { return data(p); },
  };
}

export { LINES };
