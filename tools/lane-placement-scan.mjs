// Scans many seeded lane maps for placement overlaps with the Control Fields (roadmap L.1 follow-up): a well within 40 m,
// an outpost within 50 m or a nest within 40 m of a field's tower (the thresholds of tests/lanes.test.js).
// Usage: node tools/lane-placement-scan.mjs [count=200] [--random]   (--random: 32-bit seeds like a lobby draws, not i*7919+1)
import { generateMap } from '../shared/game/map.js';

const count = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 200);
const random = process.argv.includes('--random');
const d = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
let bad = 0;
for (let i = 0; i < count; i++) {
  const seed = random ? Math.imul(i + 1, 2654435761) >>> 0 : i * 7919 + 1;
  const m = generateMap(seed);
  const issues = [];
  for (const f of m.fields) {
    for (const w of m.wells) if (d(w, f) < 40) issues.push(`well ${w.id} / field ${f.id} ${d(w, f).toFixed(0)} m`);
    for (const o of m.outposts) if (d(o, f) < 50) issues.push(`outpost ${o.id} / field ${f.id} ${d(o, f).toFixed(0)} m`);
    for (const n of m.nests) if (d(n, f) < 40) issues.push(`nest ${n.id} / field ${f.id} ${d(n, f).toFixed(0)} m`);
  }
  if (issues.length) { bad++; console.log(seed, issues.join('; ')); }
}
console.log(`${bad}/${count} seeds with overlaps`);
process.exitCode = bad ? 1 : 0;
