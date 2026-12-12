// Records the 20 Hz snapshot streams of a few real bots from a headless Match (the same numbers a client receives) as a
// fixture for tests/locomotion-transitions.test.js: bots start, stop and reverse far more than people do, and the
// animation has to look right for them.   node tools/bot-stream-fixture.mjs [--seed 7] [--from 180] [--seconds 40]
import fs from 'node:fs';
import { Match } from '../shared/game/match.js';
import { SYSTEMS } from '../shared/game/systems/index.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
const seed = opt('seed', 7), from = opt('from', 180), seconds = opt('seconds', 40);
const match = new Match({ seed, soldiers: 5, skill: 0.5, settings: { gearBudget: 0, workers: true }, systems: [...SYSTEMS], log: () => {} });
const streams = new Map();
const r2 = (x) => Math.round(x * 100) / 100;
for (let i = 0; i < (from + seconds) * 20; i++) {
  match.tick(0.05);
  if (i < from * 20) continue;
  for (const p of match.players.values()) {
    if (!p.bot || p.role !== 'soldier') continue;
    const S = streams.get(p.id) || streams.set(p.id, { race: p.race, s: [], dead: false }).get(p.id);
    if (!p.alive) { S.dead = true; continue; }
    if (S.dead) continue;                                  // keep the first life only
    S.s.push([i * 50, r2(p.pos.x), r2(p.pos.y), r2(p.pos.z), r2(p.yaw + Math.PI), p.anim]);
  }
}
const best = [...streams.values()].sort((a, b) => b.s.length - a.s.length).slice(0, 4);
fs.writeFileSync(new URL('../tests/fixtures/bot-streams.json', import.meta.url), JSON.stringify({ seed, from, streams: best }));
console.log(best.map((b) => `${b.race}: ${b.s.length} snapshots`).join(', '));
