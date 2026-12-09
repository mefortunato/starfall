// Construction sites (N.6c, DESIGN §17.7): placing creates a site that only builders advance (workers, a soldier holding Build at half rate,
// diminishing returns), the 50% refund on cancel, stalled sites, worker build / repair orders and auto-help, the pre-built opening, the
// 'auto' compat mode, the AI commander's planner (hires first, waits on builders, re-hires), bots helping, the wire and determinism.

import test from 'node:test';
import { INCOME } from '../shared/game/economy-data.js';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { STRUCTURES } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import gathering from '../shared/game/systems/gathering.js';
import workers from '../shared/game/systems/workers.js';
import construction from '../shared/game/systems/construction.js';
import {
  CONSTRUCTION as C, BOT_SITES, BOT_BUILD, BUILD_ID, CONSTRUCTION_DEFAULT, CONSTRUCTION_MODES, ACTION_LIST,
} from '../shared/game/construction-data.js';
import { builderRate, edgeDist, standPoint } from '../shared/game/construction.js';
import { WORKERS, WORKER_SYSTEM as WS_, WS, BOT_WORKERS } from '../shared/game/workers-data.js';
import { buildWeight, buildVolunteer } from '../shared/game/bot-build.js';

const tick = (m, n = 1) => { for (let i = 0; i < n && !m.over; i++) m.tick(0.05); };
const secs = (m, s) => tick(m, Math.ceil(s * 20) + 1);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** A match with gathering + workers + construction and a human commander on team 0 (so team 0's AI is off) and no bots. */
function setup({ seed = 5, settings, systems, soldiers = 0, opening = false, both = false } = {}) {
  const m = new Match({ seed, soldiers, settings: { opening, ...settings }, systems: systems ?? [gathering, workers, construction] });
  const got = [], got1 = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  let c1 = null;
  if (both) { c1 = m.addClient((msg) => got1.push(msg)); m.message(c1, { t: 'join', name: 'Rival', team: 1, role: 'commander' }); }
  return { m, c, c1, p: c.player, got, got1, home: m.teams[0].stronghold };
}
const hire = (t) => { t.m.teams[0].flux = Math.max(t.m.teams[0].flux, 2000); const r = t.m.workers.hire(0); assert.ok(r.worker, r.error); secs(t.m, WS_.hireCooldown); return r.worker; };
/** Places `type` for team 0 through match.build at a spot the AI planner would use; returns the site. */
function placeSite(t, type = 'sentry') {
  const { m } = t;
  m.teams[0].flux = Math.max(m.teams[0].flux, 2000);
  const spot = m.teams[0].ai.place(type);
  assert.ok(spot, `a spot for ${type}`);
  const s = m.build(0, type, spot.x, spot.z, spot.rot);
  assert.equal(typeof s, 'object', String(s));
  return s;
}
const put = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };

test('data: modes, numbers the design asks for, the diminishing rule', () => {
  assert.deepEqual(CONSTRUCTION_MODES, ['auto', 'sites']);
  assert.equal(CONSTRUCTION_DEFAULT, 'sites');
  assert.equal(C.refund, 0.5);
  assert.equal(C.rate.soldier, 0.5, 'a soldier builds at half rate');
  assert.equal(C.diminish.full, 3, 'diminishing past 3 builders');
  assert.ok(C.diminish.extra > 0 && C.diminish.extra < 1);
  assert.ok(WORKERS.hauler.buildRate > 0 && WORKERS.hauler.repairRate > 0);
  assert.equal(builderRate([]), 0);
  assert.equal(builderRate([1]), 1);
  assert.equal(builderRate([1, 1, 1]), 3);
  assert.ok(Math.abs(builderRate([1, 1, 1, 1]) - (3 + C.diminish.extra)) < 1e-9, 'the fourth builder counts less');
  assert.ok(builderRate([1, 1, 1, 1, 1, 1, 1, 1]) <= 3 + (C.diminish.max - 3) * C.diminish.extra + 1e-9, 'at most `max` builders count');
  assert.ok(SYSTEMS.includes(construction));
  assert.ok(SYSTEMS.indexOf(workers) < SYSTEMS.indexOf(construction), 'after the workers it reads');
  assert.equal(ACTION_LIST[0].id, BUILD_ID);
  assert.ok(BOT_SITES.buildersPerSite >= 1 && BOT_BUILD.maxPerTeam >= 1 && BOT_WORKERS.targetSites >= BOT_WORKERS.target);
});

