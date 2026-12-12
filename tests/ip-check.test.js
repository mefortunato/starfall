// R0.6: the repo names nothing from other games (tools/ip-check.mjs), and the checker itself works.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scan, BLOCKLIST, ALLOW } from '../tools/ip-check.mjs';

test('the repository is clean of other games\' names', () => {
  const hits = scan();
  assert.deepEqual(hits, [], `names from other games found:\n${hits.map((h) => `${h.file}:${h.line} [${h.term}]`).join('\n')}`);
});

test('the checker flags hits, honours the allowlist and ignores whole-word lookalikes', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ipc-'));
  try {
    mkdirSync(path.join(dir, 'client'));
    mkdirSync(path.join(dir, 'docs'));
    writeFileSync(path.join(dir, 'client', 'a.js'), '// a Savage-style commander\nconst ok = "a savaged field";\n');
    writeFileSync(path.join(dir, 'docs', 'rules.md'), 'Never use Anarchy Online names.\n');
    const hits = scan(dir, { 'docs/rules.md': ['anarchy online'] });
    assert.equal(hits.length, 1);
    assert.deepEqual([hits[0].file, hits[0].line, hits[0].term], ['client/a.js', 1, 'Savage']);
    assert.equal(scan(dir, {}).length, 2);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the blocklist covers the games CLAUDE.md names', () => {
  assert.ok(BLOCKLIST.includes('=Savage') && BLOCKLIST.includes('anarchy online'));
  assert.ok(Object.keys(ALLOW).length < 15, 'keep the allowlist short');
});
