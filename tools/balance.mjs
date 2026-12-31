// Balance work (DESIGN §17.24): plays many battles of bots, saves each as a replay with its figures, and prints what they add up to.
//
//   npm run balance -- [--games 12] [--seed 1] [--soldiers 5] [--minutes 45] [--skill 0.5] [--map passes|braid] [--jobs N] [--out data/balance/latest]
//   npm run balance -- report DIR [DIR ...]        the same figures for battles saved before, e.g. those of a server (data/replays)
//   npm run balance -- ... --before DIR            every figure next to that of an earlier set
//   npm run balance -- ... --people                only battles a person played in
//
// To judge a change: play a set, change the numbers, play the same seeds into another folder with --before. A battle takes one to two
// minutes of one core; a win rate needs dozens of them, which the report says itself. Every battle can be watched on the Replays page.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { summarize, report } from './balance-report.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : d; };
const people = args.includes('--people');

function load(dirs) {
  const out = [];
  for (const dir of dirs) {
    let names;
    try { names = fs.readdirSync(dir).filter((n) => n.endsWith('.json')); } catch { console.error(`No such folder: ${dir}`); process.exit(1); }
    for (const n of names) {
      const d = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8'));
      if (Array.isArray(d.players) && d.weapons && (!people || d.people > 0)) out.push(d);
    }
  }
  return out;
}

async function play(out) {
  const games = Number(opt('games', 12)), first = Number(opt('seed', 1)), jobs = Math.max(1, Math.min(games, Number(opt('jobs', Math.max(1, os.availableParallelism() - 1)))));
  if (fs.existsSync(out) && fs.readdirSync(out).length) { console.error(`${out} already holds battles. Name another folder with --out, so that sets do not mix.`); process.exit(1); }
  fs.mkdirSync(out, { recursive: true });
  let next = first, failed = 0;
  const one = (seed) => new Promise((resolve) => {
    const p = spawn(process.execPath, ['tools/sim.mjs', '--quiet', '--seed', String(seed), '--soldiers', opt('soldiers', '5'), '--minutes', opt('minutes', '45'), '--skill', opt('skill', '0.5'), '--map', opt('map', 'passes'), '--record', path.resolve(out)], { cwd: root });
    let text = '';
    p.stdout.on('data', (d) => { text += d; }); p.stderr.on('data', (d) => { text += d; });
    p.on('close', (code) => { if (code) { failed++; console.error(text.slice(-800)); } console.log(`seed ${seed}: ${/^RESULT .*/m.exec(text)?.[0].slice(7) ?? `failed (${code})`}`); resolve(); });
  });
  await Promise.all(Array.from({ length: jobs }, async () => { while (next < first + games) await one(next++); }));
  return failed;
}

const before = opt('before', null);
let dirs = [], failed = 0;
if (args[0] === 'report') { for (const a of args.slice(1)) { if (a.startsWith('--')) break; dirs.push(a); } } else {
  dirs = [opt('out', 'data/balance/latest')];
  failed = await play(dirs[0]);
}
if (!dirs.length) { console.error('Name the folders to report on.'); process.exit(1); }
console.log(`\n${report(summarize(load(dirs)), before ? summarize(load([before])) : null)}`);
process.exit(failed ? 1 : 0);
