// The merge-gate helpers (tools/gate-lib.mjs): job scheduling, path-to-test mapping, smoke selection, output parsing, source rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  partitionLPT, orderLongestFirst, runPool, defaultJobs, extractScenarioNames, formatResultLine, parseResultLine, parseTestSummary,
  importSpecifiers, resolveImport, buildImportGraph, fixtureMentions, testsForChanges, smokeForChanges, QUICK_SMOKE_BASE, lintSource, fmtDuration,
} from '../tools/gate-lib.mjs';

test('partitionLPT balances the load and is deterministic', () => {
  const w = { a: 10, b: 9, c: 8, d: 3, e: 2, f: 1 };
  const parts = partitionLPT(Object.keys(w), (k) => w[k], 3);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.flatMap((p) => p.items).sort(), ['a', 'b', 'c', 'd', 'e', 'f']);
  const loads = parts.map((p) => p.load);
  assert.ok(Math.max(...loads) - Math.min(...loads) <= 3, `loads ${loads}`);
  assert.deepEqual(parts, partitionLPT(Object.keys(w), (k) => w[k], 3));
});

test('partitionLPT never makes more buckets than items and copes with one job, no items and bad weights', () => {
  assert.equal(partitionLPT(['a', 'b'], () => 1, 5).length, 2);
  assert.equal(partitionLPT(['a', 'b', 'c'], () => 1, 1).length, 1);
  assert.deepEqual(partitionLPT([], () => 1, 3), []);
  assert.equal(partitionLPT(['a', 'b'], () => NaN, 2).length, 2);
});

test('orderLongestFirst puts the slowest first and unknown items at the median', () => {
  assert.deepEqual(orderLongestFirst(['a', 'b', 'c', 'd'], { a: 1, b: 9, c: 5 }), ['b', 'c', 'd', 'a']);
  assert.deepEqual(orderLongestFirst(['x', 'y']), ['x', 'y']);
});

test('runPool respects the concurrency limit, keeps result order, and handles empty input', async () => {
  let live = 0, peak = 0;
  const res = await runPool([30, 5, 20, 1, 10], 2, async (ms, i) => {
    live++; peak = Math.max(peak, live);
    await new Promise((r) => setTimeout(r, ms));
    live--;
    return `${i}:${ms}`;
  });
  assert.deepEqual(res, ['0:30', '1:5', '2:20', '3:1', '4:10']);
  assert.equal(peak, 2);
  assert.deepEqual(await runPool([], 3, async () => 1), []);
});

test('defaultJobs leaves a core free, caps at three browsers and backs off when the machine is already busy', () => {
  assert.equal(defaultJobs(1), 1);
  assert.equal(defaultJobs(2), 1);
  assert.equal(defaultJobs(4), 3);
  assert.equal(defaultJobs(64), 3);
  assert.equal(defaultJobs(undefined), 1);
  assert.equal(defaultJobs(4, 0.4), 3);
  assert.equal(defaultJobs(4, 1.5), 2);
  assert.equal(defaultJobs(4, 3), 1);
  assert.equal(defaultJobs(4, 14), 1);
});

test('scenario names are read from the smoke source, once each, in declared order', () => {
  const src = `await scenario(browser, 'one', async () => {});\n  else await scenario(browser, 'two', (p) => x(p));\nawait scenario(browser, 'one', f);\nscenario( browser , 'three-phone', f, {})`;
  assert.deepEqual(extractScenarioNames(src), ['one', 'two', 'three-phone']);
});

test('worker result lines round-trip and ordinary lines are ignored', () => {
  const r = { name: 'x', ok: false, ms: 1234, errors: ['console: boom'] };
  assert.deepEqual(parseResultLine(formatResultLine(r)), r);
  assert.equal(parseResultLine('ok   x (1.2s)'), null);
  assert.equal(parseResultLine('@@result {not json'), null);
});

test('test summaries are read from the spec and the tap reporters', () => {
  assert.deepEqual(parseTestSummary('x\nℹ tests 12\nℹ suites 0\nℹ pass 11\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\n'), { tests: 12, pass: 11, fail: 1, cancelled: 0, skipped: 0 });
  assert.equal(parseTestSummary('# tests 7\n# pass 7\n# fail 0\n').pass, 7);
  assert.equal(parseTestSummary('nothing').tests, 0);
});

