// The after-battle report (DESIGN §17.31): how flux and the strongholds stood through the battle, who stood out, and what killed each person.
// It only watches. Bots are counted like people (standouts, their own deaths); only people are sent a recap. Numbers and words: ../report-data.js.
//
// Wire: recap { rows: [[source, damage], ...] } to the person who just died, biggest first. Before `end` (hook onEnding):
// report { every, samples: [[s, flux0, flux1, hold0, hold1], ...] (hold = stronghold health 0..100), awards: [{ id, pid, name, team, bot, v }],
//   players: [[pid, damage to soldiers, damage to buildings, health restored to others], ...], razed: [buildings team 0 destroyed, team 1] }
// to everybody (so spectators and replays have it), and report { mine: [[source, deaths], ...] } to each person.

import { STRUCTURES, WEAPONS, structureName } from '../data.js';
import { REPORT, AWARDS, HARM_NAMES, HARM_BLAST } from '../report-data.js';

export default function report(match) {
  const samples = [];
  let every = REPORT.every, next = 0;
  const figures = new Map(); // player -> { damage, siege, healed, fields }
  const harm = new Map();    // player -> [{ at, source, n }], this life
  const killed = new Map();  // player -> Map(source -> deaths)
  const razed = [0, 0];      // enemy buildings each team destroyed
  const stats = { recaps: 0, samples: 0, awards: 0 };
  const of = (p) => figures.get(p) ?? figures.set(p, { damage: 0, siege: 0, healed: 0, fields: 0 }).get(p);

  const hold = (t) => {
    const s = t.stronghold;
    return s ? Math.round(Math.max(0, Math.min(1, s.hp / s.maxHp)) * 100) : 0;
  };
  function sample() {
    const row = [Math.round(match.time), ...match.teams.map((t) => Math.floor(t.flux)), ...match.teams.map(hold)];
    if (samples.at(-1)?.[0] === row[0]) samples.pop();
    samples.push(row);
    if (samples.length > REPORT.maxSamples) {
      for (let i = samples.length - 2; i > 0; i -= 2) samples.splice(i, 1);
      every *= 2;
    }
  }

  /** What to call whatever hurt v. */
  function sourceName(v, attacker, weapon, structure) {
    if (attacker && attacker !== v) return WEAPONS[weapon]?.name ? `${attacker.name}, ${WEAPONS[weapon].name}` : attacker.name;
    if (structure && STRUCTURES[structure.type]) return `Enemy ${structureName(structure.type, structure.team)}`;
    if (weapon === 'alien') return v.bittenBy ?? HARM_NAMES.alien;
    return HARM_NAMES[weapon] ?? HARM_BLAST;
  }

  /** This life's harm within the window, added up by source, biggest first. */
  function summary(p) {
    const sum = new Map();
    for (const h of harm.get(p) ?? []) if (match.time - h.at <= REPORT.recapWindow) sum.set(h.source, (sum.get(h.source) ?? 0) + h.n);
    return [...sum].sort((a, b) => b[1] - a[1]);
  }

  function awards() {
    const out = [];
    const soldiers = [...match.players.values()];
    for (const a of AWARDS) {
      let best = null, top = 0;
      for (const p of soldiers) {
        const v = Math.round((a.stat === 'kills' || a.stat === 'assists' || a.stat === 'deaths' ? p[a.stat] : figures.get(p)?.[a.stat]) ?? 0);
        if (v >= a.min && v > top) { best = p; top = v; }
      }
      if (best) out.push({ id: a.id, pid: best.id, name: best.name, team: best.team, bot: !!best.bot, v: top });
    }
    return out;
  }

  match.report = { stats, samples: () => samples, awards, summary };

  return {
    id: 'report',

    tick() {
      if (match.time < next) return;
      next = match.time + every;
      sample();
    },

    onSpawn(p) { harm.delete(p); },
    onStructureDestroyed(s, by) { if (by && by.team !== s.team) razed[by.team]++; },
    onLeave(p) { figures.delete(p); harm.delete(p); killed.delete(p); },

    // Last in SYSTEMS, so this is the damage after every other system has had its say.
    modifyPlayerDamage(dmg, v, attacker, weapon, structure) {
      const n = Math.min(dmg, v.hp);
      if (!(n > 0)) return dmg;
      let list = harm.get(v);
      if (!list) harm.set(v, list = []);
      while (list.length && match.time - list[0].at > REPORT.recapWindow) list.shift();
      list.push({ at: match.time, source: sourceName(v, attacker, weapon, structure), n });
      if (attacker && attacker.team !== v.team) of(attacker).damage += n;
      return dmg;
    },

    modifyStructureDamage(dmg, s, attacker) {
      if (attacker && attacker.team !== s.team) of(attacker).siege += Math.max(0, Math.min(dmg, s.hp));
      return dmg;
    },

    onHeal(healer, target, amount) { if (healer && healer !== target && amount > 0) of(healer).healed += amount; },

    onFieldFlip(field, from, to, capturers = []) { for (const p of capturers) of(p).fields++; },

    onKill(v) {
      const rows = summary(v).slice(0, REPORT.recapRows).map(([source, n]) => [source, Math.max(1, Math.round(n))]);
      harm.delete(v);
      if (!rows.length) return;
      let tally = killed.get(v);
      if (!tally) killed.set(v, tally = new Map());
      tally.set(rows[0][0], (tally.get(rows[0][0]) ?? 0) + 1);
      stats.recaps++;
      v.client?.send({ t: 'recap', rows });
    },

    onEnding() {
      sample();
      const won = awards();
      stats.samples = samples.length;
      stats.awards = won.length;
      const players = [...figures].map(([p, f]) => [p.id, Math.round(f.damage), Math.round(f.siege), Math.round(f.healed)]);
      match.broadcast({ t: 'report', every, samples, awards: won, players, razed });
      for (const p of match.players.values()) {
        if (!p.client) continue;
        const mine = [...(killed.get(p) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, REPORT.tallyRows);
        p.client.send({ t: 'report', mine });
      }
    },
  };
}
