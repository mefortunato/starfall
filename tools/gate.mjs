// The full merge gate in the fastest safe order (T.2): unit tests + AI-only sim + production build, then the parallel browser smoke,
// then the HUD overlap audit, with a one-screen summary. Same checks as `npm run check` + `npm run smoke` +
// `node tools/hud-overlap.mjs`; nothing is skipped.
//
//   node tools/gate.mjs [--overlap] [--jobs N] [--smoke-jobs N] [--only unit,sim,build,smoke,hud] [--port 3199] [--hud-moved] [--verbose] [--phone]
//
// Order: phase 1 (deterministic, CPU bound, no timing sensitivity): unit tests, sim and build all at once. Phase 2 (headless Chromium on
// software GL, timing sensitive): the smoke workers, alone. Phase 3: the HUD audit (soldier and commander views as two processes). --overlap starts
// everything at once: fastest, but the browser scenarios then compete with the unit tests for the cores, so expect more timing flakes.
// Each stage's full output goes to <out>/gate/<stage>.log; a failing stage's tail is printed. Exit code 1 when any stage failed.

import { spawn } from 'node:child_process';
import { mkdirSync, createWriteStream, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fmtDuration, defaultJobs, failureExcerpt } from './gate-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const cpus = os.availableParallelism?.() || os.cpus().length;
const out = path.resolve(opt('out', 'smoke-out'));
const logDir = path.join(out, 'gate');
mkdirSync(logDir, { recursive: true });
const port = Number(opt('port', 3199));
const overlap = args.includes('--overlap');
const phone = args.includes('--phone') ? ['--phone'] : []; // desktop-first: phone/touch smoke and HUD sizes only on request
const smokeJobs = opt('smoke-jobs', String(defaultJobs(cpus)));
const only = opt('only', '').split(',').filter(Boolean);
const node = process.execPath;

/** A stage is one or more processes that must all exit 0. `key`: the line of output worth showing in the summary. */
const STAGES = [
  { id: 'unit', phase: 1, cmds: [[node, 'tools/run-tests.mjs', '--jobs', opt('jobs', String(cpus)), '--quiet', '--top', '5']], key: /^\d+ files, \d+ tests/ },
  { id: 'sim', phase: 1, cmds: [[node, 'tools/sim.mjs', '--quiet', '--expect-end']], key: /^RESULT / },
  { id: 'build', phase: 1, cmds: [[node, 'node_modules/vite/bin/vite.js', 'build']], key: /built in/ },
  { id: 'smoke', phase: 2, cmds: [[node, 'tools/smoke.mjs', '--jobs', smokeJobs, '--port', String(port), '--out', out, ...phone]], key: /^(All scenarios passed|\d+ scenario\(s\) FAILED)/ },
  { id: 'hud', phase: 3, cmds: [
    [node, 'tools/hud-overlap.mjs', '--only', 'soldier', '--port', String(port + 200), '--out', path.join(out, 'hud'), ...(args.includes('--hud-moved') ? ['--moved'] : []), ...phone],
    [node, 'tools/hud-overlap.mjs', '--only', 'commander', '--port', String(port + 210), '--out', path.join(out, 'hud'), ...(args.includes('--hud-moved') ? ['--moved'] : []), ...phone],
  ], key: /^HUD overlap audit/ },
].filter((s) => !only.length || only.includes(s.id));

const children = new Set();
const killAll = () => { for (const c of children) { try { c.kill('SIGTERM'); } catch { /* gone */ } } };
process.on('exit', killAll);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { killAll(); process.exit(130); });

function runStage(stage) {
  const t0 = Date.now();
  const log = createWriteStream(path.join(logDir, `${stage.id}.log`));
  return Promise.all(stage.cmds.map((cmd, i) => new Promise((resolve) => {
    const c = spawn(cmd[0], cmd.slice(1), { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    children.add(c);
    if (stage.cmds.length > 1) log.write(`--- process ${i + 1}: ${cmd.slice(1).join(' ')}\n`);
    c.stdout.on('data', (d) => log.write(d));
    c.stderr.on('data', (d) => log.write(d));
    c.on('close', (code) => { children.delete(c); resolve(code); });
  }))).then((codes) => new Promise((resolve) => log.end(() => {
    const text = readFileSync(path.join(logDir, `${stage.id}.log`), 'utf8');
    const keyLine = text.split('\n').filter((l) => stage.key.test(l)).slice(-2).join(' | ');
    resolve({ id: stage.id, ok: codes.every((c) => c === 0), ms: Date.now() - t0, codes, keyLine, text });
  })));
}

const started = Date.now();
const results = [];
const note = (r) => console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.id.padEnd(6)} ${fmtDuration(r.ms).padStart(7)}  ${r.keyLine}`);
if (overlap) {
  for (const r of await Promise.all(STAGES.map(async (s) => { const r = await runStage(s); note(r); return r; }))) results.push(r);
} else {
  for (const phase of [1, 2, 3]) {
    const rs = await Promise.all(STAGES.filter((s) => s.phase === phase).map(async (s) => { const r = await runStage(s); note(r); return r; }));
    results.push(...rs);
  }
}
results.sort((a, b) => STAGES.findIndex((s) => s.id === a.id) - STAGES.findIndex((s) => s.id === b.id));

const bad = results.filter((r) => !r.ok);
for (const r of bad) console.log(`\n=== ${r.id} FAILED (exit ${r.codes.join(',')}); full log ${path.join(logDir, `${r.id}.log`)}\n${(args.includes('--verbose') ? r.text.trim().split('\n').slice(-40) : failureExcerpt(r.text)).join('\n')}`);
console.log(`\n${'stage'.padEnd(8)}${'time'.padStart(8)}  status`);
for (const r of results) console.log(`${r.id.padEnd(8)}${fmtDuration(r.ms).padStart(8)}  ${r.ok ? 'passed' : 'FAILED'}`);
console.log(`\ngate ${bad.length ? `FAILED (${bad.map((r) => r.id).join(', ')})` : 'PASSED'} in ${fmtDuration(Date.now() - started)}${overlap ? ' (overlapped)' : ''}. Logs and screenshots: ${out}`);
process.exit(bad.length ? 1 : 0);