test('import specifiers: static, re-export, side-effect and dynamic imports; bare packages are kept for the caller to ignore', () => {
  const src = `import a from './a.js';\nimport { b } from "../b.js";\nimport './side.js';\nexport * from './re.js';\nexport { c } from './c.js';\nconst d = await import('./dyn.js');\nimport test from 'node:test';\n// import x from './comment.js' is still seen only if at line start`;
  const got = importSpecifiers(src);
  for (const s of ['./a.js', '../b.js', './side.js', './re.js', './c.js', './dyn.js', 'node:test']) assert.ok(got.includes(s), s);
  assert.equal(resolveImport('tests/x.test.js', 'node:test', () => true), null);
});

test('resolveImport finds .js, .mjs and index files relative to the importer', () => {
  const have = new Set(['shared/game/a.js', 'shared/game/b/index.js', 'tools/t.mjs']);
  const ex = (f) => have.has(f);
  assert.equal(resolveImport('tests/x.test.js', '../shared/game/a.js', ex), 'shared/game/a.js');
  assert.equal(resolveImport('tests/x.test.js', '../shared/game/a', ex), 'shared/game/a.js');
  assert.equal(resolveImport('tests/x.test.js', '../shared/game/b', ex), 'shared/game/b/index.js');
  assert.equal(resolveImport('tests/x.test.js', '../tools/t', ex), 'tools/t.mjs');
  assert.equal(resolveImport('tests/x.test.js', '../nope.js', ex), null);
});

const FILES = {
  'tests/a.test.js': `import { x } from '../shared/game/x.js';`,
  'tests/b.test.js': `import { y } from '../shared/game/y.js'; const j = './fixtures/data.json'; const h = readFileSync('../client/index.html');`,
  'tests/c.test.js': `import { z } from '../client/src/z.js';`,
  'shared/game/x.js': `import { u } from './util.js';`,
  'shared/game/y.js': `export const y = 1;`,
  'shared/game/util.js': `import { loop } from './x.js';`, // a cycle: x <-> util
  'client/src/z.js': `export const z = 1;`,
  'docs/README.md': '',
};
const read = (f) => FILES[f] ?? null;
const tests = Object.keys(FILES).filter((f) => f.startsWith('tests/'));
const closure = buildImportGraph(tests, read);
const mentions = new Map(tests.map((t) => [t, fixtureMentions(FILES[t])]));

test('the import graph is transitive and survives cycles', () => {
  assert.deepEqual([...closure.get('tests/a.test.js')].sort(), ['shared/game/util.js', 'shared/game/x.js', 'tests/a.test.js']);
  assert.ok(!closure.get('tests/b.test.js').has('shared/game/x.js'));
});

test('a changed source file selects exactly the tests that import it, directly or not', () => {
  assert.deepEqual(testsForChanges(['shared/game/util.js'], tests, closure, mentions).files, ['tests/a.test.js']);
  assert.deepEqual(testsForChanges(['shared/game/y.js', 'client/src/z.js'], tests, closure, mentions).files, ['tests/b.test.js', 'tests/c.test.js']);
});

test('a changed test file runs itself, a changed fixture runs the tests that read it, docs run nothing', () => {
  assert.deepEqual(testsForChanges(['tests/c.test.js'], tests, closure, mentions).files, ['tests/c.test.js']);
  assert.deepEqual(testsForChanges(['tests/fixtures/data.json'], tests, closure, mentions).files, ['tests/b.test.js']);
  assert.deepEqual(testsForChanges(['client/index.html'], tests, closure, mentions).files, ['tests/b.test.js'], 'source or HTML read as text');
  assert.deepEqual(fixtureMentions(`x('bare.json'); y("../shared/a.js"); z('fixtures/q.json')`).sort(), ['shared/a.js', 'tests/fixtures/q.json']);
  assert.deepEqual(testsForChanges(['docs/README.md', 'tools/smoke.mjs'], tests, closure, mentions).files, []);
});

test('the lock file selects every test', () => {
  const r = testsForChanges(['package-lock.json'], tests, closure, mentions);
  assert.equal(r.all, true);
  assert.deepEqual(r.files, [...tests].sort());
});

