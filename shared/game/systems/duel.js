// The Duel Yard (DESIGN §17.19, package M.1): a match of one soldier a side in a walled ring, played as endless rounds.
// Not part of a normal match: the page (or a test) builds one with `new Match(yardOptions({ seed, level }))`. Numbers:
// duel-data.js. The opponent's brain: bot-duel.js.
//
// match.duel = { level(team), setLevel(n), unit(team), setUnits([a, b]), wins: [aurex, unbound], rounds, state: 'wait' | 'ready' | 'fight' | 'over', until, log }
//   log: one { winner (team or null for a double kill), seconds, hp } per finished round.
// Messages in: duellevel { n }, duelunits { me, foe } (tiers), duelextras { me, foe } ({ prof, rank } or null), duelgap { n }. Out: duel { k: ready | fight | over, until, level, units: [mine, the rival's], wins, streak, rounds, winner?, pos?, yaw? }.
// welcome.sys.duel = { level, units, levels: [names], target, ring: { x, z, r }, walls: [...], wins, streak, rounds }.

import { getRace } from '../../races.js';
import { combineStats } from '../stats.js';
import { makeArsenal } from '../arsenal.js';
import { outfit } from '../arms-data.js';
import { cleanTier } from '../units-data.js';
import { YARD, DUEL_LEVELS } from '../duel-data.js';
import { ringWalls } from '../duel-ring.js';
import { DuelBot } from '../bot-duel.js';
import actions from './actions.js';
import aim from './aim.js';
import melee from './melee.js';
import stamina from './stamina.js';
import units from './units.js';
import guard from './guard.js';
import extras from './extras.js';
import pets from './pets.js';
import { EXTRAS, EXTRA_FX } from '../extras-data.js';

/** A level, open spot away from both bases; the search order depends on the seed. */
export function findSpot(m) {
  const S = YARD.spot, spots = [];
  for (let z = -S.half; z <= S.half; z += S.step) for (let x = -S.half; x <= S.half; x += S.step) spots.push([x, z]);
  let best = null, bs = Infinity;
  for (let k = 0; k < spots.length; k++) {
    const [x, z] = spots[(k * 17 + (m.seed * 7919) % spots.length) % spots.length];
    if (Math.hypot(x, z) > m.map.radius - S.edge || m.map.bases.some((b) => Math.hypot(b.x - x, b.z - z) < S.baseGap)) continue;
    if (m.map.wells.some((w) => Math.hypot(w.x - x, w.z - z) < S.wellGap)) continue;
    const h = m.terrain.heightAt(x, z);
    let rough = 0;
    for (const r of S.rings) for (let i = 0; i < 12; i++) {
      const px = x + Math.sin(i / 6 * Math.PI) * r, pz = z + Math.cos(i / 6 * Math.PI) * r, y = m.terrain.heightAt(px, pz);
      rough = Math.max(rough, Math.abs(y - h), m.colliders.pointBlocked(px, y + 0.6, pz) ? 9 : 0);
    }
    if (rough < bs) { bs = rough; best = { x, z }; }
    if (rough < S.slope) break;
  }
  return best;
}

