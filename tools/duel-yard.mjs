// Bot against bot in the Duel Yard (DESIGN §17.19, package M.1): how long duels last and how much skill decides.
//   node tools/duel-yard.mjs [--rounds 40] [--seed 1] [--pairs 1-1,3-3,1-2] [--units 1-1]
//   node tools/duel-yard.mjs --matrix 3 [--rounds 60]     every unit against every unit at one level
// Prints, per pair of levels: the first level's wins, contact time, how the blows ended. Exports runYard for the tests.

import { fileURLToPath } from 'node:url';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';

export function runYard({ levels, units, rounds = 40, seed = 1, limit = 120 }) {
  const m = new Match(yardOptions({ seed, levels, units }));
  while (m.duel.rounds < rounds && m.time < rounds * limit) m.tick(0.05);
  const log = m.duel.log, secs = log.map((r) => r.seconds).sort((a, b) => a - b);
  return {
    levels, rounds: log.length, wins: m.duel.wins, double: log.filter((r) => r.winner === null).length,
    median: secs[secs.length >> 1], p10: secs[Math.floor(secs.length * 0.1)], p90: secs[Math.floor(secs.length * 0.9)], stats: m.guard.stats,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const opt = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
  const units = opt('units', '1-1').split('-').map(Number), level = Number(opt('matrix', 0));
  const list = level ? [[1, 1], [2, 2], [3, 3], [1, 2], [1, 3], [2, 3]].map((u) => ({ units: u, levels: [level, level] })) : null;
  const pairs = opt('pairs', '1-1,2-2,3-3,4-4,5-5,2-1,3-2,4-3,5-4,3-1,5-1').split(',').map((s) => s.split('-').map(Number));
  console.log('levels  units  wins      double  seconds p10/median/p90   swings  hit  guarded  held  broken  missed  stopped');
  for (const { levels, units: u } of list ?? pairs.map((levels) => ({ levels, units }))) {
    const r = runYard({ levels, units: u, rounds: Number(opt('rounds', 40)), seed: Number(opt('seed', 1)) }), s = r.stats, pc = (n) => `${Math.round(100 * n / s.swings)}%`.padStart(4);
    console.log(`${levels.join(' v ')}   ${u.join(' v ')}  ${r.wins.join(' - ').padEnd(9)} ${String(r.double).padEnd(7)} ${[r.p10, r.median, r.p90].map((x) => x?.toFixed(1)).join(' / ').padEnd(24)} ${String(s.swings).padEnd(7)}${[s.hits, s.fresh, s.held, s.broken, s.missed, s.stopped].map(pc).join('   ')}`);
  }
}
