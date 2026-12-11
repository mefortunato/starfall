// Compares two motion-capture output directories (metrics.json): for each race and steady scenario the others' view
// against the local body (hand swing, pelvis bob, step rhythm) and the key transition numbers.
// Usage: node tools/motion-compare.mjs <dirA> <dirB> [--out file]
import fs from 'node:fs';
const [a, b] = process.argv.slice(2, 4);
const load = (d) => JSON.parse(fs.readFileSync(`${d}/metrics.json`, 'utf8'));
const A = load(a), B = load(b), lines = [];
const find = (M, race, sc) => M.find((m) => m.race === race && m.scenario === sc);
const ratio = (m, k) => (m?.others?.[k] && m?.local?.[k] ? (m.others[k] / m.local[k]).toFixed(2) : '-');
lines.push('others/local ratios (1.00 = identical; target within 0.9-1.1): handSwingM, pelvisBobM, cycleS');
for (const race of ['terran', 'graven', 'lumen', 'kestrel']) for (const sc of ['jog', 'sprint']) {
  const x = find(A, race, sc), y = find(B, race, sc);
  lines.push(`${race} ${sc}: before ${['handSwingM', 'pelvisBobM', 'cycleS'].map((k) => ratio(x, k)).join(' / ')}   after ${['handSwingM', 'pelvisBobM', 'cycleS'].map((k) => ratio(y, k)).join(' / ')}`);
}
lines.push('', 'local body: handSwingM / pelvisBobM / stepsAfterRelease / maxBackLeanDeg / turn pivotSteps, slideM (before -> after)');
for (const race of ['terran', 'graven', 'lumen', 'kestrel']) {
  for (const sc of ['jog', 'sprint']) {
    const x = find(A, race, sc), y = find(B, race, sc);
    const f = (m) => `${m?.local?.handSwingM}/${m?.local?.pelvisBobM}/${m?.startStop?.stepsAfterRelease}/${m?.startStop?.maxBackLeanDeg}`;
    lines.push(`${race} ${sc}: ${f(x)} -> ${f(y)}`);
  }
  const x = find(A, race, 'turn')?.turn, y = find(B, race, 'turn')?.turn;
  lines.push(`${race} turn: steps ${x?.pivotSteps}, slide ${x?.slideM} m -> steps ${y?.pivotSteps}, slide ${y?.slideM} m`);
}
console.log(lines.join('\n'));
const o = process.argv.indexOf('--out'); if (o > 0) fs.writeFileSync(process.argv[o + 1], lines.join('\n') + '\n');
