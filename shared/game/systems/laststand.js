// Last Stand (DESIGN §17.29): at 66% and 33% health a stronghold's shield goes up by itself, and its commander says what pays for it: one system of the
// team, gone for the rest of the battle. No blow carries past such a stage while there is something left to give, however hard it is (a Breach Ram in
// a late surge does several strongholds' worth). The AI commander gives up what is worth least to it; a person who does not choose in time gets the same
// choice made for them. Numbers and texts: laststand-data.js.
//
// API (match.laststand): given(team) -> Set of ids, open(team) -> { stage, until } | null, shielded(team) -> until | 0, options(team) -> [{ id, why }]
//   (why: null = can be given up), choose(team, id) -> { ok } | { error }, worth(team, id), stats.
// Wire: client -> match `stand` { id } (commander only); match -> everyone `stand` { k: 'up', team, until } as the shield goes up, { k: 'raise', team, id, gone: [ids] } when it is paid for; own team `stand`
//   { k: 'ask', until, pct } | { k: 'done' }; welcome.sys.laststand { gone: [[ids], [ids]], shield: [until, until], ask }.

import { STRUCTURES } from '../data.js';
import { TOP_TIER, NO_ELITE, unitUnlocked } from '../units-data.js';
import { LAST_STAND as L, STAND_IDS, STAND_TEXT as T } from '../laststand-data.js';

const r1 = (v) => Math.round(v * 10) / 10;

export default function laststand(match) {
  const gone = [new Set(), new Set()], shield = [0, 0], stage = [0, 0], ask = [null, null];
  const due = [false, false];            // a blow was stopped at a stage: it opens, even if something mends the stronghold a little first
  const stats = { asked: [0, 0], raised: [0, 0], gave: [[], []], absorbed: [0, 0] };
  const turrets = (team) => [...match.structures.values()].filter((s) => s.team === team && STRUCTURES[s.type].turret && s.progress >= 1 && s.hp > 0);

  function why(team, id) {
    if (gone[team].has(id)) return T.locked.gone;
    if (id === 'guns' && turrets(team).length < L.minTurrets) return T.locked.guns;
    if (id === 'elite' && !unitUnlocked(TOP_TIER, match.teams[team].tech)) return T.locked.elite;
    return null;
  }
  const options = (team) => STAND_IDS.map((id) => ({ id, why: why(team, id) }));

  /** What a system is worth to a team now, for the AI and for a commander who did not choose. */
  function worth(team, id) {
    const A = L.ai, home = match.teams[team].stronghold;
    if (id === 'guns') return turrets(team).reduce((n, s) => n + (Math.hypot(s.x - home.x, s.z - home.z) < A.home ? A.turretHome : A.turret), 0);
    if (id === 'reserves') return A.respawn;
    return A.eliteBase + A.elite * [...match.players.values()].filter((p) => p.team === team && p.role === 'soldier' && p.unit === TOP_TIER).length;
  }

  function choose(team, id) {
    if (!ask[team]) return { error: T.closed };
    if (!STAND_IDS.includes(id)) return { error: T.closed };
    const no = why(team, id);
    if (no) return { error: no };
    ask[team] = null;
    gone[team].add(id);
    stats.raised[team]++; stats.gave[team].push(id);
    match.assault?.again(1 - team); // the attackers may strike again while it hurts
    if (id === 'elite') match.refreshTech(team);
    match.broadcast({ t: 'stand', k: 'raise', team, id, gone: [...gone[team]] });
    return { ok: true };
  }
  const cheapest = (team) => options(team).filter((o) => !o.why).sort((a, b) => worth(team, a.id) - worth(team, b.id))[0]?.id ?? null;

  /** The health at which the next choice opens, or -Infinity after the last one. */
  const floor = (s) => (stage[s.team] < L.stages.length ? s.maxHp * L.stages[stage[s.team]] : -Infinity);

  function open(team) {
    const home = match.teams[team].stronghold, person = match.teams[team].commander !== null;
    stage[team]++;
    due[team] = false;
    if (!cheapest(team)) { match.toTeam(team, { t: 'note', m: T.none }); return; }
    ask[team] = { stage: stage[team], until: match.time + (person ? L.decide : L.aiDecide), pct: Math.max(1, Math.round(home.hp / home.maxHp * 100)) };
    stats.asked[team]++;
    shield[team] = match.time + L.shield.seconds;
    match.broadcast({ t: 'stand', k: 'up', team, until: r1(shield[team]) });
    match.toTeam(team, { t: 'stand', k: 'ask', until: r1(ask[team].until), pct: ask[team].pct });
  }

  match.laststand = {
    given: (team) => gone[team], open: (team) => ask[team], shielded: (team) => (shield[team] > match.time ? shield[team] : 0), options, choose, worth, stats,
  };

  return {
    id: 'laststand',
    observe: true, // spectators see it (index.js)
    tick() {
      for (const team of [0, 1]) {
        const s = match.teams[team].stronghold;
        if (!s || s.hp <= 0) continue;
        if (ask[team]) {
          if (match.time < ask[team].until) continue;
          const id = cheapest(team);
          if (id) choose(team, id);
          else { ask[team] = null; match.toTeam(team, { t: 'stand', k: 'done' }); }
        } else if ((due[team] || s.hp <= floor(s)) && !match.laststand.shielded(team)) open(team);
      }
    },
    modifyStructureDamage(dmg, s) {
      if (s.type !== 'stronghold') return dmg;
      const up = shield[s.team] > match.time;
      let out = up ? dmg * L.shield.taken : dmg;
      const room = Math.max(0, s.hp - floor(s));
      if (out >= room && cheapest(s.team)) { out = room; due[s.team] = true; }
      stats.absorbed[s.team] += dmg - out;
      return out;
    },
    turretActive: (ok, s) => ok && !gone[s.team].has('guns'),
    respawnDelay: (s, p) => (gone[p.team].has('reserves') ? s + L.respawnAdd : s),
    teamTech(tech, team) { if (gone[team].has('elite')) tech.add(NO_ELITE); return tech; },
    messages: {
      stand(p, msg) {
        if (p.role !== 'commander') return;
        const r = choose(p.team, msg.id);
        if (r.error) p.client?.send({ t: 'err', m: r.error });
      },
    },
    welcome: (p) => ({
      gone: gone.map((g) => [...g]), shield: shield.map(r1),
      ask: p.role !== 'spectator' && ask[p.team] ? { until: r1(ask[p.team].until), pct: ask[p.team].pct } : null,
    }),
  };
}