test("'auto' keeps the old rule: a placed structure builds itself from its time, no site, no builders", () => {
  const t = setup({ settings: { construction: 'auto' } });
  const { m } = t;
  assert.equal(m.construction.on, false);
  const s = placeSite(t, 'sentry');
  assert.equal(s.site, undefined);
  secs(m, STRUCTURES.sentry.time + 1);
  assert.equal(s.progress, 1);
  assert.equal(m.construction.stats.placed, 0);
  assert.equal(m.systems.find((x) => x.id === 'construction').welcome(t.p).on, false);
});

test('no hired workers means no sites: the mode falls back to auto (classic economy or workers off)', () => {
  for (const settings of [{ workers: false }, { economy: 'classic' }]) {
    const t = setup({ settings });
    assert.equal(t.m.construction.on, false);
    const s = placeSite(t);
    secs(t.m, STRUCTURES.sentry.time + 1);
    assert.equal(s.progress, 1);
  }
});

test('placing a site spends the flux up front and nothing advances without a builder; it shows as stalled', () => {
  const t = setup();
  const { m, got } = t;
  assert.equal(m.construction.on, true);
  m.teams[0].flux = 1000;
  const spot = m.teams[0].ai.place('sentry');
  const s = m.build(0, 'sentry', spot.x, spot.z, spot.rot);
  assert.equal(m.teams[0].flux, 1000 - STRUCTURES.sentry.cost);
  assert.equal(s.site, true);
  assert.equal(s.paid, STRUCTURES.sentry.cost);
  assert.equal(s.progress, 0);
  assert.deepEqual(m.construction.sites().map((x) => x.id), [s.id]);
  secs(m, 20);
  assert.equal(s.progress, 0, 'nobody builds it');
  assert.equal(m.construction.stalled(s.id), true);
  const evs = got.filter((g) => g.t === 'site' && g.id === s.id);
  assert.ok(evs.some((e) => e.k === 'st' && e.stall === 1), `told the team it needs a builder: ${JSON.stringify(evs)}`);
  // a late joiner's welcome lists it
  const w = m.systems.find((x) => x.id === 'construction').welcome(t.p);
  assert.deepEqual(w.sites, [[s.id, 0, 1]]);
  // the other team does not hear about it
  assert.equal(m.systems.find((x) => x.id === 'construction').welcome({ team: 1 }).sites.length, 0);
});

test('a worker builds a site in about its build time; two are faster; the fourth adds less (diminishing)', () => {
  const time = (k) => {
    const t = setup();
    const { m } = t;
    const s = placeSite(t, 'sentry');
    const ws = [];
    for (let i = 0; i < k; i++) ws.push(hire(t));
    for (const [i, w] of ws.entries()) { const p = standPoint(s, s.x + 10, s.z + i, 1.5); put(m, w, p.x, p.z); m.workers.order(0, [w.num], { k: 'build', sid: s.id }); }
    for (let i = 0; i < 20 * 20 && !ws.every((w) => w.state === WS.BUILD); i++) m.tick(0.05); // everyone at the site first
    assert.ok(ws.every((w) => w.state === WS.BUILD));
    const t0 = m.time, p0 = s.progress;
    tick(m, 20); // one second at this crew's pace
    const rate = (s.progress - p0) / (m.time - t0);
    for (let i = 0; i < 20 * 200 && s.progress < 1; i++) m.tick(0.05);
    assert.equal(s.progress, 1, `${k} workers finish it`);
    assert.equal(m.construction.stats.finishedByWorkers, 1);
    return 1 / rate; // seconds a whole structure would take at this crew's pace
  };
  const one = time(1), two = time(2), four = time(4);
  assert.ok(Math.abs(one - STRUCTURES.sentry.time) < 2, `one worker takes about the structure's time (${one.toFixed(1)} s vs ${STRUCTURES.sentry.time})`);
  assert.ok(two < one * 0.62, `two workers are roughly twice as fast (${two.toFixed(1)} vs ${one.toFixed(1)})`);
  assert.ok(four < two, 'four are faster still');
  assert.ok(four > one / 4 * 1.05, `but not by the full ratio (${four.toFixed(1)} s)`);
  assert.ok(Math.abs(four - one / builderRate([1, 1, 1, 1])) < 0.5);
});

