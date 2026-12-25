// The landing page's logic: the changelog reader, the "something new" mark, the first visit, and settings outside a battle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseChangelog, hasNews, markNewsSeen, highlights, releaseKey } from '../client/src/changelog.js';
import { firstVisit, trainingState, setTraining, guide } from '../client/src/onboarding-data.js';
import { loadBindings, defaultBindings } from '../client/src/keybinds.js';
import { offlineControls } from '../client/src/menu-settings.js';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null }; };

const MD = `# Changelog

Preamble that is for writers.

## Second · v2 · 2 May 2030

An intro
in two lines.

### New
- **Bold** and \`code\` and a [link](http://x).
  wrapped onto a second line.
- Another. With more.

### For hosts
- A secret port.

### Empty

## First · v1
### Known problems
- One.
`;

test('the changelog is read into releases a player can read', () => {
  const [b, a, ...rest] = parseChangelog(MD);
  assert.equal(rest.length, 0);
  assert.deepEqual([b.title, b.version, b.date, b.intro], ['Second', 'v2', '2 May 2030', 'An intro in two lines.']);
  assert.deepEqual(b.sections, [{ title: 'New', items: ['Bold and code and a link. wrapped onto a second line.', 'Another. With more.'] }]);
  assert.deepEqual([a.title, a.version, a.date], ['First', 'v1', '']);
  assert.deepEqual(highlights(b), ['Bold and code and a link.', 'Another.']);
  assert.deepEqual(highlights(a), [], 'problems are no highlight');
  assert.deepEqual(parseChangelog(''), []);
  assert.deepEqual(highlights(undefined), []);
});

test('the real CHANGELOG.md fits the page', () => {
  const list = parseChangelog(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'));
  assert.ok(list.length >= 1);
  assert.equal(new Set(list.map(releaseKey)).size, list.length);
  for (const r of list) {
    assert.ok(r.title && /^v\d/.test(r.version) && r.date, `heading of "${r.title}"`);
    assert.ok(r.sections.length, `"${r.title}" says nothing to players`);
    assert.ok(!r.sections.some((s) => /hosts/i.test(s.title)));
  }
  assert.ok(highlights(list[0]).length > 0);
});

test('news is marked for somebody who saw an older release, not for a newcomer', () => {
  const s = store(), old = parseChangelog('## A · v1 · x\n### New\n- a'), now = parseChangelog('## B · v2 · y\n### New\n- b\n## A · v1 · x\n### New\n- a');
  assert.equal(hasNews(s, now), false);
  markNewsSeen(s, old);
  assert.equal(hasNews(s, old), false);
  assert.equal(hasNews(s, now), true);
  markNewsSeen(s, now);
  assert.equal(hasNews(s, now), false);
});

test('the welcome is for a browser that never saw the game', () => {
  assert.equal(firstVisit(store()), true);
  assert.equal(firstVisit(store({ 'starfall.name': 'Ember' })), false, 'somebody who played before training existed');
  const s = store();
  setTraining(s, 'later');
  assert.equal(firstVisit(s), false);
  setTraining(s, 'done'); setTraining(s, 'started');
  assert.equal(trainingState(s), 'done', 'playing it again does not undo it');
});

test('keys and options set on the menu are the ones the game loads', () => {
  const s = store();
  let who = 'Ember';
  const c = offlineControls(() => who, () => s);
  c.load();
  assert.deepEqual(c.bindings, defaultBindings());
  c.bindings.autorun = ['KeyU', null];
  c.saveBindings();
  assert.deepEqual(loadBindings('Ember', s).autorun, ['KeyU', null]);
  who = 'Other'; c.load();
  assert.deepEqual(c.bindings.autorun, defaultBindings().autorun, 'keys belong to a callsign');
  who = 'Ember'; c.load();
  c.resetBindings();
  assert.deepEqual(loadBindings('Ember', s), defaultBindings());
  const { bars } = c.g.targeting, on = bars.on;
  bars.setOptions({ on: !on });
  assert.equal(bars.on, !on);
  c.g.hud.attackBar.setEnabled(false);
  assert.equal(c.g.hud.attackBar.enabled, false);
  const show = c.g.teamWindow.prefs;
  c.g.teamWindow.setOptions({ ...show });
  assert.deepEqual(c.g.teamWindow.prefs, show);
});

test('How to play names the live keys', () => {
  const k = defaultBindings();
  k.interact = ['KeyQ', null];
  const G = guide(k);
  assert.ok(G.keys[0].rows.some(([key, what]) => key === 'Q' && /Pick up/.test(what)));
  assert.equal(G.professions.length, 7);
});
