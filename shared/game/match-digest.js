// What a battle comes down to (DESIGN §17.24): the figures balance work needs, small enough to keep for every match. Filled by the replay
// recorder (replay.js) from what a spectator is sent, plus the final scores; read by the replay list and tools/balance.mjs.
// No names and no accounts in it: tools can share it.

import { WEAPON_IDS } from './data.js';

export function createDigest(match) {
  const weapons = {};           // id -> { kills, secs: soldier-seconds in hand }
  const teams = [0, 1].map(() => ({ built: {}, lost: {}, deaths: 0 }));
  const timeline = [];          // one row a minute: [flux0, flux1, stronghold hp0, hp1, kills0, kills1]
  const kinds = new Map();      // structure id -> { type, team }
  const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
  const weapon = (id) => (weapons[id] ??= { kills: 0, secs: 0 });
  let people = 0, lastSnap = null;
  for (const s of match.structures.values()) kinds.set(s.id, { type: s.type, team: s.team });

  const minute = () => timeline.push([...match.teams.map((t) => Math.floor(t.flux)), ...match.teams.map((t) => Math.max(0, Math.round(t.stronghold?.hp ?? 0))), ...match.teams.map((t) => t.kills)]);

  return {
    /** Every message of the recording passes here. */
    see(msg) {
      if (msg.t === 'die' && !msg.silent) {
        const v = match.players.get(msg.id), k = match.players.get(msg.by);
        if (v) teams[v.team].deaths++;
        if (k && v && k.team !== v.team && msg.w) weapon(msg.w).kills++;
      } else if (msg.t === 'sadd') { kinds.set(msg.s.id, { type: msg.s.type, team: msg.s.team }); inc(teams[msg.s.team].built, msg.s.type); }
      else if (msg.t === 'sdel') { const s = kinds.get(msg.id); if (s) { inc(teams[s.team].lost, s.type); kinds.delete(msg.id); } }
    },
    /** A snapshot that is kept: who holds what, how many people play, and once a minute how the teams stand. */
    snap(msg) {
      const dt = lastSnap === null ? 0 : msg.time - lastSnap;
      lastSnap = msg.time;
      for (const r of msg.ps) { const id = WEAPON_IDS[r[8]]; if (id) weapon(id).secs += dt; }
      let n = 0;
      for (const p of match.players.values()) if (!p.bot) n++;
      people = Math.max(people, n);
      if (msg.time >= (timeline.length + 1) * 60) minute();
    },
    get people() { return people; },
    /** The finished figures. */
    result() {
      minute();
      for (const w of Object.values(weapons)) w.secs = Math.round(w.secs);
      return {
        seed: match.seed, size: match.soldiers, time: Math.round(match.time), winner: match.over?.winner ?? null, people,
        players: [...match.players.values()].map((p) => ({ team: p.team, race: p.race, prof: p.prof ?? null, role: p.role, bot: !!p.bot, kills: p.kills, deaths: p.deaths, assists: p.assists, damage: Math.round(p.damage) })),
        teams: teams.map((t, i) => ({ ...t, kills: match.teams[i].kills, tech: [...match.teams[i].tech] })),
        weapons, timeline,
      };
    },
  };
}