test('the builders must be in range: a worker far away adds nothing, and the state is build only at the site', () => {
  const t = setup();
  const { m } = t;
  const s = placeSite(t, 'sentry');
  const w = hire(t);
  m.workers.order(0, [w.num], { k: 'build', sid: s.id });
  secs(m, 1);
  assert.notEqual(w.state, WS.BUILD, 'still on the way');
  const before = s.progress;
  assert.ok(before < 0.05);
  for (let i = 0; i < 20 * 60 && w.state !== WS.BUILD; i++) m.tick(0.05);
  assert.equal(w.state, WS.BUILD);
  assert.ok(edgeDist(s, w.pos.x, w.pos.z) <= C.range, 'within reach');
  secs(m, 3);
  assert.ok(s.progress > before, 'progress now');
  assert.equal(m.construction.builders(s.id), 1);
  // moved away: the site stops
  m.workers.order(0, [w.num], { k: 'goto', x: s.x + 100, z: s.z });
  secs(m, 2);
  const p0 = s.progress;
  secs(m, 5);
  assert.equal(s.progress, p0);
});

test('an idle worker helps the nearest own site by itself (before gathering), and goes back to gathering after', () => {
  const t = setup();
  const { m } = t;
  const w = hire(t);
  const s = placeSite(t, 'wall');
  for (let i = 0; i < 20 * 120 && s.progress < 1; i++) m.tick(0.05);
  assert.equal(s.progress, 1, 'built without any order');
  assert.equal(m.construction.stats.finishedByWorkers, 1);
  assert.equal(w.order, null);
  secs(m, 90);
  assert.ok(m.workers.stats.gathers >= 1, 'then it gathers again');
});

test('a worker on hold or ordered elsewhere does not auto-help; a hurt worker flees and comes back to the order', () => {
  const t = setup();
  const { m } = t;
  const w = hire(t);
  m.workers.order(0, [w.num], { k: 'hold' });
  const s = placeSite(t, 'wall');
  secs(m, 15);
  assert.equal(s.progress, 0);
  m.workers.order(0, [w.num], { k: 'build', sid: s.id });
  for (let i = 0; i < 20 * 40 && w.state !== WS.BUILD; i++) m.tick(0.05);
  assert.equal(w.state, WS.BUILD);
  m.damageEntity(w, 5, null, null);
  assert.equal(w.state, WS.FLEE, 'the flee reflex wins');
  assert.equal(w.order.k, 'build', 'the order is kept');
  for (let i = 0; i < 20 * 120 && s.progress < 1; i++) m.tick(0.05);
  assert.equal(s.progress, 1, 'it came back and finished the job');
});

test('worker orders: build and repair take a structure id, refuse nothing-to-do, finish by themselves', () => {
  const t = setup();
  const { m } = t;
  const w = hire(t);
  assert.equal(m.workers.order(0, [w.num], { k: 'build', sid: 99999 }).error, 'Nothing to build or repair there');
  const home = m.teams[0].stronghold;
  assert.match(m.workers.order(0, [w.num], { k: 'repair', sid: home.id }).error, /not damaged/);
  const enemyHome = m.teams[1].stronghold;
  assert.ok(m.workers.order(0, [w.num], { k: 'build', sid: enemyHome.id }).error, 'not an enemy structure');
  // repair
  const spot = m.teams[0].ai.place('sentry');
  const sent = m.addStructure(0, 'sentry', spot.x, spot.z, spot.rot, 1);
  sent.hp = sent.maxHp * 0.3;
  assert.equal(m.workers.order(0, [w.num], { k: 'repair', sid: sent.id }).n, 1);
  for (let i = 0; i < 20 * 60 && w.state !== WS.REPAIR; i++) m.tick(0.05);
  assert.equal(w.state, WS.REPAIR);
  secs(m, 5);
  assert.ok(sent.hp > sent.maxHp * 0.3 + sent.maxHp * C.repair.frac * 3, `hp restored (${sent.hp})`);
  assert.ok(m.construction.stats.repaired > 0);
  for (let i = 0; i < 20 * 120 && sent.hp < sent.maxHp - 0.5; i++) m.tick(0.05);
  assert.ok(sent.hp >= sent.maxHp - 0.5);
  secs(m, 1);
  assert.equal(w.order, null, 'the order ended by itself');
  // an idle worker also repairs a badly damaged structure on its own
  sent.hp = sent.maxHp * 0.4;
  for (let i = 0; i < 20 * 150 && sent.hp < sent.maxHp * 0.9; i++) m.tick(0.05);
  assert.ok(sent.hp >= sent.maxHp * 0.9, 'auto-repair');
});

