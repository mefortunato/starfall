// Smoke orchestrator (T.2): splits the scenarios of tools/smoke.mjs over --jobs worker processes and reports them in a stable order.
//
// Each worker is `node tools/smoke.mjs --worker ...`: its own servers (ports <port> + 10 * worker + 0..4), its own Chromium (one browser,
// a fresh page and context per scenario), its own state directory <out>/.w<N> (feedback data, sqlite files). Screenshots go to the one
// <out> directory (file names are per scenario). Scenarios are dealt out longest-first by their last measured time (<out>/gate-times.json,
// else the committed tools/gate-weights.json) so the workers finish together; inside a worker they run in declared order, one at a time.

import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { partitionLPT, defaultJobs, extractScenarioNames, parseResultLine, readJson, fmtDuration, isTouchScenario } from './gate-lib.mjs';

/** Runs the smoke suite. `args` is the CLI argument list (without node and script); returns the exit code (0 pass, 1 failures, 2 usage). */
export async function runSmoke(args, scriptUrl) {
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const here = path.dirname(fileURLToPath(scriptUrl));
  const root = path.resolve(here, '..');
  const smokeFile = path.join(here, 'smoke.mjs');
  const all = extractScenarioNames(readFileSync(smokeFile, 'utf8'));
  if (args.includes('--list')) { console.log(all.join('\n')); return 0; }

  const out = path.resolve(opt('out', 'smoke-out'));
  const port = Number(opt('port', 3199));
  const only = opt('only', '');
  // Desktop-first: touch scenarios run only with --phone or when named in --only.
  const wanted = only ? only.split(',').map((x) => x.trim()).filter(Boolean) : all.filter((n) => args.includes('--phone') || !isTouchScenario(n));
  if (!only && !args.includes('--phone')) console.log(`smoke: ${all.filter(isTouchScenario).length} phone/touch scenario(s) skipped (desktop-first; --phone runs them)`);
  const unknown = wanted.filter((n) => !all.includes(n));
  if (unknown.length) { console.error(`unknown scenario(s): ${unknown.join(', ')}\nknown: ${all.join(', ')}`); return 2; }
  const names = all.filter((n) => wanted.includes(n)); // declared order
  const jobs = Math.max(1, Math.min(Number(opt('jobs', process.env.SMOKE_JOBS || defaultJobs(os.availableParallelism?.() || os.cpus().length, os.loadavg()[0]))) || 1, names.length));

  mkdirSync(out, { recursive: true });
  for (const f of readdirSync(out)) if (/^\.w\d+$/.test(f)) rmSync(path.join(out, f), { recursive: true, force: true });
  const timesFile = path.join(out, 'gate-times.json');
  const weights = { ...(readJson(path.join(here, 'gate-weights.json'), {}).smoke || {}), ...(readJson(timesFile, {}).smoke || {}) };
  const median = (() => { const v = Object.values(weights).sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 10; })();
  const buckets = partitionLPT(names, (n) => weights[n] ?? median, jobs);

  const started = Date.now();
  const results = new Map(); // name -> { name, ok, ms, errors, skipped, worker }
  const notes = [];
  const children = [];
  const killAll = () => { for (const c of children) { try { c.kill('SIGTERM'); } catch { /* gone */ } } };
  process.on('exit', killAll);
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { killAll(); process.exit(130); });

  const runWorker = (bucket, w) => new Promise((resolve) => {
    const mine = names.filter((n) => bucket.items.includes(n));
    const wargs = ['tools/smoke.mjs', '--worker', '--out', out, '--port', String(port + w * 10), '--state-dir', path.join(out, `.w${w}`), '--only', mine.join(',')];
    for (const f of ['--artifacts', '--sharp']) if (args.includes(f)) wargs.push(f);
    const child = spawn(process.execPath, wargs, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let buf = '', tail = '';
    const onLine = (line) => {
      const r = parseResultLine(line);
      if (r) {
        results.set(r.name, { ...r, worker: w });
        if (!r.skipped) process.stderr.write(`[w${w}] ${r.ok ? 'ok  ' : 'FAIL'} ${r.name} (${fmtDuration(r.ms)})  ${results.size}/${names.length}\n`);
        return;
      }
      if (/^(ok  |FAIL) /.test(line) || /^\s+(pageerror|console|scenario threw)/.test(line)) return; // the worker's own copy of the result lines
      if (/^(All scenarios passed|\d+ scenario\(s\) failed)/.test(line) || !line.trim()) return;
      notes.push(`[w${w}] ${line}`);
      tail = `${tail}\n${line}`.slice(-1500);
    };
    const feed = (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); } };
    child.stdout.on('data', feed);
    child.stderr.on('data', feed);
    child.on('close', (code) => { if (buf) onLine(buf); resolve({ w, code, mine, tail }); });
  });

  const cpus = os.availableParallelism?.() || os.cpus().length;
  const load = os.loadavg()[0];
  console.log(`smoke: ${names.length} scenario(s) on ${buckets.length} worker(s), ports ${port}+${buckets.length > 1 ? '10*w' : '0'}; load average ${load.toFixed(1)} on ${cpus} cpu(s)`);
  if (load > cpus * 0.6) console.log(`WARNING: the machine is busy (load ${load.toFixed(1)}): the browser scenarios are timing sensitive, so failures may be load flakes. Rerun the failed ones alone with --only, or wait.`);
  const done = await Promise.all(buckets.map((b, w) => runWorker(b, w)));

  // --retry N: failed scenarios run again, one at a time on their own (a worker with a quiet machine share), up to N times. A scenario that
  // passes on a retry is reported as FLAKY and still fails the run unless --retry-ok is given: nothing is hidden.
  const retries = Number(opt('retry', 0)) || 0;
  const flaky = new Map();
  for (let attempt = 1; attempt <= retries; attempt++) {
    const failedNames = names.filter((n) => results.get(n) && !results.get(n).ok && !results.get(n).skipped);
    if (!failedNames.length) break;
    console.log(`\nretry ${attempt}/${retries}: ${failedNames.join(', ')} (alone, one worker)`);
    const first = new Map(failedNames.map((n) => [n, results.get(n)]));
    for (const n of failedNames) results.delete(n);
    await runWorker({ items: failedNames }, buckets.length + attempt);
    for (const n of failedNames) if (results.get(n)?.ok && !flaky.has(n)) flaky.set(n, first.get(n));
  }

  // Report in declared order.
  let failed = 0;
  const lines = [];
  for (const n of names) {
    const r = results.get(n);
    if (r?.skipped) { lines.push(`skip ${n}`); continue; }
    if (r?.ok && flaky.has(n)) { if (!args.includes('--retry-ok')) failed++; lines.push(`FLAKY ${n.padEnd(23)} ${fmtDuration(r.ms).padStart(7)}  passed on retry; first failure: ${flaky.get(n).errors[0] ?? '?'}`); continue; }
    if (r?.ok) { lines.push(`ok   ${n.padEnd(24)} ${fmtDuration(r.ms).padStart(7)}  w${r.worker}`); continue; }
    failed++;
    if (r) lines.push(`FAIL ${n.padEnd(24)} ${fmtDuration(r.ms).padStart(7)}  w${r.worker}\n       ${r.errors.join('\n       ')}`);
    else {
      const d = done.find((x) => x.mine.includes(n));
      lines.push(`FAIL ${n.padEnd(24)}     n/a  no result: worker w${d.w} exited with code ${d.code}${d.tail ? `\n       ${d.tail.trim().split('\n').slice(-6).join('\n       ')}` : ''}`);
    }
  }
  console.log(`\n${lines.join('\n')}`);
  if (notes.length) console.log(`\nworker output:\n${notes.slice(0, 40).map((x) => `  ${x}`).join('\n')}`);
  const wall = Date.now() - started;
  const busy = [...results.values()].reduce((s, r) => s + (r.ms || 0), 0);
  console.log(`\n${failed ? `${failed} scenario(s) FAILED: ${names.filter((n) => (!results.get(n)?.ok && !results.get(n)?.skipped) || (flaky.has(n) && !args.includes('--retry-ok'))).join(', ')}` : 'All scenarios passed'}. ${names.length} scenario(s), ${buckets.length} worker(s), wall ${fmtDuration(wall)}, summed scenario time ${fmtDuration(busy)}. Screenshots in ${out}`);

  // Remember times for the next run's balancing (merged, so a partial run keeps the others).
  const prev = readJson(timesFile, {});
  const smoke = { ...(prev.smoke || {}) };
  for (const r of results.values()) if (r.ok && r.ms) smoke[r.name] = Number((r.ms / 1000).toFixed(1));
  writeFileSync(timesFile, JSON.stringify({ ...prev, smoke }, null, 1));
  return failed ? 1 : 0;
}
