// Personal perk draft scan (DESIGN §16.5 "Bots", roadmap R.2 / R.4): plays AI-only matches over many seeds and
// reports, across every bot build: levels reached, how often each card was picked, cards never picked, keystone
// shares of builds, build signatures (top two tags) and rerolls. --check exits non-zero unless every card was picked
// at least once and no keystone is in more than 40% of builds (the R.2 acceptance).
//
//   node tools/pperk-draft-scan.mjs [--seeds 20] [--from 1] [--minutes 35] [--soldiers 5] [--jobs 4] [--check] [--json]

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : def; };

async function play({ seed, minutes, soldiers }) {
  const { Match } = await import('../shared/game/match.js');
  const { SYSTEMS } = await import('../shared/game/systems/index.js');
  const { buildOf } = await import('./pperk-summary.mjs');
  const m = new Match({ seed, soldiers, systems: SYSTEMS, log: () => {} });
  const end = minutes * 60 * 20;
  for (let i = 0; i < end && !m.over; i++) m.tick(0.05);
  const builds = [...m.players.values()].filter((p) => p.role === 'soldier').map((p) => ({
    prof: p.prof, style: p.bot?.style, level: m.pperks.level(p), owned: m.pperks.owned(p), sig: buildOf(m, p).signature,
    rerollsUsed: Math.floor(m.pperks.level(p) / 5) - m.pperks.rerolls(p),
  }));
  return { seed, time: m.time, over: !!m.over, builds };
}

if (!isMainThread) {
  play(workerData).then((r) => parentPort.postMessage(r));
} else {
  const seeds = opt('seeds', 20), from = opt('from', 1), minutes = opt('minutes', 35), soldiers = opt('soldiers', 5);
  const jobs = Math.max(1, opt('jobs', Math.min(4, os.cpus().length)));
  const { CARDS, CARDS_BY_ID } = await import('../shared/game/personal-perks-data.js');
  const queue = Array.from({ length: seeds }, (_, i) => from + i);
  const results = [];
  await Promise.all(Array.from({ length: jobs }, async () => {
    while (queue.length) {
      const seed = queue.shift();
      const r = await new Promise((res, rej) => {
        const w = new Worker(new URL(import.meta.url), { workerData: { seed, minutes, soldiers } });
        w.once('message', res); w.once('error', rej);
      });
      results.push(r);
      if (!args.includes('--json')) process.stderr.write(`seed ${seed}: ${Math.round(r.time / 60)} min, levels ${r.builds.map((b) => b.level).join(' ')}\n`);
    }
  }));
  const builds = results.flatMap((r) => r.builds);
  const picks = Object.fromEntries(CARDS.map((c) => [c.id, 0]));
  const holders = Object.fromEntries(CARDS.map((c) => [c.id, 0]));
  for (const b of builds) {
    for (const id of b.owned) picks[id]++;
    for (const id of new Set(b.owned)) holders[id]++;
  }
  const never = CARDS.filter((c) => !picks[c.id]).map((c) => c.id);
  const keystones = CARDS.filter((c) => c.kind === 'keystone').map((c) => [c.id, holders[c.id] / builds.length]);
  const levels = builds.map((b) => b.level).sort((a, b) => a - b);
  const sigs = {};
  for (const b of builds) sigs[b.sig] = (sigs[b.sig] ?? 0) + 1;
  const pct = (x) => `${Math.round(x * 100)}%`;
  const summary = {
    seeds: results.length, builds: builds.length,
    level: { avg: +(levels.reduce((a, b) => a + b, 0) / levels.length).toFixed(1), median: levels[levels.length >> 1], max: levels[levels.length - 1], min: levels[0] },
    matchMinutes: +(results.reduce((a, r) => a + r.time, 0) / results.length / 60).toFixed(1),
    never, keystones: Object.fromEntries(keystones.map(([id, s]) => [id, +s.toFixed(3)])),
    keystonesPerBuild: +(builds.reduce((a, b) => a + b.owned.filter((id) => CARDS_BY_ID[id].kind === 'keystone').length, 0) / builds.length).toFixed(2),
    signatures: Object.keys(sigs).length, rerolls: builds.reduce((a, b) => a + b.rerollsUsed, 0), picks,
  };
  if (args.includes('--json')) console.log(JSON.stringify(summary));
  else {
    console.log(`${summary.seeds} seeds, ${summary.builds} builds, matches ${summary.matchMinutes} min on average`);
    console.log(`levels: avg ${summary.level.avg}, median ${summary.level.median}, min ${summary.level.min}, max ${summary.level.max}`);
    console.log(`keystones per build ${summary.keystonesPerBuild}: ${keystones.map(([id, s]) => `${id} ${pct(s)}`).join(', ')}`);
    console.log(`build signatures: ${summary.signatures} distinct (${Object.entries(sigs).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([s, n]) => `${s} ${n}`).join(', ')})`);
    console.log(`bot rerolls: ${summary.rerolls}`);
    console.log(`least picked: ${Object.entries(picks).sort((a, b) => a[1] - b[1]).slice(0, 10).map(([id, n]) => `${id} ${n}`).join(', ')}`);
    console.log(`never picked: ${never.join(', ') || 'none'}`);
  }
  if (args.includes('--check')) {
    const bad = [];
    if (never.length) bad.push(`never picked: ${never.join(', ')}`);
    for (const [id, s] of keystones) if (s > 0.4) bad.push(`${id} in ${pct(s)} of builds`);
    if (bad.length) { console.error(`FAIL ${bad.join('; ')}`); process.exit(1); }
    console.log('PASS every card picked; no keystone in more than 40% of builds');
  }
}
