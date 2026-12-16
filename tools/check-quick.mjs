// Quick check for work-package iteration (T.2): the unit tests that can see your change, a small smoke subset, cheap source rules.
// NOT the merge gate: merges still need `npm run gate` (or `npm run check` + full `npm run smoke` + the HUD audit).
//
//   node tools/check-quick.mjs [--base <ref>] [--no-smoke] [--smoke-only a,b] [--jobs N] [--port P] [--dry] [--verbose]
//
// Changed paths = committed since the merge base with the nearest claude/* integration branch (else main; --base overrides) plus the working
// tree. Tests: every test file whose import closure contains a changed file (tools/gate-lib.mjs testsForChanges), changed test files,
// and tests that read a changed fixture. Smoke: solo-soldier, solo-commander, end-screen, hud-layout plus scenarios named like the
// changed client files (smokeForChanges), only when client/server/shared files changed. No sim, no production build.

import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildImportGraph, testsForChanges, smokeForChanges, extractScenarioNames, fixtureMentions, lintSource, fmtDuration, failureExcerpt, isTouchScenario } from './gate-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const git = (...a) => { const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };

function changedPaths() {
  // Base: --base, else $STARFALL_BASE, else the claude/* integration branch (or main) nearest to HEAD, i.e. the one with the
  // fewest commits between its merge base and HEAD. A hard-coded branch name went stale when the integration branch was
  // renamed and made every quick check diff against main (dozens of commits, most of the test suite).
  const explicit = [opt('base', ''), process.env.STARFALL_BASE || ''].filter(Boolean);
  const listed = (git('for-each-ref', '--format=%(refname:short)', 'refs/heads/claude/', 'refs/remotes/origin/claude/') || '').split('\n').filter(Boolean);
  const cands = explicit.length ? explicit : [...listed, 'main', 'origin/main'];
  let ref = null, mb = null, best = Infinity;
  for (const r of cands) {
    if (git('rev-parse', '--verify', '-q', r) === null) continue;
    const m = git('merge-base', 'HEAD', r);
    if (!m) continue;
    const n = Number(git('rev-list', '--count', `${m}..HEAD`));
    if (n < best) { best = n; ref = r; mb = m; }
    if (explicit.length) break;
  }
  const set = new Set();
  for (const cmd of [mb ? ['diff', '--name-only', `${mb}...HEAD`] : null, ['diff', '--name-only', 'HEAD'], ['ls-files', '--others', '--exclude-standard']].filter(Boolean)) {
    for (const f of (git(...cmd) || '').split('\n')) if (f) set.add(f);
  }
  return { files: [...set].filter((f) => existsSync(path.join(root, f))), ref, mergeBase: mb };
}

