// Unit test runner (T.2): one `node --test` process per test file, a pool of --jobs of them at a time, longest files first
// (from the last run's times, else the committed tools/gate-weights.json), a stable summary with per-file times.
//
//   node tools/run-tests.mjs [--jobs N] [--files a.test.js,b.test.js] [--top 12] [--times <file>] [--quiet] [--write-weights]
//
// Exit code 1 when any file fails (its output is printed). `npm test` runs this; plain `node --test tests/*.test.js` still works.

import { spawn } from 'node:child_process';
import { readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { orderLongestFirst, runPool, parseTestSummary, readJson, fmtDuration } from './gate-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const flag = (n) => args.includes(`--${n}`);
const jobs = Number(opt('jobs', process.env.TEST_JOBS || os.availableParallelism?.() || os.cpus().length));
const top = Number(opt('top', 10));
const quiet = flag('quiet');
const timesFile = path.resolve(root, opt('times', 'smoke-out/gate-times.json'));
const weightsFile = path.join(root, 'tools/gate-weights.json');

const all = readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.js')).sort();
const wanted = opt('files', '');
const files = wanted ? wanted.split(',').map((f) => path.basename(f)).filter((f) => all.includes(f)) : all;
if (wanted && files.length !== wanted.split(',').length) console.error(`unknown test file in --files: ${wanted}`);

const last = readJson(timesFile, {}).tests || {};
const committed = readJson(weightsFile, {}).tests || {};
const ordered = orderLongestFirst(files, { ...committed, ...last });

const started = Date.now();
const runOne = (file) => new Promise((resolve) => {
  const t0 = Date.now();
  const child = spawn(process.execPath, ['--test', path.join('tests', file)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  child.on('close', (code) => {
    const ms = Date.now() - t0;
    const sum = parseTestSummary(log);
    if (!quiet) process.stderr.write(`${code === 0 ? '.' : 'F'}`);
    resolve({ file, ms, code, log, ...sum });
  });
});

const results = await runPool(ordered, jobs, runOne);
if (!quiet) process.stderr.write('\n');
results.sort((a, b) => a.file.localeCompare(b.file));
const failed = results.filter((r) => r.code !== 0 || r.fail > 0);
const total = results.reduce((s, r) => s + r.tests, 0), pass = results.reduce((s, r) => s + r.pass, 0);
for (const r of failed) console.log(`\n=== FAILED ${r.file} (exit ${r.code}) ===\n${r.log.slice(-6000)}`);
const slow = [...results].sort((a, b) => b.ms - a.ms).slice(0, top);
console.log(`\nslowest files:\n${slow.map((r) => `  ${fmtDuration(r.ms).padStart(7)}  ${r.file} (${r.tests} tests)`).join('\n')}`);
console.log(`\n${results.length} files, ${total} tests, ${pass} passed, ${failed.length ? `${failed.length} FILE(S) FAILED: ${failed.map((r) => r.file).join(', ')}` : '0 failed'}; jobs ${jobs}; wall ${fmtDuration(Date.now() - started)}`);

// Remember the times (per file, seconds) for the next run's ordering; `--write-weights` refreshes the committed table.
const secs = Object.fromEntries(results.map((r) => [r.file, Number((r.ms / 1000).toFixed(2))]));
if (!wanted) {
  mkdirSync(path.dirname(timesFile), { recursive: true });
  writeFileSync(timesFile, JSON.stringify({ ...readJson(timesFile, {}), tests: secs }, null, 1));
  if (flag('write-weights')) writeFileSync(weightsFile, JSON.stringify({ ...readJson(weightsFile, {}), tests: secs }, null, 1) + '\n');
}
process.exit(failed.length ? 1 : 0);
