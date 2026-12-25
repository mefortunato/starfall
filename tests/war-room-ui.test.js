// The pure logic of the commander's war room on screen (client/src/war-room.js, DESIGN §17.21).

import test from 'node:test';
import assert from 'node:assert/strict';
import { jobCards, makeGroups, smartOrder, advise } from '../client/src/war-room.js';
import { ADVISOR, GROUPS, POWER_KEYS, WAR_KEYS } from '../client/src/war-room-data.js';
import { BUILD_EXTRA_KEYS } from '../client/src/vault-view-data.js';
import { BUILD_MENU, POWER_IDS } from '../shared/game/data.js';
import { Match } from '../shared/game/match.js';

const blank = () => ({ done: [], q: [], mk: [], rl: [], sup: [0, 4] });
const ctx = (o = {}) => ({ team: 0, flux: 1000, tech: new Set(), ...o });
const by = (cards, job) => cards.find((c) => c.job === job);

test('job cards: locked with a reason, poor, busy, done, one doctrine', () => {
  const home = { id: 1, type: 'stronghold', progress: 1 };
  let c = jobCards(home, blank(), ctx());
  assert.equal(by(c, 'tech.cargo').state, 'ok');
  assert.equal(by(c, 'tech.command').state, 'locked');
  assert.match(by(c, 'tech.command').why, /Requires/);
  assert.equal(by(jobCards(home, blank(), ctx({ flux: 10 })), 'tech.cargo').state, 'poor');
  c = jobCards(home, { ...blank(), done: ['cargo', 'command'], q: [[1, [['tech.breach', 9]]]] }, ctx({ tech: new Set(['armory', 'nanolab']) }));
  assert.equal(by(c, 'tech.cargo').state, 'done');
  assert.equal(by(c, 'tech.breach').state, 'busy');
  assert.equal(by(c, 'tech.vanguard').state, 'locked');
  const works = { id: 2, type: 'works', progress: 1 };
  assert.equal(by(jobCards(works, { ...blank(), sup: [3, 4] }, ctx()), 'train.warden').state, 'locked');
  assert.equal(by(jobCards(works, blank(), ctx()), 'train.crawler').state, 'locked');
  assert.equal(by(jobCards({ id: 3, type: 'extractor', progress: 1 }, { ...blank(), mk: [[3, 900]] }, ctx()), 'mk2').state, 'done');
  assert.equal(by(jobCards({ id: 3, type: 'extractor', progress: 0.4 }, blank(), ctx()), 'mk2').state, 'locked');
});

test('job cards agree with the match on every job at the start', () => {
  const m = new Match({ seed: 5, soldiers: 0 }), s = m.teams[0].stronghold;
  m.teams[0].flux = 200;
  const cards = jobCards({ id: s.id, type: s.type, progress: 1 }, blank(), ctx({ flux: 200, tech: m.teams[0].tech }));
  for (const c of cards) assert.equal(c.state === 'ok', m.production.check(0, s.id, c.job) === null, c.job);
});

test('groups forget the dead; orders: enemy, friend, ground', () => {
  const g = makeGroups();
  g.set(1, [3, 4]); g.set(GROUPS + 1, [9]);
  assert.deepEqual(g.of(4), [1]);
  assert.deepEqual(g.get(1, (n) => n !== 3), [4]);
  assert.deepEqual(g.get(2, () => true), []);
  assert.deepEqual(g.of(9), []);
  assert.deepEqual(smartOrder({ enemy: 'p3', friend: 's1', ground: { x: 1, z: 2 } }), { k: 'attack', id: 'p3' });
  assert.deepEqual(smartOrder({ friend: 'h1' }), { k: 'escort', id: 'h1' });
  assert.deepEqual(smartOrder({ ground: { x: 1.234, z: 2 } }), { k: 'advance', x: 1.2, z: 2 });
  assert.equal(smartOrder({ ground: { x: 1, z: 2 }, shift: true }).k, 'move');
  assert.equal(smartOrder({}), null);
});

test('keys: every power and extra building has one and none collide', () => {
  for (const id of POWER_IDS) assert.ok(POWER_KEYS[id], id);
  for (const type of BUILD_MENU.slice(10)) assert.ok(BUILD_EXTRA_KEYS[type], type);
  const taken = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyZ', 'KeyC', 'KeyR', 'KeyE', 'KeyB', 'KeyV', 'KeyG', 'KeyT', 'KeyH', 'KeyF'];
  const mine = [...Object.values(POWER_KEYS).map((k) => k.code), WAR_KEYS.all, WAR_KEYS.assault, ...Object.values(BUILD_EXTRA_KEYS).map((k) => k.code)];
  assert.equal(new Set([...mine, ...taken]).size, mine.length + taken.length);
});

test('advisor: economy, then technology, then war; never more than it shows', () => {
  const base = { time: 60, team: 0, flux: 300, tech: new Set(), own: [{ id: 1, type: 'stronghold', progress: 1, far: 0 }], prod: blank(), haulers: 1, haulerCap: 6, wells: 3, units: 0, idle: 0, star: null, assault: { ph: 0, ready: 0 }, foeKnown: false };
  const ids = (s) => advise(s).tips.map((t) => t.id);
  let a = advise(base);
  assert.equal(a.phase, 'economy');
  assert.deepEqual(a.tips.map((t) => t.id), ['haulers', 'extractor', 'armory']);
  assert.deepEqual(ids({ ...base, star: { in: 12 } }).slice(0, 2), ['star', 'haulers']);
  const s = (id, type, far = 30) => ({ id, type, progress: 1, far });
  const mid = { ...base, time: 400, haulers: 5, tech: new Set(['armory']), own: [...base.own, s(2, 'extractor'), s(3, 'extractor'), s(4, 'extractor'), s(5, 'armory')], wells: 0 };
  a = advise(mid);
  assert.equal(a.phase, 'tech');
  assert.deepEqual(a.tips.map((t) => t.id), ['works', 'relay', 'research']);
  const late = { ...mid, time: 900, tech: new Set(['armory', 'nanolab', 'siege']), prod: { ...blank(), done: ['command'] }, own: [...mid.own, s(6, 'nanolab'), s(7, 'siege'), s(8, 'works'), s(9, 'beacon', 200)] };
  a = advise(late);
  assert.equal(a.phase, 'war');
  assert.equal(a.tips[0].id, 'assault');
  assert.ok(!ids({ ...late, assault: { ph: 0, ready: 950 } }).includes('assault'), 'not before it may be called');
  assert.ok(a.tips.length <= ADVISOR.show);
});
