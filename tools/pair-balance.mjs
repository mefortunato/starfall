// Race x profession balance table (N.8c, docs/DESIGN.md §17.8): how much each pairing is worth against Terran, the
// neutral reference, in the profession's own job. Two measurements:
//
//   squad (default)  mirror fights on the duel arena (tools/duel.mjs runDuel, real bots on both sides): a pair, the
//                    subject (race x profession) plus a fixed Terran Ravager teammate, against the same pair with a Terran
//                    of the subject's profession in its place. Every seed is fought twice with the sides swapped, so the
//                    only difference is the subject's race. Win rate (draws count half), edge (mean hp left of the
//                    subject's squad minus the other, -1..1), and the subject's damage, kills and healing per fight.
//   matches          (--matches N) N full AI-vs-AI matches (seeded) with every bot's race assigned round-robin so each
//                    pair turns up; per pair: samples, team win rate, kills, damage share and healing share in its team.
//                    Slow (about a minute per match per core) and noisy: a soldier is one of five in a 25-minute match.
//
// Noise: a row of 24 seeds x 2 sides has a standard error of about 7 win% points, and a worker runs its fights one after
// another in one process (module counters such as item ids carry over), so changing one pair can move other rows by a few
// points. Read differences under ~8 points as noise; the targets' bands are narrower than that.
//
// The §17.8 targets, checked on the squad table: core pairs +8..+12 win% over Terran, niche pairs -5..+15, pairs flagged
// `mismatch` clearly below Terran (MISMATCH_BELOW points or more) and no unflagged pair that far below.
//
//   node tools/pair-balance.mjs [--seeds 12] [--seed 1] [--jobs 4] [--only graven.aegis,kestrel] [--matches 0] [--json file]
//
// Exports squadFight / squadRow / checkTargets for tests/pair-balance.test.js.

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { runDuel } from './duel.mjs';
import { RACE_IDS } from '../shared/races.js';
import { PROFESSION_IDS } from '../shared/game/professions-data.js';
import { SYNERGIES } from '../shared/game/synergies-data.js';

/** Targets of §17.8 in win-rate points over the Terran mirror (50%). */
export const TARGETS = { core: [8, 12], niche: [-5, 15] };
/** A mismatch must measure at least this many points below Terran; an unflagged pair must not. */
export const MISMATCH_BELOW = 5;

/** The subject's kit by profession (what the default loadout gives with a mid-game armory). */
const KIT = {
  aegis: { weapon: 'arcblade' },
  lifewright: { weapon: 'arcblade', extra: { mender: true } },
  deadeye: { weapon: 'carbine' },   // the one profession that carries guns
};
const kitOf = (prof) => KIT[prof] ?? { weapon: 'arcblade' };
const spec = (race, prof) => ({ race, prof, brain: 'naive', ...kitOf(prof) });
/** The Terran teammates every squad has (one: the subject is half its squad, so its race shows in the result). */
const MATES = [spec('terran', 'ravager')];

/**
 * One mirror fight: the subject race x prof on `side` (0 or 1), Terran of the same profession opposite. Returns
 * { win (1, 0, 0.5 on a draw), edge (-1..1), fight (s), subj, ref } with subj/ref = { damage, kills, heal, selfHeal }.
 */
export function squadFight(race, prof, seed, side) {
  const a = [spec(race, prof), ...MATES], b = [spec('terran', prof), ...MATES];
  const r = runDuel(seed, side === 0 ? [a, b] : [b, a]);
  const other = 1 - side;
  const win = r.winner === null ? 0.5 : r.winner === side ? 1 : 0;
  return { win, edge: (r.hp[side] - r.hp[other]) / (1 + MATES.length), fight: r.fight, subj: r.soldiers[side][0], ref: r.soldiers[other][0] };
}

/** Aggregates squadFight results of one pair into a table row. */
export function squadRow(key, fights) {
  const n = fights.length, mean = (f) => fights.reduce((s, x) => s + f(x), 0) / n;
  return {
    key, n, win: 100 * mean((x) => x.win), edge: mean((x) => x.edge), fight: mean((x) => x.fight),
    dmg: mean((x) => x.subj.damage), refDmg: mean((x) => x.ref.damage), kills: mean((x) => x.subj.kills),
    heal: mean((x) => x.subj.heal + x.subj.selfHeal), refHeal: mean((x) => x.ref.heal + x.ref.selfHeal),
  };
}

/**
 * Checks rows ({ key, win }) against §17.8. Returns [{ key, tier, delta, ok, why }]: delta = win - the Terran row of the
 * same profession (50 when it was not measured).
 */
