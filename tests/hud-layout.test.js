import test from 'node:test';
import assert from 'node:assert/strict';
import { planColumn, nextStep, heightIn, columnHeight, placeFor, FULL, TITLE, HIDE } from '../client/src/hud-layout-logic.js';
import { PANELS, REGIONS, COLUMN_REGIONS, BREAKS, HL } from '../client/src/hud-layout-data.js';

const it = (id, h, priority, steps, extra = {}) => ({ id, h, priority, steps, titleH: 20, order: 0, ...extra });

test('everything fits: nothing gives way', () => {
  const items = [it('a', 50, 10, ['hide']), it('b', 80, 20, ['title'])];
  const plan = planColumn(items, 200, 6);
  assert.equal(plan.get('a'), FULL);
  assert.equal(plan.get('b'), FULL);
});

test('the lowest priority gives way first', () => {
  const items = [it('log', 100, 30, ['title']), it('fields', 100, 10, ['title']), it('chat', 100, 50, ['hide'])];
  // 3 x 100 + 2 gaps = 312; room for 260: fields folds to its title (20) -> 232
  const plan = planColumn(items, 260, 6);
  assert.equal(plan.get('fields'), TITLE);
  assert.equal(plan.get('log'), FULL);
  assert.equal(plan.get('chat'), FULL);
});

test('a panel folds to the title bar before the next one folds', () => {
  const items = [it('log', 100, 30, ['title']), it('fields', 100, 10, ['title']), it('chat', 100, 50, ['hide'])];
  const plan = planColumn(items, 200, 6); // fields title 20 + log 100 + chat 100 + gaps 12 = 232 > 200: log folds too
  assert.equal(plan.get('fields'), TITLE);
  assert.equal(plan.get('log'), TITLE);
  assert.equal(plan.get('chat'), FULL);
});

test('optional panels hide on tiny screens, pinned ones stay', () => {
  const items = [it('target', 60, 100, []), it('fields', 100, 10, ['title', 'hide']), it('chat', 100, 50, ['hide'])];
  const plan = planColumn(items, 70, 6);
  assert.equal(plan.get('target'), FULL);
  assert.equal(plan.get('fields'), HIDE);
  assert.equal(plan.get('chat'), HIDE);
});

test('when nothing can give way the column overflows instead of looping', () => {
  const items = [it('a', 100, 100, []), it('b', 100, 100, [])];
  const plan = planColumn(items, 50, 6);
  assert.equal(plan.get('a'), FULL);
  assert.equal(plan.get('b'), FULL);
});

test('equal priority: the one nearer the top folds first', () => {
  const items = [it('top', 100, 10, ['hide'], { order: 1 }), it('low', 100, 10, ['hide'], { order: 9 })];
  const plan = planColumn(items, 110, 6);
  assert.equal(plan.get('top'), HIDE);
  assert.equal(plan.get('low'), FULL);
});

test('a title bar that is not smaller than the panel is skipped', () => {
  const small = it('s', 18, 10, ['title', 'hide']);
  assert.equal(nextStep(small, FULL), HIDE);
  assert.equal(nextStep(small, HIDE), null);
  assert.equal(nextStep(it('p', 100, 1, []), FULL), null);
});

test('heights and gaps: hidden panels take no gap', () => {
  const a = it('a', 40, 1, ['hide']), b = it('b', 60, 1, ['hide']), c = it('c', 30, 1, []);
  const st = new Map([['a', HIDE], ['b', FULL], ['c', FULL]]);
  assert.equal(heightIn(a, HIDE), 0);
  assert.equal(heightIn(b, TITLE), 20);
  assert.equal(columnHeight([a, b, c], st, 6), 60 + 30 + 6);
});

test('per-mode places: the fields list moves to the right column for the commander', () => {
  assert.deepEqual(placeFor(PANELS['fields-list'], 'soldier'), { region: 'left', order: 20 });
  assert.equal(placeFor(PANELS['fields-list'], 'commander').region, 'right');
  assert.deepEqual(placeFor(PANELS.chat, 'commander'), { region: 'left', order: 70 });
});

test('the panel table is consistent', () => {
  for (const [id, def] of Object.entries(PANELS)) {
    assert.ok(REGIONS.includes(def.region), `${id}: unknown region ${def.region}`);
    assert.ok(Number.isFinite(def.order) && Number.isFinite(def.priority), `${id}: order and priority are numbers`);
    assert.ok(Array.isArray(def.steps) && def.steps.every((s) => s === TITLE || s === HIDE), `${id}: steps`);
    if (def.steps.includes(TITLE)) assert.ok(def.titleH > 0, `${id}: a foldable panel names its title height`);
    for (const m of Object.values(def.modes || {})) assert.ok(REGIONS.includes(m.region), `${id}: mode region`);
    // columns: a panel is above (< spacer) or below (> spacer) the flexible spacer, never on it
    if (COLUMN_REGIONS.includes(def.region)) assert.notEqual(def.order, HL.regionOrderSpacer, `${id}: order collides with the spacer`);
  }
  for (const [region, orders] of Object.entries(BREAKS)) assert.ok(REGIONS.includes(region) && orders.length, `breaks of ${region}`);
});

test('the bottom row is never shared: only bottom-row panels live there', () => {
  const bottom = Object.entries(PANELS).filter(([, d]) => d.region === 'bottom').map(([id]) => id).sort();
  // duel-keys: Duel Yard only, in place of the action bar, which is hidden there (systems/duel.css); spectate-card: spectators only, who have none of the others; team-view: only while down, when the bars of the living are hidden; extra-bar: the profession's charge and moves
  assert.deepEqual(bottom, ['action-bar', 'command-bar', 'duel-keys', 'extra-bar', 'help', 'pperk-strip', 'profession-badge', 'services-heal', 'spectate-card', 'team-view', 'vitals']);
});

test('what still shows of a hidden panel keeps its room (the chat input row)', () => {
  const items = [{ id: 'chat', h: 100, priority: 1, steps: ['hide'], hideH: 40 }, { id: 'card', h: 100, priority: 2, steps: ['title'], titleH: 20 }];
  assert.deepEqual([...planColumn(items, 120, 0).values()], ['hide', 'title']);
  assert.deepEqual([...planColumn(items, 140, 0).values()], ['hide', 'full']);
});
