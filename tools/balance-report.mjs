// The balance figures of a set of saved battles (digests, shared/game/match-digest.js), as tables: tools/balance.mjs prints them. Pure, for tests.

import { TEAMS, WEAPONS, STRUCTURES, structureName } from '../shared/game/data.js';
import { RACES } from '../shared/races.js';
import { PROFESSIONS } from '../shared/game/professions-data.js';

const div = (a, b) => (b ? a / b : 0);
/** 95 % interval of a share, k of n (Wilson): how sure a win rate from so few games is. */
export function interval(k, n, z = 1.96) {
  if (!n) return [0, 1];
  const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  return [Math.max(0, (c - r) / d), Math.min(1, (c + r) / d)];
}
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0; };

/** Adds everything up. Only finished battles count. */
export function summarize(digests) {
  const done = digests.filter((d) => d.winner === 0 || d.winner === 1);
  const groups = { race: {}, prof: {} }, weapons = {}, built = {};
  for (const d of done) {
    for (const p of d.players) {
      if (p.role !== 'soldier') continue;
      for (const key of ['race', 'prof']) {
        if (!p[key]) continue;
        const g = (groups[key][p[key]] ??= { n: 0, wins: 0, kills: 0, deaths: 0, assists: 0, damage: 0, minutes: 0 });
        g.n++; g.wins += p.team === d.winner ? 1 : 0; g.minutes += d.time / 60;
        for (const f of ['kills', 'deaths', 'assists', 'damage']) g[f] += p[f];
      }
    }
    for (const [id, w] of Object.entries(d.weapons)) { const x = (weapons[id] ??= { kills: 0, secs: 0 }); x.kills += w.kills; x.secs += w.secs; }
    d.teams.forEach((t, i) => { for (const [id, n] of Object.entries(t.built)) { const b = (built[id] ??= { winner: 0, loser: 0 }); b[i === d.winner ? 'winner' : 'loser'] += n; } });
  }
  const n = done.length, wins = [0, 1].map((t) => done.filter((d) => d.winner === t).length), secs = Object.values(weapons).reduce((a, w) => a + w.secs, 0);
  // Who was ahead halfway, and did they win? A game that is decided early is as much a balance matter as one side winning too often.
  const half = done.map((d) => { const r = d.timeline[Math.floor(d.timeline.length / 2)]; return !r || r[2] === r[3] ? null : (r[2] > r[3] ? 0 : 1) === d.winner; }).filter((x) => x !== null);
  const per = (g) => ({ picks: g.n, win: div(g.wins, g.n), kd: div(g.kills, Math.max(1, g.deaths)), kpm: div(g.kills, g.minutes) * 10, dmg: div(g.damage, g.minutes), assists: div(g.assists, g.minutes) * 10 });
  const table = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
  return {
    battles: n, unfinished: digests.length - n, people: done.filter((d) => d.people > 0).length, wins,
    minutes: median(done.map((d) => d.time / 60)), shortest: n ? Math.min(...done.map((d) => d.time / 60)) : 0, longest: n ? Math.max(...done.map((d) => d.time / 60)) : 0,
    halfway: { of: half.length, held: half.filter(Boolean).length },
    race: table(groups.race, per), prof: table(groups.prof, per),
    weapons: table(weapons, (w) => ({ kills: w.kills, held: div(w.secs, secs), rate: w.secs > secs / 1000 ? (w.kills / w.secs) * 600 : null }) // (thrown and placed ones are hardly ever in hand)
   ),
    built: table(built, (b) => ({ winner: div(b.winner, n), loser: div(b.loser, n) })),
  };
}

const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1), f2 = (v) => (Math.round(v * 100) / 100).toFixed(2), pc = (v) => `${Math.round(v * 100)}%`, f0 = (v) => String(Math.round(v));
const SECTIONS = [
  ['prof', 'Professions', (id) => PROFESSIONS[id]?.name ?? id, [['played', 'picks', f0], ['won', 'win', pc], ['K/D', 'kd', f2], ['kills/10 min', 'kpm', f1], ['assists/10 min', 'assists', f1], ['damage/min', 'dmg', f0]], 'kpm'],
  ['race', 'Races', (id) => RACES[id]?.name ?? id, [['played', 'picks', f0], ['won', 'win', pc], ['K/D', 'kd', f2], ['kills/10 min', 'kpm', f1], ['damage/min', 'dmg', f0]], 'kpm'],
  ['weapons', 'Weapons', (id) => WEAPONS[id]?.name ?? id, [['kills', 'kills', f0], ['in hand', 'held', pc], ['kills/10 min in hand', 'rate', (v) => (v === null ? '-' : f1(v))]], 'kills'],
  ['built', 'Buildings per battle', (id) => (STRUCTURES[id] ? structureName(id, 0) : id), [['winner', 'winner', f1], ['loser', 'loser', f1]], 'winner'],
];

function grid(rows) {
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length)));
  return rows.map((r) => `  ${r.map((c, i) => (i ? String(c).padStart(w[i]) : String(c).padEnd(w[i]))).join('   ')}`.trimEnd());
}

/** The report as text; with `before` every figure is shown as "before > now". */
export function report(s, before = null) {
  const out = [], both = (f, a, b) => (before ? (b === undefined ? `- > ${f(a)}` : a === undefined ? `${f(b)} > -` : `${f(b)} > ${f(a)}`) : f(a));
  const head = (x, tag) => {
    const [lo, hi] = interval(x.wins[0], x.battles);
    out.push(`${tag}${x.battles} battles${x.people ? ` (${x.people} with people)` : ''}${x.unfinished ? `, ${x.unfinished} without a winner left out` : ''}`,
      `  ${TEAMS[0].short} won ${x.wins[0]}, ${TEAMS[1].short} won ${x.wins[1]}: ${TEAMS[0].short} wins ${pc(div(x.wins[0], x.battles))} of battles, and with so many of them the true share is likely ${pc(lo)} to ${pc(hi)}`,
      `  length ${f1(x.minutes)} min (${f1(x.shortest)} to ${f1(x.longest)}); whose stronghold was healthier halfway won ${x.halfway.held} of ${x.halfway.of}`);
  };
  if (before) head(before, 'Before: ');
  head(s, before ? 'Now:    ' : '');
  for (const [key, title, name, cols, sort] of SECTIONS) {
    const ids = [...new Set([...Object.keys(s[key]), ...Object.keys(before?.[key] ?? {})])].sort((a, b) => (s[key][b]?.[sort] ?? -1) - (s[key][a]?.[sort] ?? -1));
    if (!ids.length) continue;
    out.push('', title, ...grid([['', ...cols.map((c) => c[0])], ...ids.map((id) => [name(id), ...cols.map(([, k, f]) => both(f, s[key][id]?.[k], before?.[key][id]?.[k]))])]));
  }
  return out.join('\n');
}
