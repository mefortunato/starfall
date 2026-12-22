// The deployed version: deploy/version.sh counts the merges on main since package.json's version was set, and the server and the client build take it from APP_VERSION.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = path.resolve(import.meta.dirname, '..');
const run = (cmd, args, cwd, env = {}) => execFileSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } }).trim();

test('version.sh: one number per merge on main, from 0 again after a bump, and the commit', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-version-')), repo = path.join(tmp, 'repo');
  try {
    fs.mkdirSync(path.join(repo, 'deploy'), { recursive: true });
    fs.copyFileSync(path.join(root, 'deploy/version.sh'), path.join(repo, 'deploy/version.sh'));
    fs.writeFileSync(path.join(repo, 'package.json'), '{\n  "name": "x",\n  "version": "0.3.0"\n}\n');
    const git = (...a) => run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...a], repo);
    git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'one');
    const pkg = (version, more = {}) => { fs.writeFileSync(path.join(repo, 'package.json'), `${JSON.stringify({ name: 'x', version, ...more }, null, 2)}\n`); git('add', '-A'); };
    // a branch of three commits, `change` made in the first, merged to main
    const merge = (change = () => {}) => {
      git('checkout', '-qB', 'work'); change(); for (const m of ['a', 'b', 'c']) git('commit', '-q', '--allow-empty', '-m', m);
      git('checkout', '-q', 'main'); git('merge', '-q', '--no-ff', '-m', 'merge', 'work');
      return git('rev-parse', 'HEAD').slice(0, 7);
    };
    const version = () => run('sh', ['deploy/version.sh'], repo);
    assert.equal(version(), `0.3.0+${git('rev-parse', 'HEAD').slice(0, 7)}`);
    let sha = merge();
    assert.equal(version(), `0.3.1+${sha}`, 'the three commits of the branch count as one merge');
    sha = merge(() => pkg('0.3.0', { license: 'MIT' }));
    assert.equal(version(), `0.3.2+${sha}`, 'another change to package.json is a merge like any other');
    sha = merge(() => pkg('0.4.0'));
    assert.equal(version(), `0.4.0+${sha}`, 'the merge that bumps the version starts the count again');
    sha = merge();
    assert.equal(version(), `0.4.1+${sha}`);
    pkg('0.5.0'); git('commit', '-qm', 'squash merge'); sha = git('rev-parse', 'HEAD').slice(0, 7);
    assert.equal(version(), `0.5.0+${sha}`, 'a squash merge counts the same');
    run('git', ['clone', '-q', '--depth', '1', `file://${repo}`, 'shallow'], tmp);
    assert.equal(run('sh', ['deploy/version.sh'], path.join(tmp, 'shallow')), `0.5.0-local+${sha}`);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('the client build and the server take APP_VERSION, else package.json', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const built = (v) => JSON.parse(run(process.execPath, ['--input-type=module', '-e', "console.log((await import('./vite.config.js')).default.define.__APP_VERSION__)"], root, { APP_VERSION: v }));
  assert.equal(built('0.1.42+abc1234'), '0.1.42+abc1234');
  assert.equal(built(''), pkg, 'an empty build argument is no version');
});