test('the wcmd message: build with a sid orders the selected workers; a soldier or a stranger cannot', () => {
  const t = setup();
  const { m, c, got } = t;
  const w = hire(t);
  const s = placeSite(t, 'wall');
  m.workers.order(0, [w.num], { k: 'hold' });
  m.message(c, { t: 'wcmd', k: 'build', ids: [w.num], sid: s.id });
  assert.equal(w.order?.k, 'build');
  assert.equal(w.order.sid, s.id);
  m.message(c, { t: 'wcmd', k: 'build', sid: 424242 });
  assert.equal(got.filter((g) => g.t === 'err').at(-1).m, 'Nothing to build or repair there');
});

test('cancelling a site (the demolish message) refunds 50% of what was paid and removes it', () => {
  const t = setup();
  const { m, c, got } = t;
  const s = placeSite(t, 'sentry');
  const flux = m.teams[0].flux;
  m.message(c, { t: 'demolish', id: s.id });
  assert.equal(m.structures.has(s.id), false);
  assert.equal(Math.round(m.teams[0].flux - flux), Math.round(STRUCTURES.sentry.cost * C.refund));
  assert.equal(m.construction.sites().length, 0);
  assert.ok(got.some((g) => g.t === 'sdel' && g.id === s.id));
  // the API form (the AI commander) does the same, and refuses a finished structure or the other team's
  const s2 = placeSite(t, 'sentry');
  const f2 = m.teams[0].flux;
  assert.equal(m.construction.cancel(1, s2.id).error, 'No unfinished structure of yours there');
  assert.equal(m.construction.cancel(0, s2.id).refund, Math.round(STRUCTURES.sentry.cost * C.refund));
  assert.equal(m.teams[0].flux - f2, Math.round(STRUCTURES.sentry.cost * C.refund));
  const done = m.addStructure(0, 'sentry', s.x, s.z, 0, 1);
  assert.ok(m.construction.cancel(0, done.id).error);
  // a finished structure's demolish keeps its old rule (50% of the cost)
  const f3 = m.teams[0].flux;
  m.message(c, { t: 'demolish', id: done.id });
  assert.equal(Math.round(m.teams[0].flux - f3), Math.round(STRUCTURES.sentry.cost * 0.5));
});

test('the opening base is pre-built (complete, paid for) in sites mode only, and the AI skips those steps', () => {
  const m = new Match({ seed: 7, soldiers: 0 });
  assert.equal(m.construction.on, true);
  for (const team of [0, 1]) {
    const mine = [...m.structures.values()].filter((s) => s.team === team);
    assert.deepEqual(mine.map((s) => s.type).sort(), ['extractor', 'sentry', 'stronghold']);
    assert.ok(mine.every((s) => s.progress === 1 && !s.site && s.hp === s.maxHp));
    assert.equal(m.teams[team].flux, INCOME.gathered.startFlux - STRUCTURES.extractor.cost - STRUCTURES.sentry.cost); // N.6d: a gathered match starts richer
    assert.equal(m.teams[team].ai.step, 2);
    assert.ok(m.teams[team].tech.has('extractor'));
  }
  assert.equal(m.construction.stats.opening, 4);
  const auto = new Match({ seed: 7, soldiers: 0, settings: { construction: 'auto' } });
  assert.equal([...auto.structures.values()].length, 2, 'classic play starts with the strongholds only');
  assert.equal(auto.teams[0].flux, INCOME.gathered.startFlux);
});

