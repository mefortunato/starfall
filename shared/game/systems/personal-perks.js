// Personal perks: the roguelike draft (docs/DESIGN.md §16.5, contract docs/contracts/combat.md "Personal perks"). Not
// the commander's team perk cards (perks.js, §7.3): these are per soldier and reset every match.
//
// XP: kills and assists (onKill), damage to enemy structures and healing or repair (onAttack), destroyed structures
// (onStructureDestroyed), alien kills (onAlienKilled), revives. A soldier below the team's average level gets catch-up
// XP. Every level from 2 up queues one pick: the soldier is offered 3 cards (role, deepen and wild slots, drawn from
// a mulberry32 stream of the match seed, soldier, level and rerolls used, so the same state always shows the same
// offer) and takes one. A reroll token comes every PP.rerollEvery levels. Bots pick at once (bot-perks.js scores);
// people pick when they like (the picker opens on the respawn screen).
// Card effects are data (personal-perks-data.js): stats through playerStats, attack tweaks through modifyAttack, pet
// multipliers through the pets system's petMods hook, perk actions through match.actions.register, and a short list
// of trigger kinds, each handled once below.
//
// API: match.pperks = { level(p), xp(p), next(p), owned(p) → [ids, a stacked card repeats], has(p, id), stacks(p, id),
//   tags(p, tag) → owned count, keystones(p), offer(p) → [ids], queued(p), rerolls(p), pick(p, index) → null|error,
//   reroll(p) → null|error, grant(p, id) → null|error (tests and tools: take a card outside the offer, using a
//   queued pick if there is one), score(p, id), addXp(p, amount, source?), actions(p) → [action ids], shield(p),
//   handlers }.
// Wire: { t: 'pperk', pick: 0..2 } and { t: 'pperkReroll' } (soldier → match); { t: 'pperks', level, xp, next, owned,
//   offer, queued, rerolls } to that soldier when something changes (XP at most once a second, level-ups, picks and
//   rerolls at once); welcome.sys.pperks has the same.

import { combineStats, sameStats } from '../stats.js';
import { mulberry32 } from '../../terrain.js';
import { isMelee } from '../melee-data.js';
import { WEAPONS } from '../data.js';
import { getRace } from '../../races.js';
import { PROFESSIONS, DEFAULT_PROFESSION } from '../professions-data.js';
import { scoreCard, botPerkRerollBelow } from '../bot-perks.js';
import { mayCarry } from '../arms-data.js';
import { PP, CARDS, CARDS_BY_ID, BUFFS, PERK_FX, PERK_ACTIONS, PERK_ACTION_BY_ID } from '../personal-perks-data.js';

const ID = { charge: 'perk.breacher.charge', over: 'perk.breacher.overpressure', called: 'perk.marksman.called', mark: 'perk.marksman.mark',
  triage: 'perk.medic.triage', revive: 'perk.medic.revive', bulwark: 'perk.vanguard.bulwark', taunt: 'perk.vanguard.taunt' };

/** XP needed to go from `level` to the next one (0 at the top level). */
export function xpToNext(level) {
  return level >= PP.maxLevel ? 0 : Math.round(PP.baseXp * PP.growth ** (level - 1));
}

/** Keystone share of the wild slot at `level` (PP.draft.keystoneShare, linear between points). */
export function keystoneShare(level) {
  const pts = PP.draft.keystoneShare;
  if (level <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [l1, v1] = pts[i], [l0, v0] = pts[i - 1];
    if (level <= l1) return v0 + (v1 - v0) * (level - l0) / (l1 - l0);
  }
  return pts[pts.length - 1][1];
}

/** Seed for an offer: the match seed, the soldier, the level being drafted and the rerolls spent so far. */
export function offerSeed(seed, soldier, level, rerolls) {
  let h = (seed ^ 0x7e57ab1e) >>> 0;
  for (const n of [soldier, level, rerolls]) { h = Math.imul(h ^ (n >>> 0), 0x9e3779b1) >>> 0; h ^= h >>> 16; }
  return h >>> 0;
}

