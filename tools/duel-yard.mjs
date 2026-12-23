// Bot against bot in the Duel Yard (DESIGN §17.19, package M.1): how long duels last and how much skill decides.
//   node tools/duel-yard.mjs [--rounds 40] [--seed 1] [--pairs 1-1,3-3,1-2] [--units 1-1]
//   node tools/duel-yard.mjs --extras aegis1-none   with a profession's extra (name + rank); both sides are played in turn; --gap 5|12|20|40: metres apart at the start
//   node tools/duel-yard.mjs --pairings 2 [--rounds 100]   every profession's extra against every other at that rank: the row's share of wins, levels 3 and 5 together
//   node tools/duel-yard.mjs --matrix 3 [--rounds 60]     every unit against every unit at one level
// Prints, per pair of levels: the first level's wins, contact time, how the blows ended. Exports runYard for the tests.

import { fileURLToPath } from 'node:url';
import { Match } from '../shared/game/match.js';
import { EXTRAS } from '../shared/game/extras-data.js';
import { yardOptions } from '../shared/game/systems/duel.js';

export function runYard({ levels, units, extras, gap, rounds = 40, seed = 1, limit = 120 }) {
  const m = new Match(yardOptions({ seed, levels, units, extras, gap }));
  while (m.duel.rounds < rounds && m.time < rounds * limit) m.tick(0.05);
  const log = m.duel.log, secs = log.map((r) => r.seconds).sort((a, b) => a - b);
  return {
    levels, rounds: log.length, wins: m.duel.wins, double: log.filter((r) => r.winner === null).length,
    median: secs[secs.length >> 1], p10: secs[Math.floor(secs.length * 0.1)], p90: secs[Math.floor(secs.length * 0.9)], stats: m.guard.stats, used: m.extras.used,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
  const units = opt('units', '1-1').split('-').map(Number), level = Number(opt('matrix', 0));
  const extra = (s) => { const x = /^([a-z]+)([123])$/.exec(s); return x && x[1] !== 'none' ? { prof: x[1], rank: +x[2] } : null; };
  if (opt('pairings')) {
    const rank = Number(opt('pairings')), ids = [...Object.keys(EXTRAS), null], n = Number(opt('rounds', 100)), gap = Number(opt('gap', 12)), side = (id) => id && { prof: id, rank };
    console.log(`rank ${rank}`.padEnd(13) + ids.map((x) => (x ?? 'none').slice(0, 7).padStart(9)).join(''));
    for (const a of ids.slice(0, -1)) {
      let line = a.padEnd(13);
      for (const b of ids) {
        if (a === b) { line += '-'.padStart(9); continue; }
        let w = 0, all = 0;
        for (const lv of [3, 5]) for (const flip of [0, 1]) { const r = runYard({ levels: [lv, lv], units, rounds: n, gap, seed: 10 * lv + flip, extras: flip ? [side(b), side(a)] : [side(a), side(b)] }); w += r.wins[flip]; all += r.wins[0] + r.wins[1]; }
        const share = Math.round(100 * w / all); line += `${share}${b && (share < 40 || share > 60) ? '!' : ' '}`.padStart(9);
      }
      console.log(line);
    }
    process.exit(0);
  }
  if (opt('extras')) {      // one line per pair: a,b,c compared with every level given
    for (const pair of opt('extras').split(',')) for (const lv of opt('levels', '3,5').split(',').map(Number)) {
      const [a, b] = pair.split('-').map(extra), n = Number(opt('rounds', 40)), seed = Number(opt('seed', 1)), o = { levels: [lv, lv], units, rounds: n, gap: Number(opt('gap', 12)) };
      const x = runYard({ ...o, extras: [a, b], seed }), y = runYard({ ...o, extras: [b, a], units: [...units].reverse(), seed: seed + 1 }), w = [x.wins[0] + y.wins[1], x.wins[1] + y.wins[0]];
      console.log(`${pair.padEnd(26)} L${lv}  ${w.join(' - ').padEnd(9)} ${Math.round(100 * w[0] / (w[0] + w[1]))}%  ${x.median.toFixed(1)} s  ${JSON.stringify(x.used).replaceAll('extra.', '')}`);
    }
    process.exit(0);
  }
  const list = level ? [[1, 1], [2, 2], [3, 3], [1, 2], [1, 3], [2, 3]].map((u) => ({ units: u, levels: [level, level] })) : null;
  const pairs = opt('pairs', '1-1,2-2,3-3,4-4,5-5,2-1,3-2,4-3,5-4,3-1,5-1').split(',').map((s) => s.split('-').map(Number));
  console.log('levels  units  wins      double  seconds p10/median/p90   swings  hit  guarded  held  broken  missed  stopped');
  for (const { levels, units: u } of list ?? pairs.map((levels) => ({ levels, units }))) {
    const r = runYard({ levels, units: u, rounds: Number(opt('rounds', 40)), seed: Number(opt('seed', 1)) }), s = r.stats, pc = (n) => `${Math.round(100 * n / s.swings)}%`.padStart(4);
    console.log(`${levels.join(' v ')}   ${u.join(' v ')}  ${r.wins.join(' - ').padEnd(9)} ${String(r.double).padEnd(7)} ${[r.p10, r.median, r.p90].map((x) => x?.toFixed(1)).join(' / ').padEnd(24)} ${String(s.swings).padEnd(7)}${[s.hits, s.fresh, s.held, s.broken, s.missed, s.stopped].map(pc).join('   ')}`);
  }
}