const t0 = Date.now();
const steps = [];
const step = (name, ok, ms, extra = '') => { steps.push({ name, ok, ms, extra }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} (${fmtDuration(ms)})${extra ? ` ${extra}` : ''}`); };

const { files: changed, ref, mergeBase } = changedPaths();
console.log(`check:quick: ${changed.length} changed path(s) against ${ref ?? 'no base ref (working tree only)'}`);
if (!changed.length) console.log('nothing changed: nothing to check');

// 1. Cheap source rules and syntax.
{
  const t = Date.now();
  const bad = [];
  for (const f of changed) {
    if (/\.(js|mjs)$/.test(f)) {
      const r = spawnSync(process.execPath, ['--check', path.join(root, f)], { encoding: 'utf8' });
      if (r.status !== 0) bad.push(`${f}: syntax error\n${(r.stderr || '').split('\n').slice(0, 4).join('\n')}`);
    }
    if (/\.json$/.test(f)) { try { JSON.parse(readFileSync(path.join(root, f), 'utf8')); } catch (e) { bad.push(`${f}: invalid JSON (${e.message})`); } }
    if (/\.(js|mjs|json|md|html|css)$/.test(f)) bad.push(...lintSource(f, readFileSync(path.join(root, f), 'utf8')));
  }
  const ip = spawnSync(process.execPath, ['tools/ip-check.mjs'], { cwd: root, encoding: 'utf8' });
  if (ip.status !== 0) bad.push(`ip-check failed:\n${(ip.stdout + ip.stderr).trim().split('\n').slice(0, 8).join('\n')}`);
  for (const b of bad) console.log(`  ${b}`);
  step('source rules (syntax, JSON, no Math.random in shared, ip-check)', !bad.length, Date.now() - t);
}

// 2. Unit tests that can see the change.
const testFiles = readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.js')).map((f) => `tests/${f}`);
const read = (f) => { try { return readFileSync(path.join(root, f), 'utf8'); } catch { return null; } };
const closure = buildImportGraph(testFiles, read);
const mentions = new Map(testFiles.map((t) => [t, fixtureMentions(read(t) || '')]));
// package.json: only a change to what is installed or how modules load can affect a test (a new script cannot).
const depsChanged = changed.includes('package.json') && (() => {
  const old = mergeBase ? git('show', `${mergeBase}:package.json`) : null;
  if (!old) return true;
  const pick = (t) => { const j = JSON.parse(t); return JSON.stringify([j.dependencies, j.devDependencies, j.engines, j.type]); };
  try { return pick(old) !== pick(readFileSync(path.join(root, 'package.json'), 'utf8')); } catch { return true; }
})();
const picked = testsForChanges(depsChanged ? [...changed, 'package-lock.json'] : changed, testFiles, closure, mentions);
console.log(`unit tests: ${picked.files.length} of ${testFiles.length} file(s) can see the change${picked.all ? ` (${picked.reason})` : ''}`);
if (args.includes('--dry')) { console.log(picked.files.join('\n')); }
else if (picked.files.length) {
  const t = Date.now();
  const r = spawnSync(process.execPath, ['tools/run-tests.mjs', '--files', picked.files.map((f) => path.basename(f)).join(','), '--jobs', opt('jobs', '4'), '--top', '5', '--quiet'], { cwd: root, stdio: 'inherit' });
  step(`unit tests (${picked.files.length} files)`, r.status === 0, Date.now() - t);
}

// 3. A small smoke subset when the client, server or shared code changed.
const scenarios = extractScenarioNames(readFileSync(path.join(root, 'tools/smoke.mjs'), 'utf8'));
const sm = smokeForChanges(changed, scenarios);
const forced = opt('smoke-only', '');
const smokeNames = forced ? forced.split(',') : sm.names.filter((n) => args.includes('--phone') || !isTouchScenario(n)); // desktop-first
if (args.includes('--no-smoke') || (!forced && !sm.touchesClient)) console.log(`smoke: skipped (${args.includes('--no-smoke') ? '--no-smoke' : 'no client, server or shared file changed'})`);
else if (args.includes('--dry')) console.log(`smoke subset: ${smokeNames.join(', ')}`);
else {
  const t = Date.now();
  // Output goes to a log; only the summary and the failures are printed (--verbose streams everything).
  const verbose = args.includes('--verbose');
  const r = spawnSync(process.execPath, ['tools/smoke.mjs', '--only', smokeNames.join(','), '--jobs', opt('jobs', '2'), '--port', opt('port', '3399')],
    { cwd: root, stdio: verbose ? 'inherit' : ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (!verbose) {
    const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    const logDir = path.join(root, 'smoke-out', 'quick');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(path.join(logDir, 'smoke.log'), text);
    const summary = text.split('\n').filter((l) => /^(All scenarios passed|\d+ scenario\(s\) FAILED)/.test(l)).slice(-1);
    if (r.status !== 0) console.log(failureExcerpt(text).join('\n'));
    console.log(`${summary[0] ?? '(no smoke summary line)'}\nsmoke log: ${path.join(logDir, 'smoke.log')}`);
  }
  step(`smoke subset (${smokeNames.length} scenarios)`, r.status === 0, Date.now() - t);
}

const bad = steps.filter((s) => !s.ok);
console.log(`\ncheck:quick ${bad.length ? `FAILED (${bad.map((s) => s.name).join('; ')})` : 'passed'} in ${fmtDuration(Date.now() - t0)}. This is not the merge gate: run \`npm run gate\` before merging.`);
process.exit(bad.length ? 1 : 0);