export default function duel(match) {
  const opt = match.settings.duel ?? {};
  const levels = opt.levels ?? [opt.level ?? YARD.defaultLevel, opt.level ?? YARD.defaultLevel];   // per team (bot against bot)
  const tiers = [...(opt.units ?? YARD.defaultUnits)];                                          // per team
  /** What a side fights with besides its blade: { prof, rank } or null. */
  const cleanExtra = (e) => (EXTRAS[e?.prof] && Math.round(e.rank) >= 1 ? { prof: e.prof, rank: Math.min(3, Math.round(e.rank)) } : null);
  const extra = [0, 1].map((t) => cleanExtra(opt.extras?.[t]));                                // per team
  const clampLevel = (n) => Math.max(1, Math.min(DUEL_LEVELS.length, Math.round(Number(n)) || YARD.defaultLevel));
  for (const t of match.teams) { t.ai.update = () => {}; t.order = null; }     // no base building here
  const cleanGap = (n) => (YARD.gaps.includes(Number(n)) ? Number(n) : YARD.gap);
  let gap = cleanGap(opt.gap), walls = [];
  const ring = { ...findSpot(match), r: 0 };
  function build() {
    const r = Math.max(YARD.radius, gap / 2 + YARD.room);
    if (r === ring.r) return;
    ring.r = r;
    for (const w of walls) match.colliders.remove(w);
    walls = ringWalls(ring, (x, z) => match.terrain.heightAt(x, z)).map((w) => match.colliders.add(w) ?? w);
  }
  build();

  const api = match.duel = {
    ring, wins: [0, 0], rounds: 0, streak: 0, state: 'wait', until: 0, log: [],
    level: (team) => clampLevel(levels[team]),
    unit: (team) => cleanTier(tiers[team]),
    extra: (team) => extra[team],
    /** Each side's extra, [aurex, unbound]. */
    setExtras(list) { extra[0] = cleanExtra(list?.[0]); extra[1] = cleanExtra(list?.[1]); restart(); },
    get gap() { return gap; },
    /** Metres between the two at the start of a round (YARD.gaps). */
    setGap(n) { gap = cleanGap(n); build(); restart(); },
    setLevel(n) {
      levels[0] = levels[1] = clampLevel(n);
      restart();
    },
    /** The units both sides fight with, [aurex, unbound]. */
    setUnits(list) {
      tiers[0] = cleanTier(list?.[0]); tiers[1] = cleanTier(list?.[1]);
      restart();
    },
  };
  function restart() {
    api.wins = [0, 0]; api.rounds = 0; api.streak = 0; api.log.length = 0;
    for (const p of duellists()) if (p.bot instanceof DuelBot) p.bot.level = api.level(p.team);
    if (api.state !== 'wait') begin();
  }
  let startedAt = 0, fallen = [];
  const duellists = () => [...match.players.values()].filter((p) => p.role === 'soldier');

  const mark = (team) => {
    const s = team ? 1 : -1, x = ring.x + s * gap / 2, z = ring.z;
    return { x, y: match.terrain.heightAt(x, z) + 0.2, z, yaw: Math.atan2(s, 0) };    // facing the centre
  };
  function place(p) {
    const m = mark(p.team);
    p.pos = { x: m.x, y: m.y, z: m.z }; p.vel = { x: 0, y: 0, z: 0 }; p.onGround = true;
    p.yaw = m.yaw; p.pitch = 0;
    return m;
  }
  function restore(p) {
    p.unit = api.unit(p.team);
    p.maxHp = getRace(p.race).hp + match.refreshStats(p).maxHp;
    match.extras.set(p, api.extra(p.team)?.prof, api.extra(p.team)?.rank ?? 0);
    const who = match.extras.who(p);
    const items = makeArsenal(outfit({ unit: p.unit, primary: EXTRA_FX.deadeye.primary[who.rank - 1] }, who), match.statsOf(p));
    if (p.arsenal) p.arsenal.nextFire = 0;
    p.arsenal = items;
    p.hp = p.maxHp;
    p.spawnedAt = match.time - 10;       // the countdown is the only protection here
    const st = match.stamina?.of(p);
    if (st) { st.v = 100; st.idle = 1e9; }
    match.guard.clear(p);
    match.extras.clear(p);
    match.actions.reset?.(p);
  }

  const news = (k, p, more) => p.client?.send({
    t: 'duel', k, until: Math.round(api.until * 100) / 100, level: api.level(1 - p.team), units: [api.unit(p.team), api.unit(1 - p.team)], extras: [api.extra(p.team), api.extra(1 - p.team)], wins: api.wins, streak: api.streak, rounds: api.rounds, gap, r: ring.r, items: p.arsenal?.items, ...more,
  });

  function begin() {
    api.state = 'ready'; api.until = match.time + YARD.countdown;
    match.guard.frozen = true;
    fallen = [];
    for (const p of duellists()) {
      if (!p.alive) continue;
      const m = place(p);
      restore(p);
      p.bot?.reset?.();
      p.client?.send({ t: 'correct', p: [m.x, m.y, m.z] });
      news('ready', p, { yaw: m.yaw });
    }
  }

  function finish() {
    const winner = fallen.length === 1 ? 1 - fallen[0].team : null;
    api.state = 'over'; api.until = match.time + YARD.over;
    match.guard.frozen = true;
    api.rounds++;
    if (winner !== null) api.wins[winner]++;
    const person = duellists().find((p) => p.client);
    if (person) api.streak = winner === person.team ? api.streak + 1 : 0;
    const alive = duellists().find((p) => p.alive);
    api.log.push({ winner, seconds: match.time - startedAt, hp: alive ? alive.hp / alive.maxHp : 0 });
    for (const p of duellists()) { if (p.alive) match.guard.lower(p); news('over', p, { winner }); }
  }

  return {
    id: 'duel',

    tick() {
      for (const p of duellists()) {
        if (p.bot && !(p.bot instanceof DuelBot)) p.bot = new DuelBot(match, p, api.level(p.team));   // a seat's normal brain is replaced
        if (!p.alive) p.deployReady = true;                                   // no deploy screen here
      }
      const all = duellists();
      if (api.state === 'fight' && fallen.length) finish();
      else if (api.state === 'ready' && match.time >= api.until) {
        api.state = 'fight'; startedAt = match.time; match.guard.frozen = false;
        for (const p of all) news('fight', p);
      } else if ((api.state === 'wait' || (api.state === 'over' && match.time >= api.until)) && all.length === 2 && all.every((p) => p.alive)) begin();
    },

    onSpawn(p) { place(p); restore(p); },
    onKill(v) { if (api.state === 'fight') fallen.push(v); },
    onLeave() { if (api.state !== 'wait') { api.state = 'wait'; match.guard.frozen = true; } },
    // An even fight: race changes the look, not health, healing or speed.
    playerStats(s, p) {
      const race = getRace(p.race);
      return combineStats(s, { maxHp: YARD.hp - race.hp, speed: 1 / race.speed, regen: 0 });
    },
    respawnDelay: () => YARD.over - 0.2,

    messages: {
      duelgap(p, msg) { api.setGap(msg.n); },
      duellevel(p, msg) { api.setLevel(msg.n); },
      duelunits(p, msg) { const u = [cleanTier(msg.me), cleanTier(msg.foe)]; api.setUnits(p.team ? u.reverse() : u); },
      duelextras(p, msg) { const e = [msg.me, msg.foe]; api.setExtras(p.team ? e.reverse() : e); },
    },

    welcome: (p) => ({ level: api.level(1 - p.team), units: [api.unit(p.team), api.unit(1 - p.team)], extras: [api.extra(p.team), api.extra(1 - p.team)], levels: DUEL_LEVELS.map((l) => l.name), target: YARD.target, gap, items: p.arsenal?.items, ring: { ...ring }, wins: api.wins, streak: api.streak, rounds: api.rounds }),
  };
}

export const YARD_SYSTEMS = [aim, actions, melee, stamina, units, pets, extras, guard, duel];

/** Options for `new Match(...)`: a yard at `level` (1..5), or `levels` [aurex, unbound] for bot against bot; `units`: their tiers, `extras`: { prof, rank } or null each. */
export const yardOptions = ({ seed, level, levels, units, extras: own, gap, log }) => ({
  seed, soldiers: YARD.soldiers, systems: YARD_SYSTEMS, log, settings: { ...YARD.settings, duel: { level, levels, units, extras: own, gap } },
});