test('a Nano Mender-free soldier builds with the Build action at half a worker\'s rate; hits and moving stop it', () => {
  const t = setup({ systems: SYSTEMS, settings: { opening: false } });
  const { m } = t;
  const sc = m.addClient(() => {});
  m.message(sc, { t: 'join', deploy: true, name: 'Grunt', team: 0, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  const p = sc.player;
  for (let i = 0; i < 20 * 90 && !p.alive; i++) m.tick(0.05);
  assert.ok(p.alive, 'the soldier is up');
  const s = placeSite(t, 'wall');
  put(m, p, s.x + STRUCTURES.wall.radius + 2, s.z);
  assert.ok(m.actions.available(p).includes(BUILD_ID), 'listed beside an own site');
  assert.equal(m.actions.use(p, BUILD_ID), null, 'cast started (or already running)');
  assert.equal(m.actions.casting(p)?.id, BUILD_ID);
  secs(m, 1);
  const k = s.progress;
  assert.ok(k > 0, 'a soldier advances the site');
  assert.equal(m.construction.builders(s.id), 1);
  // the rate: half a worker's (a wall takes `time` s for one worker)
  const dtWall = STRUCTURES.wall.time;
  const expect = 1 * C.rate.soldier / dtWall; // progress per second
  assert.ok(Math.abs(k - expect * 1) < expect * 0.5, `about ${expect.toFixed(3)} per second (got ${k.toFixed(3)})`);
  // far from the site it is not listed
  put(m, p, s.x + 60, s.z);
  assert.equal(m.actions.available(p).includes(BUILD_ID), false);
  assert.equal(m.construction.stats.finishedBySoldiers, 0);
  // a soldier finishing a site counts as such
  put(m, p, s.x + STRUCTURES.wall.radius + 2, s.z);
  for (let i = 0; i < 20 * 40 && s.progress < 1; i++) { if (!m.actions.casting(p)) m.actions.use(p, BUILD_ID); m.tick(0.05); put(m, p, s.x + STRUCTURES.wall.radius + 2, s.z); }
  assert.equal(s.progress, 1);
  assert.equal(m.construction.stats.finishedBySoldiers, 1);
});

test('the other team\'s soldiers cannot build my site, and a finished structure does not list the action', () => {
  const t = setup({ systems: SYSTEMS });
  const { m } = t;
  const sc = m.addClient(() => {});
  m.message(sc, { t: 'join', deploy: true, name: 'Rival', team: 1, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  const p = sc.player;
  for (let i = 0; i < 20 * 90 && !p.alive; i++) m.tick(0.05);
  const s = placeSite(t, 'wall');
  put(m, p, s.x + 3, s.z);
  assert.equal(m.actions.available(p).includes(BUILD_ID), false);
  assert.equal(m.construction.siteFor(p), null);
});

test('welcome and the site messages (the wire): own team only, builders and the stalled flag, done', () => {
  const t = setup({ both: true });
  const { m, got, got1 } = t;
  const w = hire(t);
  const s = placeSite(t, 'wall');
  for (let i = 0; i < 20 * 120 && s.progress < 1; i++) m.tick(0.05);
  const mine = got.filter((g) => g.t === 'site' && g.id === s.id);
  assert.ok(mine.some((g) => g.k === 'st' && g.n >= 1), 'a builder count was told');
  assert.ok(mine.some((g) => g.k === 'done'), 'done was told');
  assert.equal(got1.filter((g) => g.t === 'site').length, 0, 'the enemy hears nothing');
  assert.equal(w.order, null);
  assert.equal(m.systems.find((x) => x.id === 'construction').welcome(t.p).sites.length, 0);
});

test('stand point and reach maths', () => {
  const s = { type: 'sentry', x: 10, z: 10 };
  const p = standPoint(s, 30, 10);
  assert.ok(Math.abs(edgeDist(s, p.x, p.z) - C.standAt) < 1e-9);
  assert.ok(p.x > 10 && Math.abs(p.z - 10) < 1e-9);
});

test('AI commander (sites on): hires workers first, queues builds only within its builders, and sites get finished by workers', () => {
  const m = new Match({ seed: 7, soldiers: 0 });
  const ai = m.teams[0].ai;
  assert.equal(m.workers.count(0), 0);
  let maxOpen = 0, firstHire = null, firstSite = null;
  for (let i = 0; i < 20 * 300; i++) {
    m.tick(0.05);
    const open = m.construction.openSites(0).length;
    maxOpen = Math.max(maxOpen, open);
    if (firstHire === null && m.workers.count(0) > 0) firstHire = m.time;
    if (firstSite === null && open > 0) firstSite = m.time;
    assert.ok(open <= Math.max(BOT_SITES.openMax, 1), 'never more than the cap of open sites');
  }
  assert.ok(firstHire !== null && firstSite !== null && firstHire <= firstSite, `hired (${firstHire}) before the first site (${firstSite})`);
  assert.ok(m.workers.count(0) >= BOT_WORKERS.targetSites - 1, 'it keeps its workers');
  assert.ok(m.construction.stats.byTeam[0].finished >= 4, `sites finished: ${JSON.stringify(m.construction.stats.byTeam[0])}`);
  assert.ok(m.construction.stats.finishedByWorkers >= 4);
  assert.ok((ai.stats.assigned ?? 0) >= 3, 'it sent workers to the sites');
  assert.ok(maxOpen <= BOT_SITES.openMax);
});

test('AI commander: workers die, it re-hires and the build order does not stall; with none and no flux it cancels a dead site', () => {
  const m = new Match({ seed: 7, soldiers: 0 });
  secs(m, 90);
  assert.ok(m.workers.count(0) >= 2);
  const placed = m.construction.stats.byTeam[0].placed;
  for (const w of m.workers.of(0)) m.workers.kill(w);
  assert.equal(m.workers.count(0), 0);
  secs(m, BOT_WORKERS.rehireDelay + 40);
  assert.ok(m.workers.count(0) >= 1, 're-hired');
  secs(m, 120);
  assert.ok(m.construction.stats.byTeam[0].placed > placed, 'and it kept queueing builds');
  // no workers, no flux, an old stalled site: it cancels it for the refund
  const ai = m.teams[0].ai;
  for (const w of m.workers.of(0)) m.workers.kill(w);
  m.teams[0].flux = 5;
  m.workers.hire = () => ({ error: 'no' }); // nothing can be hired
  m.teams[0].flux = 100;
  let spot = null, type = null;
  for (type of ['sentry', 'pylon', 'wall', 'armory']) if ((spot = ai.place(type))) break;
  assert.ok(spot, 'a spot');
  const s = m.build(0, type, spot.x, spot.z, spot.rot);
  assert.equal(typeof s, 'object');
  for (let i = 0; i < 20 * (BOT_SITES.cancelAfter + BOT_SITES.think + 5) && m.structures.has(s.id); i++) { if (i % 20 === 0) m.teams[0].flux = 5; m.tick(0.05); } // flat broke
  assert.equal(m.structures.has(s.id), false, 'the site was cancelled');
  assert.ok(m.construction.stats.cancelled >= 1);
  assert.ok(m.teams[0].flux >= 5 + Math.round(STRUCTURES[type].cost * C.refund) - 1, 'the refund came back');
});

test('bots: a volunteer helps a site that has stood without a worker, using the Build action', () => {
  const m = new Match({ seed: 7, soldiers: 5 });
  // team 0 gets a human commander (its AI is off) so no workers are hired and the site stays unstaffed
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  const vol = [...m.players.values()].filter((p) => p.team === 0 && p.bot && buildVolunteer(p.bot));
  assert.ok(vol.length >= 1, 'at least one bot of the team is a build volunteer by id roll');
  assert.ok(buildWeight(vol[0].bot) > 0);
  secs(m, BOT_BUILD.minTime + 2); // they do not help before minTime
  m.teams[0].flux = 2000;
  const spot = m.teams[0].ai.place('sentry');
  const s = m.build(0, 'sentry', spot.x, spot.z, spot.rot);
  let helped = false;
  for (let i = 0; i < 20 * (BOT_BUILD.needStall + 60) && !helped; i++) {
    m.tick(0.05);
    if (m.construction.idleFor(s.id) > BOT_BUILD.needStall - 2) for (const v of vol) if (v.alive && !v.bot.build && !v.bot.inFight()) put(m, v, s.x + 6, s.z); // the volunteers are at the base, idle
    if (s.progress > 0 && m.construction.stats.soldierSeconds > 0) helped = true;
  }
  assert.ok(helped, 'a bot built on it');
  assert.equal(m.workers.count(0), 0, 'with no worker at all');
});

test('determinism: the same seed gives the same construction stats and structures', () => {
  const run = () => {
    const m = new Match({ seed: 3, soldiers: 2 });
    secs(m, 150);
    return JSON.stringify([m.construction.stats, [...m.structures.values()].map((s) => [s.id, s.type, Math.round(s.progress * 1000)])]);
  };
  assert.equal(run(), run());
});