export function checkTargets(rows) {
  const by = new Map(rows.map((r) => [r.key, r]));
  return rows.filter((r) => !r.key.startsWith('terran.')).map((r) => {
    const e = SYNERGIES[r.key], prof = r.key.split('.')[1];
    const delta = r.win - (by.get(`terran.${prof}`)?.win ?? 50);
    let ok = true, why = '';
    if (e.mismatch) { ok = delta <= -MISMATCH_BELOW; why = ok ? 'mismatch, below' : 'mismatch not clearly below Terran'; }
    else if (delta <= -MISMATCH_BELOW) { ok = false; why = 'unflagged but clearly below Terran'; }
    else {
      const [lo, hi] = TARGETS[e.tier] ?? [-Infinity, Infinity];
      ok = delta >= lo && delta <= hi;
      why = ok ? 'in range' : `${e.tier} target ${lo}..${hi}`;
    }
    return { key: r.key, tier: e.tier, mismatch: !!e.mismatch, delta, ok, why };
  });
}

// ---------------------------------------------------------------- full matches

async function matchStats(seed) {
  const { Match } = await import('../shared/game/match.js');
  const { SYSTEMS } = await import('../shared/game/systems/index.js');
  const heal = new Map();
  const probe = () => ({ id: 'pair-probe', onHeal(h, q, n) { if (h) heal.set(h, (heal.get(h) ?? 0) + n); } });
  const m = new Match({ seed, soldiers: 5, systems: [...SYSTEMS, probe] });
  const bots = [...m.players.values()].filter((p) => p.bot).sort((a, b) => a.id - b.id);
  bots.forEach((p, i) => { p.race = RACE_IDS[(i + seed) % RACE_IDS.length]; }); // round-robin: every pair turns up over seeds
  for (let i = 0; i < 35 * 60 * 20 && !m.over; i++) m.tick(0.05);
  const team = (t) => bots.filter((p) => p.team === t);
  const sum = (list, f) => list.reduce((s, p) => s + f(p), 0) || 1;
  return bots.map((p) => ({
    key: `${p.race}.${p.prof}`, won: m.over ? Number(m.over.winner === p.team) : 0.5, minutes: m.time / 60,
    kills: p.kills, deaths: p.deaths, dmgShare: p.damage / sum(team(p.team), (q) => q.damage),
    healShare: (heal.get(p) ?? 0) / sum(team(p.team), (q) => heal.get(q) ?? 0),
  }));
}

function matchRows(samples) {
  const by = new Map();
  for (const s of samples) { if (!by.has(s.key)) by.set(s.key, []); by.get(s.key).push(s); }
  return [...by].map(([key, l]) => {
    const n = l.length, mean = (f) => l.reduce((a, x) => a + f(x), 0) / n;
    return { key, n, win: 100 * mean((x) => x.won), kpm: mean((x) => x.kills / x.minutes), dmgShare: mean((x) => x.dmgShare), healShare: mean((x) => x.healShare) };
  }).sort((a, b) => a.key.localeCompare(b.key));
}

// ---------------------------------------------------------------- workers

if (!isMainThread && workerData?.pairBalance) {
  const out = [];
  for (const job of workerData.jobs) {
    if (job.kind === 'squad') out.push({ job, res: squadFight(job.race, job.prof, job.seed, job.side) });
    else out.push({ job, res: await matchStats(job.seed) });
    parentPort.postMessage({ progress: 1 });
  }
  parentPort.postMessage({ done: out });
}

async function runJobs(jobs, nJobs) {
  const chunks = Array.from({ length: nJobs }, () => []);
  jobs.forEach((j, i) => chunks[i % nJobs].push(j));
  let done = 0;
  const results = await Promise.all(chunks.filter((c) => c.length).map((c) => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { pairBalance: true, jobs: c } });
    w.on('message', (msg) => {
      if (msg.progress) { done++; if (process.stderr.isTTY) process.stderr.write(`\r  ${done}/${jobs.length}`); }
      if (msg.done) resolve(msg.done);
    });
    w.on('error', reject);
  })));
  if (process.stderr.isTTY) process.stderr.write('\n');
  return results.flat();
}

// ---------------------------------------------------------------- command line

