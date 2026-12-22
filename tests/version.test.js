// The deployed version: deploy/version.sh counts the merges on main, and the server and the client build take it from APP_VERSION.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const run = (cmd, args, cwd, env = {}) => execFileSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } }).trim();

test('version.sh: one number per merge on main, and the commit', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-version-')), repo = path.join(tmp, 'repo');
  try {
    fs.mkdirSync(path.join(repo, 'deploy'), { recursive: true });
    fs.copyFileSync(path.join(root, 'deploy/version.sh'), path.join(repo, 'deploy/version.sh'));
    fs.writeFileSync(path.join(repo, 'package.json'), '{\n  "name": "x",\n  "version": "0.3.0"\n}\n');
    const git = (...a) => run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...a], repo);
    git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'one');
    git('checkout', '-qb', 'work'); for (const m of ['a', 'b', 'c']) git('commit', '-q', '--allow-empty', '-m', m);
    git('checkout', '-q', 'main'); git('merge', '-q', '--no-ff', '-m', 'merge', 'work');
    const sha = git('rev-parse', 'HEAD').slice(0, 7);
    assert.equal(run('sh', ['deploy/version.sh'], repo), `0.3.2+${sha}`, 'the three commits of the branch count as one merge');
    run('git', ['clone', '-q', '--depth', '1', `file://${repo}`, 'shallow'], tmp);
    assert.equal(run('sh', ['deploy/version.sh'], path.join(tmp, 'shallow')), `0.3.0-local+${sha}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('the client build and the server take APP_VERSION, else package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const built = (v) => JSON.parse(run(process.execPath, ['--input-type=module', '-e', "console.log((await import('./vite.config.js')).default.define.__APP_VERSION__)"], root, { APP_VERSION: v }));
  assert.equal(built('0.1.42+abc1234'), '0.1.42+abc1234');
  assert.equal(built(''), pkg, 'an empty build argument is no version');
});