test('smoke selection: the base subset, plus scenarios named like the changed client files, only for client/server/shared changes', () => {
  const names = ['solo-soldier', 'solo-commander', 'end-screen', 'hud-layout', 'minimap', 'minimap-mobile', 'minimap-explore', 'vault', 'vault-phone', 'vault-commander', 'fields', 'online'];
  const none = smokeForChanges(['docs/ROADMAP.md', 'tests/x.test.js', 'tools/gate.mjs'], names);
  assert.equal(none.touchesClient, false);
  assert.deepEqual(none.names, QUICK_SMOKE_BASE);
  const mm = smokeForChanges(['client/src/minimap.js'], names);
  assert.equal(mm.touchesClient, true);
  assert.deepEqual(mm.names, [...QUICK_SMOKE_BASE, 'minimap', 'minimap-mobile', 'minimap-explore']);
  const v = smokeForChanges(['client/src/systems/vault-ui.js'], names);
  assert.deepEqual(v.names.filter((n) => n.startsWith('vault')), ['vault', 'vault-phone', 'vault-commander']);
  assert.ok(!smokeForChanges(['shared/game/economy.js'], names).names.includes('fields'));
});

test('source rules: Math.random in shared code, conflict markers, debugger and .only are reported; comments and client code are fine', () => {
  assert.equal(lintSource('shared/game/x.js', 'const a = Math.random();').length, 1);
  assert.equal(lintSource('shared/game/x.js', '// no Math.random() here\n * Math.random() in a doc block').length, 0);
  assert.equal(lintSource('client/src/fx.js', 'const a = Math.random();').length, 0);
  assert.equal(lintSource('client/src/a.js', '<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> branch').length, 3);
  assert.equal(lintSource('client/src/a.js', 'debugger;').length, 1);
  assert.equal(lintSource('tests/a.test.js', `test.${'only'}('x', () => {});`).length, 1);
  assert.equal(lintSource('tests/a.test.js', "test('x', () => {});").length, 0);
});

test('durations read as seconds, then minutes', () => {
  assert.equal(fmtDuration(1234), '1.2s');
  assert.equal(fmtDuration(125000), '2m05s');
});

test('failureExcerpt keeps FAIL blocks and errors, drops debug dumps, caps and falls back', async () => {
  const { failureExcerpt } = await import('../tools/gate-lib.mjs');
  const log = [
    '[w0]     banner: {"shown":1}',
    'ok   solo-soldier (20.1s)',
    'FAIL hpbars-phone (30.2s)',
    '  a persistent bar should show over each visible enemy',
    '[w1]     phone plain: {"plain":1}',
    '[w2] FAIL fields (40.0s)',
    '[w2]   timeout waiting for capture',
    '2 scenario(s) FAILED: hpbars-phone, fields. 70 scenario(s)',
  ].join('\n');
  assert.deepEqual(failureExcerpt(log), [
    'FAIL hpbars-phone (30.2s)', '  a persistent bar should show over each visible enemy',
    '[w2] FAIL fields (40.0s)', '[w2]   timeout waiting for capture',
    '2 scenario(s) FAILED: hpbars-phone, fields. 70 scenario(s)',
  ]);
  assert.deepEqual(failureExcerpt('a\nb\nc', { fallback: 2 }), ['b', 'c']);
  assert.equal(failureExcerpt(Array.from({ length: 50 }, (_, i) => `FAIL s${i}`).join('\n'), { max: 5 }).length, 6);
});

test('isTouchScenario picks the phone and touch scenarios only', async () => {
  const { isTouchScenario } = await import('../tools/gate-lib.mjs');
  for (const n of ['hpbars-phone', 'minimap-mobile', 'onboarding-landscape', 'pairing-mobile']) assert.equal(isTouchScenario(n), true, n);
  for (const n of ['hpbars', 'desktop-only-notice', 'phone-thing', 'solo-soldier']) assert.equal(isTouchScenario(n), false, n);
});

test('failureExcerpt keeps the final report errors and skips worker progress lines', async () => {
  const { failureExcerpt } = await import('../tools/gate-lib.mjs');
  const log = ['[w0] FAIL hpbars (17.4s)  1/49', '[w2] ok   team-window (17.3s)  3/49', 'FAIL hpbars                     17.4s  w0',
    '       scenario threw: a persistent bar should show: {"plain":1}', 'ok   team-window                17.3s  w2'].join('\n');
  assert.deepEqual(failureExcerpt(log), ['FAIL hpbars                     17.4s  w0', '       scenario threw: a persistent bar should show: {"plain":1}']);
});