const isStructureId = (id) => typeof id === 'string' && /^s\d+$/.test(id);
const roleOf = (p) => (PROFESSIONS[p?.prof] ?? PROFESSIONS[DEFAULT_PROFESSION]).role;
const powStats = (stats, n) => { let out = null; for (let i = 0; i < n; i++) out = combineStats(out, stats); return out; };

export default function personalPerks(match) {
  const states = new WeakMap(); // soldier → state
  const fresh = () => ({
    xp: 0, level: 1, owned: [], skipped: 0, rerollsUsed: 0, offer: null, fx: null, dirty: false, sentAt: -99,
    over: null, called: 0, bulwark: 0, taunt: null, // temporary action effects: over { left, until }, called/bulwark = until
    buffs: new Map(), shield: 0, shieldDecay: 0, lowHpUsed: false, still: 0, rooted: false, lastX: null, lastZ: null,
    lastHp: null, life: -1, exempt: 0, aura: null,
  });
  const isPlayer = (a) => !!a && typeof a === 'object' && a.pos !== undefined && match.players.get(a.id) === a;
  const stateOf = (p) => { let s = states.get(p); if (!s) { s = fresh(); states.set(p, s); } return s; };
  const peek = (p) => (isPlayer(p) ? stateOf(p) : null);
  const marks = new Map(); // target id → { team, until }
  const xpStats = {}; // XP given out, by source (tools/sim.mjs)
  const echoRnd = mulberry32((match.seed ^ 0xec40) >>> 0);
  let auraAt = 0;

  // ------------------------------------------------------------ owned cards and their combined effects
  const stacksOf = (S, id) => S.owned.reduce((n, x) => n + (x === id), 0);
  const has = (p, id) => isPlayer(p) && stateOf(p).owned.includes(id);
  function tagCounts(S) {
    const out = {};
    for (const id of S.owned) for (const t of CARDS_BY_ID[id].tags) out[t] = (out[t] ?? 0) + 1;
    return out;
  }
  const keystonesOf = (S) => S.owned.filter((id) => CARDS_BY_ID[id].kind === 'keystone').length;

  function fxOf(S) {
    if (S.fx) return S.fx;
    const fx = { stats: null, attack: {}, pet: {}, xpMul: {}, mods: {}, triggers: [] };
    const mul = (o, k, v) => { o[k] = (o[k] ?? 1) * v; };
    for (const id of S.owned) {
      const c = CARDS_BY_ID[id];
      if (c.stats) fx.stats = combineStats(fx.stats, c.stats);
      for (const [k, v] of Object.entries(c.attack ?? {})) mul(fx.attack, k, v);
      for (const [k, v] of Object.entries(c.pet ?? {})) mul(fx.pet, k, v);
      for (const [k, v] of Object.entries(c.xpMul ?? {})) mul(fx.xpMul, k, v);
      for (const [k, v] of Object.entries(c.fx ?? {})) mul(fx.mods, k, v);
      for (const tr of c.triggers ?? []) fx.triggers.push(tr);
    }
    fx.trig = (kind) => fx.triggers.filter((t) => t.kind === kind);
    fx.first = (kind) => fx.triggers.find((t) => t.kind === kind) ?? null;
    return (S.fx = fx);
  }
  const fxFor = (p) => (isPlayer(p) ? fxOf(stateOf(p)) : null);
  const modOf = (p, key) => fxFor(p)?.mods[key] ?? 1;

  // ------------------------------------------------------------ the draft
  const queuedOf = (S) => Math.max(0, S.level - 1 - S.owned.length - S.skipped);
  const tokensOf = (S) => Math.floor(S.level / PP.rerollEvery) - S.rerollsUsed;

  /** Can p be offered card c now (stacks, keystone cap, exclusions, requirements)? */
  function eligible(p, S, c, tags) {
    if (stacksOf(S, c.id) >= c.maxStacks) return false;
    if (c.kind === 'keystone' && keystonesOf(S) >= PP.keystoneCap) return false;
    if (c.excludes?.some((x) => S.owned.includes(x))) return false;
    if (S.owned.some((x) => CARDS_BY_ID[x].excludes?.includes(c.id))) return false;
    const rq = c.requires;
    if (rq) {
      for (const [t, n] of Object.entries(rq.tags ?? {})) if ((tags[t] ?? 0) < n) return false;
      for (const id of rq.cards ?? []) if (!S.owned.includes(id)) return false;
      if (rq.rank && (match.extras?.rank(p) ?? 0) < rq.rank) return false;
      if (rq.guns && !mayCarry('pistol', match.extras ? { prof: p.prof, rank: 1 } : null)) return false;
      if (rq.prof && !rq.prof.includes(p.prof ?? DEFAULT_PROFESSION)) return false;
    }
    return true;
  }

  function draw(rnd, list) { // list of [card, weight]
    let sum = 0;
    for (const [, w] of list) sum += w;
    if (!(sum > 0)) return null;
    let r = rnd() * sum;
    for (const [c, w] of list) { r -= w; if (r < 0) return c; }
    return list[list.length - 1][0];
  }

  /** The offer for p's next queued level: up to 3 card ids, [role, deepen, wild]. */
  function makeOffer(p, S) {
    const level = S.owned.length + S.skipped + 2;
    const rnd = mulberry32(offerSeed(match.seed, p.id, level, S.rerollsUsed));
    const D = PP.draft, RW = D.rarityWeight, role = roleOf(p), tags = tagCounts(S);
    const pool = CARDS.filter((c) => eligible(p, S, c, tags));
    const taken = new Set();
    const free = (list) => list.filter(([c]) => !taken.has(c.id));
    const wild = () => {
      const normal = pool.filter((c) => c.kind !== 'keystone').map((c) => [c, RW[c.rarity] * (c.tags.includes(role) ? 1 : D.wildOffRole)]);
      const keys = pool.filter((c) => c.kind === 'keystone');
      const share = keystoneShare(level), n = free(normal).reduce((a, [, w]) => a + w, 0), k = free(keys.map((c) => [c, 1])).length;
      const kw = share > 0 && k ? (n > 0 ? n * share / (1 - share) / k : 1) : 0;
      return free([...normal, ...keys.map((c) => [c, kw])]);
    };
    const slots = [
      () => free(pool.filter((c) => c.kind !== 'keystone' && c.tags.includes(role)).map((c) => [c, RW[c.rarity]])),
      () => free(pool.filter((c) => c.kind !== 'keystone' && c.tags.some((t) => tags[t] > 0)).map((c) => {
        const deep = c.tags.reduce((a, t) => a + (tags[t] ?? 0), 0);
        return [c, RW[c.rarity] * (1 + D.deepenPerTag * deep) * (c.kind === 'combo' ? D.deepenCombo : 1)];
      })),
      wild,
    ];
    const offer = [];
    for (const slot of slots.slice(0, PP.offerSize)) {
      let list = slot();
      if (!list.length || !(list.reduce((a, [, w]) => a + w, 0) > 0)) list = wild();
      const c = draw(rnd, list);
      if (!c) continue;
      taken.add(c.id);
      offer.push(c.id);
    }
    return offer;
  }

  /** The current offer (computed once per queued level and reroll), [] when nothing is queued. */
  function offerOf(p) {
    if (!isPlayer(p)) return [];
    const S = stateOf(p);
    for (;;) {
      if (queuedOf(S) <= 0) return [];
      if (!S.offer) S.offer = makeOffer(p, S);
      if (S.offer.length) return S.offer;
      S.skipped++; S.offer = null; // nothing left to offer for this level
    }
  }

  function take(p, S, id) {
    S.owned.push(id);
    S.offer = null;
    S.fx = null;
    const stats = match.refreshStats(p);
    if (p.alive && p.race) { // health follows a change of max hp at once (as gear does)
      const max = getRace(p.race).hp + stats.maxHp;
      if (max !== p.maxHp && p.maxHp > 0) { p.hp = Math.max(1, Math.min(max, p.hp * (max / p.maxHp))); p.maxHp = max; }
    }
    match.log?.(`pperks: ${p.name} takes ${id}`);
  }

  function pick(p, index) {
    if (!isPlayer(p)) return 'No such soldier.';
    const S = stateOf(p), offer = offerOf(p);
    if (!offer.length) return 'No perk to pick.';
    if (!Number.isInteger(index) || index < 0 || index >= offer.length) return 'No such card.';
    take(p, S, offer[index]);
    push(p, S);
    return null;
  }

  function reroll(p) {
    if (!isPlayer(p)) return 'No such soldier.';
    const S = stateOf(p);
    if (!offerOf(p).length) return 'No perk to pick.';
    if (tokensOf(S) < 1) return 'No rerolls left.';
    S.rerollsUsed++;
    S.offer = null;
    push(p, S);
    return null;
  }

  /** Take card id outside the offer (tests, tools). Uses up a queued pick if there is one. */
  function grant(p, id) {
    if (!isPlayer(p)) return 'No such soldier.';
    const c = CARDS_BY_ID[id];
    if (!c) return 'No such perk.';
    const S = stateOf(p);
    if (stacksOf(S, id) >= c.maxStacks) return 'That card is at its limit.';
    if (queuedOf(S) <= 0) S.skipped--; // a pick from no level: keeps the queue count honest
    take(p, S, id);
    push(p, S);
    return null;
  }

  /** How much bot p wants card id (bot-perks.js). -Infinity for a card it cannot be offered. */
  function score(p, id) {
    const c = CARDS_BY_ID[id];
    if (!c || !isPlayer(p)) return -Infinity;
    const S = stateOf(p), tags = tagCounts(S);
    if (!eligible(p, S, c, tags)) return -Infinity;
    return scoreCard(c, { seed: match.seed, id: p.id, level: S.level, role: roleOf(p), style: p.bot?.style, pet: !!PROFESSIONS[p.prof]?.pet, tags });
  }

  function autoPick(p) {
    const S = stateOf(p);
    let guard = 0;
    while (guard++ < 64) {
      const offer = offerOf(p);
      if (!offer.length) return;
      const scores = offer.map((id) => score(p, id));
      let best = 0;
      for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
      if (scores[best] < botPerkRerollBelow() && tokensOf(S) > 0 && !S.botRerolled) { S.botRerolled = true; reroll(p); continue; }
      S.botRerolled = false;
      pick(p, best);
    }
  }

  // ------------------------------------------------------------ messages to the soldier
  function data(p) {
    const S = stateOf(p);
    return {
      level: S.level, xp: Math.floor(S.xp), next: xpToNext(S.level), owned: [...S.owned],
      offer: p.bot ? [] : [...offerOf(p)], queued: queuedOf(S), rerolls: tokensOf(S),
    };
  }
  function push(p, S) {
    S.dirty = false;
    S.sentAt = match.time;
    if (p.client) p.client.send({ t: 'pperks', ...data(p) });
  }

  // ------------------------------------------------------------ xp
  function teamAverage(team) {
    let n = 0, sum = 0;
    for (const q of match.players.values()) if (q.team === team && q.role === 'soldier') { n++; sum += states.get(q)?.level ?? 1; }
    return n ? sum / n : 1;
  }

  function addXp(p, amount, source = null) {
    if (!isPlayer(p) || !(amount > 0)) return;
    const S = stateOf(p);
    if (S.level >= PP.maxLevel) return;
    if (source) amount *= fxOf(S).xpMul[source] ?? 1;
    if (S.level < teamAverage(p.team)) amount *= PP.catchUp;
    xpStats[source ?? 'other'] = (xpStats[source ?? 'other'] ?? 0) + amount;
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
      if (p.bot) autoPick(p);
      push(p, S);
    }
  }

  // ------------------------------------------------------------ trigger effects
  function addBuff(p, id) {
    const B = BUFFS[id], S = stateOf(p);
    if (!B) return;
    const b = S.buffs.get(id);
    const stacks = Math.min(B.maxStacks, (b?.stacks ?? 0) + 1);
    S.buffs.set(id, { stacks, until: match.time + B.duration });
    match.refreshStats(p);
  }
  function addShield(q, amount, cap, decay) {
    const S = stateOf(q);
    S.shield = Math.min(cap, S.shield + amount);
    S.shieldDecay = Math.max(S.shieldDecay, decay);
  }
  function selfHeal(p, n) {
    if (!p.alive || !(n > 0)) return;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + n);
    stateOf(p).exempt += p.hp - before;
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
      marks.set(id, { team: p.team, until: match.time + PERK_FX.mark.duration * modOf(p, 'markDuration') });
      return null;
    },
    [ID.triage](p) {
      const bad = guard(p, ID.triage);
      if (bad) return bad;
      const F = PERK_FX.triage, amount = F.heal * match.statsOf(p).heal * modOf(p, 'triageMul');
      for (const q of match.players.values()) {
        if (!q.alive || q.team !== p.team || q.hp >= q.maxHp || dist(q.pos, p.pos) > F.radius) continue;
        const before = q.hp;
        q.hp = Math.min(q.maxHp, q.hp + amount);
        match.hook('onHeal', p, q, q.hp - before);
        if (q !== p) addXp(p, (q.hp - before) * PP.xp.heal, 'heal');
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
      addXp(p, PP.xp.revive, 'revive');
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
    owned: (p) => (isPlayer(p) ? [...stateOf(p).owned] : []),
    has,
    stacks: (p, id) => (isPlayer(p) ? stacksOf(stateOf(p), id) : 0),
    tags: (p, tag) => (isPlayer(p) ? tagCounts(stateOf(p))[tag] ?? 0 : 0),
    keystones: (p) => (isPlayer(p) ? keystonesOf(stateOf(p)) : 0),
    offer: (p) => [...offerOf(p)],
    queued: (p) => (isPlayer(p) ? queuedOf(stateOf(p)) : 0),
    rerolls: (p) => (isPlayer(p) ? tokensOf(stateOf(p)) : 0),
    shield: (p) => (isPlayer(p) ? stateOf(p).shield : 0),
    xpStats,
    /** The product of p's cards' `fx[key]` (1: none). */
    mod: modOf,
    pick,
    reroll,
    grant,
    score,
    addXp,
    /** Perk action ids p has unlocked. */
    actions: (p) => (isPlayer(p) ? [...new Set(stateOf(p).owned.map((id) => CARDS_BY_ID[id].action).filter(Boolean))] : []),
    handlers,
  };
  register();

  // ------------------------------------------------------------ hooks
  function clearTemp(p) {
    const S = states.get(p);
    if (!S) return;
    const was = S.bulwark > 0 || S.buffs.size > 0 || S.rooted;
    S.over = null; S.called = 0; S.bulwark = 0; S.taunt = null;
    S.buffs.clear(); S.shield = 0; S.shieldDecay = 0; S.lowHpUsed = false; S.still = 0; S.rooted = false;
    S.lastHp = null; S.exempt = 0;
    if (was) match.refreshStats(p);
  }

  function tickAuras() {
    const got = new Map(); // soldier → combined aura stats
    for (const p of match.players.values()) {
      const S = states.get(p);
      if (!S || !p.alive || !S.owned.length) continue;
      for (const tr of fxOf(S).trig('aura')) {
        for (const q of match.players.values()) {
          if (!q.alive || q.team !== p.team || dist(q.pos, p.pos) > tr.radius) continue;
          got.set(q, combineStats(got.get(q) ?? null, tr.stats));
        }
      }
    }
    for (const q of match.players.values()) {
      const now = got.get(q) ?? null, S = now ? stateOf(q) : states.get(q);
      if (!S) continue;
      if (now === null && S.aura === null) continue;
      if (now && S.aura && sameStats(now, S.aura)) continue;
      S.aura = now;
      if (q.alive) match.refreshStats(q);
    }
  }

  return {
    id: 'pperks',

    tick(dt) {
      register();
      const t = match.time;
      for (const [id, m] of marks) if (t >= m.until || !match.combat.resolve(id)?.alive) marks.delete(id);
      if (t >= auraAt) { auraAt = t + PP.auraEvery; tickAuras(); }
      for (const p of match.players.values()) {
        const S = states.get(p);
        if (!S) continue;
        if (S.bulwark && t >= S.bulwark) { S.bulwark = 0; match.refreshStats(p); }
        if (S.taunt) {
          if (t >= S.taunt.until || !p.alive) S.taunt = null;
          else if (t >= S.taunt.next) { S.taunt.next = t + PP.tauntEvery; applyTaunt(p); }
        }
        let changed = false;
        for (const [id, b] of S.buffs) if (BUFFS[id].duration > 0 && t >= b.until) { S.buffs.delete(id); changed = true; }
        if (p.alive && S.owned.length) {
          const fx = fxOf(S);
          // Standing still (Rooted).
          const still = fx.first('still');
          if (still) {
            const moved = S.lastX === null ? 0 : Math.hypot(p.pos.x - S.lastX, p.pos.z - S.lastZ);
            S.still = moved / Math.max(dt, 1e-3) < PP.stillSpeed ? S.still + dt : 0;
            const on = S.still >= still.after;
            if (on !== S.rooted) { S.rooted = on; changed = true; }
          }
          // Healing received (Leech Rounds' cost): everything but the soldier's own leech.
          const ht = fx.first('healTaken');
          if (ht && S.lastHp !== null && S.life === p.spawnedAt && p.hp > S.lastHp) {
            const gain = p.hp - S.lastHp - S.exempt;
            if (gain > 0) p.hp -= gain * (1 - ht.mul);
          }
          // Once a life under a share of health: a shield (Last Stand).
          const low = fx.first('lowHp');
          if (low && !S.lowHpUsed && p.hp < p.maxHp * low.below) { S.lowHpUsed = true; addShield(p, p.maxHp * low.shieldFrac, p.maxHp * low.shieldFrac, low.decay); }
        }
        if (S.shield > 0) { S.shield = Math.max(0, S.shield - S.shieldDecay * dt); if (!S.shield) S.shieldDecay = 0; }
        S.lastX = p.pos.x; S.lastZ = p.pos.z; S.lastHp = p.hp; S.life = p.spawnedAt; S.exempt = 0;
        if (changed && p.alive) match.refreshStats(p);
        if (S.dirty && t - S.sentAt >= PP.messageEvery) push(p, S);
      }
    },

    onSpawn(p) { register(); clearTemp(p); },
    onLeave(p) { states.delete(p); },

    onKill(victim, killer) {
      clearTemp(victim);
      if (isPlayer(killer) && killer !== victim && killer.team !== victim.team) {
        addXp(killer, PP.xp.kill, 'kill');
        const fx = fxFor(killer);
        for (const tr of fx.trig('onKill')) addBuff(killer, tr.buff);
        for (const tr of fx.trig('onKillReset')) match.actions?.resetCooldown?.(killer, tr.action);
      }
      for (const [id, at] of victim.damagers ?? []) {
        const q = match.players.get(id);
        if (!q || q === killer || q.team === victim.team || match.time - at > PP.assistWindow) continue;
        addXp(q, PP.xp.assist, 'assist');
      }
    },

    onAttack(a, targetId, result, info) {
      if (!isPlayer(a) || !(result?.n > 0)) return;
      const structure = isStructureId(targetId);
      if (info?.heal) {
        addXp(a, result.n * (structure ? PP.xp.repair : PP.xp.heal), structure ? 'repair' : 'heal');
        const rep = structure ? fxFor(a).first('repair') : null;
        const s = rep ? match.combat.resolve(targetId)?.obj : null;
        if (s && s.team === a.team && s.progress >= 1 && s.hp > 0) { s.hp = Math.min(s.maxHp, s.hp + result.n * (rep.mul - 1)); match.dirty.add(s.id); }
        return;
      }
      if (structure) addXp(a, result.n * PP.xp.structDamage, 'structDamage');
      const leech = fxFor(a).first('leech');
      if (leech) selfHeal(a, result.n * leech.frac);
    },

    onHeal(healer, q, amount) {
      if (!isPlayer(healer) || !isPlayer(q) || !(amount > 0)) return;
      const ov = fxFor(healer).first('overflow');
      if (ov && q.hp >= q.maxHp - 1e-6) addShield(q, amount * ov.frac, q.maxHp * ov.maxFrac, q.maxHp * ov.maxFrac / ov.decay);
    },

    onStructureDestroyed(s, by) {
      if (!isPlayer(by) || by.team === s.team) return;
      addXp(by, PP.xp.structDestroyed + (s.maxHp ?? 0) * PP.xp.structDestroyedHp, 'structDestroyed');
      for (const tr of fxFor(by).trig('onStructureKill')) addBuff(by, tr.buff);
    },

    onAlienKilled(alien, killer) {
      if (!isPlayer(killer)) return;
      addXp(killer, (alien?.def?.xp ?? 0) * PP.xp.alien, 'alien');
      for (const tr of fxFor(killer).trig('onAlienKill')) addBuff(killer, tr.buff);
    },

    modifyAttack(info, a, targetId) {
      const S = peek(a);
      if (S) {
        const fx = fxOf(S), A = fx.attack, structure = isStructureId(targetId);
        if (!info.heal) {
          if (isMelee(info.weapon)) {
            if (A.meleeDmgMul) info = { ...info, dmgMul: info.dmgMul * A.meleeDmgMul };
            if (A.meleeArMul) info = { ...info, arMul: info.arMul * A.meleeArMul };
          } else if (A.rangedArMul && WEAPONS[info.weapon]) info = { ...info, arMul: info.arMul * A.rangedArMul };
          if (A.alienDmgMul && !structure && match.combat.resolve(targetId)?.obj?.kind === 'alien') info = { ...info, dmgMul: info.dmgMul * A.alienDmgMul };
        }
        if (structure) {
          if (A.structDmgMul) info = { ...info, dmgMul: info.dmgMul * A.structDmgMul };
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

    modifyPlayerDamage(dmg, victim) {
      const S = states.get(victim);
      if (!S || !(S.shield > 0) || !(dmg > 0)) return dmg;
      const take = Math.min(S.shield, dmg);
      S.shield -= take;
      return dmg - take;
    },

    actionCooldown(seconds, p) {
      const echo = isPlayer(p) && states.get(p)?.owned.length ? fxFor(p).first('echo') : null;
      if (!echo || !(seconds > 0)) return seconds;
      return echoRnd() < echo.chance ? 0 : seconds * echo.cdMul;
    },

    petMods(mods, owner) {
      const S = isPlayer(owner) ? states.get(owner) : null;
      if (!S || !S.owned.length) return mods;
      const fx = fxOf(S), out = { ...mods };
      for (const [k, v] of Object.entries(fx.pet)) out[k] = (out[k] ?? 1) * v;
      const bond = fx.first('bonded');
      if (bond) {
        const st = fx.stats ?? {};
        out.hpMul *= 1 + bond.share * Math.max(0, (st.maxHp ?? 0) / 100);
        out.dmgMul *= 1 + bond.share * Math.max(0, (st.dmgPlayers ?? 1) * (st.ar ?? 1) - 1);
      }
      return out;
    },

    playerStats(stats, p) {
      const S = states.get(p);
      if (!S) return stats;
      let out = fxOf(S).stats ? combineStats(stats, fxOf(S).stats) : stats;
      if (S.bulwark > match.time) out = combineStats(out, PERK_FX.bulwark.stats);
      for (const [id, b] of S.buffs) out = combineStats(out, powStats(BUFFS[id].stats, b.stacks));
      if (S.rooted) out = combineStats(out, BUFFS.rooted.stats);
      if (S.aura) out = combineStats(out, S.aura);
      return out;
    },

    messages: {
      pperk(p, msg) {
        if (!isPlayer(p)) return;
        const err = pick(p, msg?.pick);
        if (err) p.client?.send({ t: 'err', m: err });
      },
      pperkReroll(p) {
        if (!isPlayer(p)) return;
        const err = reroll(p);
        if (err) p.client?.send({ t: 'err', m: err });
      },
    },

    welcome(p) { return data(p); },
  };
}
