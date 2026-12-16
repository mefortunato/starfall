// Pure helpers for the merge-gate tooling (T.2): scheduling work across workers, mapping changed paths to test files and
// smoke scenarios, parsing the test runner's output. No I/O except `buildImportGraph`, which reads source files.
// Tests: tests/gate-lib.test.js. Used by tools/run-tests.mjs, tools/smoke.mjs, tools/check-quick.mjs and tools/gate.mjs.

import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Longest-processing-time-first partition of `items` into `jobs` buckets, balancing the sum of `weightOf(item)`.
 * Deterministic (ties keep input order). Returns an array of `{ items, load }`, empty buckets dropped.
 */
export function partitionLPT(items, weightOf, jobs) {
  const n = Math.max(1, Math.min(jobs | 0 || 1, items.length || 1));
  const buckets = Array.from({ length: n }, () => ({ items: [], load: 0 }));
  const order = items.map((it, i) => ({ it, i, w: Math.max(0, Number(weightOf(it)) || 0) })).sort((a, b) => b.w - a.w || a.i - b.i);
  for (const { it, w } of order) {
    let best = buckets[0];
    for (const b of buckets) if (b.load < best.load || (b.load === best.load && b.items.length < best.items.length)) best = b;
    best.items.push(it);
    best.load += w;
  }
  return buckets.filter((b) => b.items.length);
}

/** Longest first: the order a dynamic worker pool should take items in. Unknown weights count as the median. */
export function orderLongestFirst(items, weights = {}) {
  const known = Object.values(weights).filter((v) => v > 0).sort((a, b) => a - b);
  const median = known.length ? known[known.length >> 1] : 1;
  const w = (it) => (weights[it] > 0 ? weights[it] : median);
  return items.map((it, i) => ({ it, i })).sort((a, b) => w(b.it) - w(a.it) || a.i - b.i).map((x) => x.it);
}

/** Runs `worker(item)` over `items` with at most `concurrency` in flight, taking items in order. Resolves with the results in item order. */
export async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  const lane = async () => { while (next < items.length) { const i = next++; results[i] = await worker(items[i], i); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency | 0 || 1, items.length)) }, lane));
  return results;
}

/**
 * Default parallelism for browser workers: leave one core to the servers and the runner, never more than three Chromiums (software GL is
 * CPU hungry; measured on 4 cores: 3 workers pass, 4 flake), and give up a core per unit of load already on the machine (other
 * sessions' test runs make the timing-sensitive scenarios flake). `load` is the 1-minute load average, when known.
 */
export function defaultJobs(cpus, load = 0) {
  const c = cpus | 0 || 1;
  return Math.max(1, Math.min(3, c - 1, Math.round(c - 0.5 - Math.max(0, load))));
}

/** Scenario names declared in smoke.mjs source: `scenario(browser, 'name', ...)` (also behind `else`/`if`). */
export function extractScenarioNames(source) {
  const names = [];
  for (const m of source.matchAll(/\bscenario\(\s*browser\s*,\s*'([^']+)'/g)) if (!names.includes(m[1])) names.push(m[1]);
  return names;
}

/** `[ok|FAIL] name (12.3s)` lines are the workers' report format; the machine-readable twin is `@@result {json}`. */
export const RESULT_PREFIX = '@@result ';
export function formatResultLine(r) { return `${RESULT_PREFIX}${JSON.stringify(r)}`; }
export function parseResultLine(line) {
  if (!line.startsWith(RESULT_PREFIX)) return null;
  try { return JSON.parse(line.slice(RESULT_PREFIX.length)); } catch { return null; }
}

/** Counts from node's spec reporter summary (`ℹ tests 12`, `ℹ pass 12`, `ℹ fail 0`) or TAP (`# tests 12`). */
export function parseTestSummary(text) {
  const get = (k) => {
    const m = text.match(new RegExp(`^(?:ℹ|#) ${k} (\\d+)\\s*$`, 'm'));
    return m ? Number(m[1]) : 0;
  };
  return { tests: get('tests'), pass: get('pass'), fail: get('fail'), cancelled: get('cancelled'), skipped: get('skipped') };
}

/** Static import specifiers of a JS source (import/export ... from 'x', import 'x', import('x')). */
export function importSpecifiers(source) {
  const out = new Set();
  for (const m of source.matchAll(/(?:^|[\s;}])(?:import|export)\s+(?:[^'"`;]*?\sfrom\s+)?['"]([^'"]+)['"]/g)) out.add(m[1]);
  for (const m of source.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) out.add(m[1]);
  return [...out];
}

/** Resolves a relative specifier from `fromFile` to a repo-relative posix path that `exists`, or null. */
export function resolveImport(fromFile, spec, exists) {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), spec));
  for (const cand of [base, `${base}.js`, `${base}.mjs`, `${base}/index.js`]) if (exists(cand)) return cand;
  return null;
}