if (isMainThread && process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
  const seeds = Number(opt('seeds', 12)), seed0 = Number(opt('seed', 1)), nJobs = Number(opt('jobs', Math.max(1, os.cpus().length)));
  const matches = Number(opt('matches', 0)), only = opt('only', null)?.split(',');
  const t0 = performance.now();
  const keys = RACE_IDS.flatMap((r) => PROFESSION_IDS.map((p) => `${r}.${p}`))
    .filter((k) => !only || only.some((x) => k.includes(x)) || k.startsWith('terran.'));
  const out = { squad: [], matches: [] };
  const f1 = (v) => (v >= 0 ? '+' : '') + v.toFixed(1);
  if (seeds > 0) {
    // Terran rows are the mirror itself (50% by symmetry): run them too, as the noise floor.
    const jobs = keys.flatMap((k) => { const [race, prof] = k.split('.'); return Array.from({ length: seeds }, (_, i) => [0, 1].map((side) => ({ kind: 'squad', race, prof, seed: seed0 + i, side }))).flat(); });
    const res = await runJobs(jobs, nJobs);
    const by = new Map();
    for (const { job, res: r } of res) { const k = `${job.race}.${job.prof}`; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    out.squad = keys.map((k) => squadRow(k, by.get(k)));
    const checks = new Map(checkTargets(out.squad).map((c) => [c.key, c]));
    console.log(`Squad mirror (subject + Terran Ravager vs the same with a Terran subject), ${seeds} seeds x 2 sides per pair`);
    console.log('  pair                  tier     win%   vs T   edge   dmg (T)       heal (T)     kills  check');
    for (const r of out.squad) {
      const e = SYNERGIES[r.key], c = checks.get(r.key);
      const tier = (e.tier === 'neutral' ? 'terran' : e.tier) + (e.mismatch ? '!' : '');
      console.log(`  ${r.key.padEnd(21)} ${tier.padEnd(7)} ${r.win.toFixed(0).padStart(5)} ${c ? f1(c.delta).padStart(6) : '     -'} ${f1(r.edge).padStart(6)}`
        + `  ${r.dmg.toFixed(0).padStart(4)} (${r.refDmg.toFixed(0).padStart(4)})  ${r.heal.toFixed(0).padStart(4)} (${r.refHeal.toFixed(0).padStart(4)})  ${r.kills.toFixed(2).padStart(5)}  ${c ? (c.ok ? 'ok' : `MISS: ${c.why}`) : ''}`);
    }
    const tiers = (t) => out.squad.filter((r) => SYNERGIES[r.key].tier === t && !SYNERGIES[r.key].mismatch);
    const avg = (l) => (l.length ? l.reduce((s, r) => s + r.win, 0) / l.length : NaN);
    console.log(`  means: core ${avg(tiers('core')).toFixed(1)}%  niche ${avg(tiers('niche')).toFixed(1)}%  terran ${avg(tiers('neutral')).toFixed(1)}%  mismatch ${avg(out.squad.filter((r) => SYNERGIES[r.key].mismatch)).toFixed(1)}%`
      + ` | noise: one row is ${seeds * 2} fights, a 50% row has a standard error of about ${(50 / Math.sqrt(seeds * 2)).toFixed(0)} points`);
    // Race bodies (races.js hp, size, speed, regen) shift every pair of a race the same way; the synergy table's own share
    // is the pair's distance from its race's mean over the seven professions.
    const raceMean = Object.fromEntries(RACE_IDS.map((race) => { const l = out.squad.filter((r) => r.key.startsWith(`${race}.`)); return [race, l.length ? l.reduce((s, r) => s + r.win, 0) / l.length : NaN]; }));
    console.log(`  race means (win%): ${RACE_IDS.map((race) => `${race} ${raceMean[race].toFixed(1)}`).join('  ')}`);
    console.log(`  synergy share (win% minus the race mean): ${out.squad.filter((r) => !r.key.startsWith('terran.')).map((r) => `${r.key} ${f1(r.win - raceMean[r.key.split('.')[0]])}`).join(', ')}`);
    const bad = [...checks.values()].filter((c) => !c.ok);
    console.log(`  targets: ${checks.size - bad.length} of ${checks.size} pairs in range${bad.length ? ` (out: ${bad.map((c) => c.key).join(', ')})` : ''}`);
  }
  if (matches > 0) {
    const res = await runJobs(Array.from({ length: matches }, (_, i) => ({ kind: 'match', seed: seed0 + i })), nJobs);
    out.matches = matchRows(res.flatMap((x) => x.res));
    console.log(`\nFull AI matches (${matches} seeds from ${seed0}, races round-robin): per pair`);
    console.log('  pair                  n   win%  kills/min  dmg share  heal share');
    for (const r of out.matches) console.log(`  ${r.key.padEnd(21)} ${String(r.n).padStart(2)} ${r.win.toFixed(0).padStart(6)} ${r.kpm.toFixed(2).padStart(9)} ${(100 * r.dmgShare).toFixed(0).padStart(9)}% ${(100 * r.healShare).toFixed(0).padStart(9)}%`);
    for (const race of RACE_IDS) {
      const l = res.flatMap((x) => x.res).filter((x) => x.key.startsWith(`${race}.`)), n = l.length || 1;
      console.log(`  race ${race.padEnd(8)} n ${String(l.length).padStart(3)}  win ${(100 * l.reduce((a, x) => a + x.won, 0) / n).toFixed(0)}%  kills/min ${(l.reduce((a, x) => a + x.kills / x.minutes, 0) / n).toFixed(2)}  deaths/min ${(l.reduce((a, x) => a + x.deaths / x.minutes, 0) / n).toFixed(2)}  dmg share ${(100 * l.reduce((a, x) => a + x.dmgShare, 0) / n).toFixed(0)}%`);
    }
    const terran = out.matches.filter((r) => r.key.startsWith('terran.'));
    if (terran.length) console.log(`  Terran spread across professions: win% ${Math.min(...terran.map((r) => r.win)).toFixed(0)}..${Math.max(...terran.map((r) => r.win)).toFixed(0)} (field mean ${(out.matches.reduce((s, r) => s + r.win * r.n, 0) / out.matches.reduce((s, r) => s + r.n, 0)).toFixed(0)})`);
  }
  const json = opt('json', null);
  if (json) writeFileSync(json, JSON.stringify(out, null, 1));
  console.log(`(${Math.round((performance.now() - t0) / 1000)} s)`);
}