/**
 * Transitive local import closure of each entry file. `read(file)` returns the source or null; returns Map(entry -> Set(files incl. itself)).
 */
export function buildImportGraph(entries, read, exists = (f) => read(f) !== null) {
  const direct = new Map();
  const depsOf = (f) => {
    if (direct.has(f)) return direct.get(f);
    const src = read(f);
    const deps = src === null ? [] : importSpecifiers(src).map((s) => resolveImport(f, s, exists)).filter(Boolean);
    direct.set(f, deps);
    return deps;
  };
  const closure = new Map();
  for (const entry of entries) {
    const seen = new Set([entry]);
    const stack = [entry];
    while (stack.length) for (const d of depsOf(stack.pop())) if (!seen.has(d)) { seen.add(d); stack.push(d); }
    closure.set(entry, seen);
  }
  return closure;
}

/**
 * Files a test reads by name rather than by import (fixtures, client HTML, docs, source read as text): every quoted path-like string with a
 * known extension, as a repo-relative path (a bare or ./-relative mention is taken relative to tests/).
 */
export function fixtureMentions(source) {
  const out = new Set();
  for (const m of source.matchAll(/['"`]((?:\.{1,2}\/)*(?:[\w.-]+\/)*[\w.-]+\.(?:js|mjs|json|html|css|md|glb|png|txt))['"`]/g)) {
    const clean = m[1].replace(/^(?:\.{1,2}\/)+/, '');
    if (!clean.includes('/')) continue; // a bare file name says nothing about where it lives
    out.add(/^(?:shared|client|server|tools|docs|tests|artifacts)\//.test(clean) ? clean : `tests/${clean}`);
  }
  return [...out];
}

/**
 * Test files to run for a set of changed repo-relative paths.
 * - a changed test file runs itself; a changed source file runs every test whose import closure contains it;
 * - changed fixtures run the tests that mention them;
 * - the lock file (`alwaysAll`) means everything; so does a dependency change in package.json (the caller adds `package-lock.json` then);
 * - paths no test depends on (docs, README, smoke script) map to nothing.
 * Returns `{ files: sorted test files, all: boolean, reason }`.
 */
export function testsForChanges(changed, testFiles, closure, mentions = new Map(), { alwaysAll = ['package-lock.json'] } = {}) {
  const set = new Set();
  const norm = changed.map((c) => c.replace(/\\/g, '/'));
  if (norm.some((c) => alwaysAll.includes(c))) return { files: [...testFiles].sort(), all: true, reason: 'the lock file or the dependencies changed' };
  for (const c of norm) {
    if (testFiles.includes(c)) { set.add(c); continue; }
    for (const t of testFiles) {
      if (closure.get(t)?.has(c)) set.add(t);
      else if (mentions.get(t)?.includes(c)) set.add(t);
    }
  }
  return { files: [...set].sort(), all: false, reason: `${norm.length} changed path(s)` };
}

/** Scenarios that always run in quick mode: one soldier, one commander, the end of a match, the HUD layout. */
export const QUICK_SMOKE_BASE = ['solo-soldier', 'solo-commander', 'end-screen', 'hud-layout'];

/** Phone and touch smoke scenarios (`*-phone`, `*-mobile`, `*-landscape`). The game is desktop-first (owner decision 2026-12-14), so
 * they are left out of the default smoke run, the gate and check:quick; `--phone`, or naming them in `--only`, runs them. */
export const isTouchScenario = (name) => /-(phone|mobile|landscape)$/.test(name);

/**
 * Smoke scenarios for changed client/shared paths in quick mode: the base subset plus every scenario whose name shares a
 * stem with a changed file (client/src/minimap.js -> minimap, minimap-mobile, minimap-explore; systems/vault-ui.js -> vault*).
 * Only client, shared-view and server files select scenarios; tests, docs and tools do not.
 */
export function smokeForChanges(changed, scenarioNames, base = QUICK_SMOKE_BASE) {
  const picked = new Set(base.filter((n) => scenarioNames.includes(n)));
  let touchesClient = false;
  for (const c of changed.map((x) => x.replace(/\\/g, '/'))) {
    if (!/^(client|server)\//.test(c) && !/^shared\//.test(c)) continue;
    touchesClient = true;
    const stem = path.posix.basename(c).replace(/\.[^.]+$/, '').replace(/-(ui|data|view|client)$/, '');
    if (stem.length < 4) continue;
    for (const n of scenarioNames) if (n === stem || n.startsWith(`${stem}-`) || stem.startsWith(`${n}-`) || (stem.length >= 5 && n.startsWith(stem))) picked.add(n);
  }
  return { names: scenarioNames.filter((n) => picked.has(n)), touchesClient };
}

/** Reads `file` as JSON, or `fallback` when it is missing or broken. */
export function readJson(file, fallback) {
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback; } catch { return fallback; }
}

/** Seconds with one decimal; minutes above 90 s. */
export function fmtDuration(ms) {
  const s = ms / 1000;
  return s >= 90 ? `${Math.floor(s / 60)}m${String(Math.round(s % 60)).padStart(2, '0')}s` : `${s.toFixed(1)}s`;
}

/**
 * Cheap source rules for quick mode (CLAUDE.md "Rules of the codebase"), on one file's text; returns problem strings.
 * - shared/ code never calls Math.random() (determinism: use the seeded mulberry32);
 * - no merge-conflict markers anywhere; no `debugger;` statements or `.only(` left in tests.
 */
export function lintSource(file, src) {
  const problems = [];
  const lines = src.split('\n');
  lines.forEach((line, i) => {
    const at = `${file}:${i + 1}`;
    if (/^(<{7} |={7}$|>{7} )/.test(line)) problems.push(`${at}: merge conflict marker`);
    const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
    if (/^shared\//.test(file) && /\bMath\.random\s*\(/.test(code)) problems.push(`${at}: Math.random() in shared code (use the seeded mulberry32)`);
    if (/\.(js|mjs)$/.test(file) && /^\s*debugger\s*;?\s*$/.test(line)) problems.push(`${at}: debugger statement`);
    if (/^tests\//.test(file) && /\b(test|describe|it)\.only\s*\(/.test(code)) problems.push(`${at}: .only() would silently skip the other tests`);
  });
  return problems;
}

/**
 * The lines of a stage log worth showing when it failed: smoke `FAIL`/`FLAKY` lines with their two-space-indented
 * error lines, test-runner `=== FAILED` headers, `not ok` lines and error/assertion messages. Debug lines (four or more
 * spaces, the per-scenario JSON dumps) are left out, so a failed gate costs a reader a few lines instead of a screen.
 * Falls back to the last `fallback` lines when nothing matches. `max` caps the result.
 */
export function failureExcerpt(text, { max = 30, fallback = 15 } = {}) {
  const lines = text.split('\n');
  const strip = (l) => l.replace(/^\[w\d+\] /, '');
  const out = [];
  let inBlock = false;
  for (const raw of lines) {
    const l = strip(raw);
    if (/^(FAIL|FLAKY)\b.*\s\d+\/\d+$/.test(l)) continue; // a worker's progress line; the report repeats it with the errors
    if (/^(FAIL|FLAKY)\b/.test(l) || /^=== FAILED\b/.test(l)) { out.push(raw); inBlock = true; continue; }
    // Error lines under a FAIL line are indented (2 spaces from a worker, 7 in the final report); debug dumps look like
    // `    tag: {json}` and are skipped even there.
    if (inBlock && /^\s{2,}\S/.test(l) && !/^\s+[\w .-]+: [[{"]/.test(l)) { out.push(raw); continue; }
    inBlock = false;
    if (/^ {4}/.test(l)) continue;
    if (/^\s*not ok\b/.test(l) || /\b(AssertionError|Error:|scenario\(s\) FAILED|FILE\(S\) FAILED)/.test(l)) out.push(raw);
  }
  const picked = out.length ? out : lines.filter((l) => l.trim()).slice(-fallback);
  return picked.length > max ? [...picked.slice(0, max), `... ${picked.length - max} more line(s) in the log`] : picked;
}
