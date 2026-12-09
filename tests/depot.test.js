// The Ore Depot (N.6d, DESIGN §17.7): a cheap forward drop-off. Placement (near a seam, no territory needed, the per-team limit, none in
// a classic economy), delivery by soldiers and workers at the nearest finished depot (not at an unfinished site), the bots' trip to it,
// the AI commander placing one beside a far seam, and the client model.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, BUILD_MENU } from '../shared/game/data.js';
import { canPlace, inTerritory } from '../shared/game/rules.js';
import { DEPOT, ECONOMY as E, ECONOMY_TEXT, BOT_ORE } from '../shared/game/economy-data.js';
import gathering from '../shared/game/systems/gathering.js';
import workers from '../shared/game/systems/workers.js';
import construction from '../shared/game/systems/construction.js';
import { WS } from '../shared/game/workers-data.js';
import { thinkGather } from '../shared/game/bot-gather.js';

const tick = (m, n = 1) => { for (let i = 0; i < n && !m.over; i++) m.tick(0.05); };
const secs = (m, s) => tick(m, Math.ceil(s * 20) + 1);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const put = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; if (q.vel) q.vel.x = q.vel.z = 0; };

/** A match with a human commander on team 0 (its AI is off), no bots, the economy systems only. */
function setup({ seed = 5, settings = {}, systems = [gathering, workers, construction] } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: { opening: false, ...settings }, systems });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  m.teams[0].flux = 5000;
  return { m, home: m.teams[0].stronghold };
}

/** A valid depot spot beside the team's farthest own seam (a fixed sweep, as the AI does). */
function depotSpot(m, team = 0, kinds = ['flank']) {
  const home = m.teams[team].stronghold, ctx = { ...m.placementContext(team), flux: 1e9 };
  const seams = m.gathering.seams.filter((q) => q.side === team && kinds.includes(q.kind)).sort((a, b) => flat(b, home) - flat(a, home));
  for (const q of seams) {
    for (let i = 0; i < 36; i++) {
      const a = i * 0.7, r = 9 + (i % 3) * 5;
      const res = canPlace(ctx, team, 'depot', q.x + Math.sin(a) * r, q.z + Math.cos(a) * r, 0);
      if (res.ok) return { ...res, seam: q };
    }
  }
  return null;
}
/** Places a depot for team 0 and finishes it at once. */
function finishedDepot(m, team = 0) {
  const spot = depotSpot(m, team);
  assert.ok(spot, 'a depot spot');
  const s = m.build(team, 'depot', spot.x, spot.z, 0);
  assert.equal(typeof s, 'object', String(s));
  s.progress = 1; s.hp = s.maxHp; m.completeStructure(s);
  return { s, seam: spot.seam };
}

test('data: a cheap structure in the build menu (key 0), limited per team, with its own delivery range', () => {
  const d = STRUCTURES.depot;
  assert.ok(d && d.depot);
  assert.ok(d.cost < STRUCTURES.extractor.cost, 'cheaper than an extractor');
  assert.equal(BUILD_MENU.indexOf('depot'), 9, 'the 10th entry: key 0');
  assert.ok(d.max >= 1);
  assert.ok(DEPOT.seamRange > 0 && DEPOT.deliverRange > 0);
  assert.equal(d.territory, undefined, 'it claims no ground');
});

test('placement: only near an ore seam, and there it needs no territory; far from seams it is refused', () => {
  const { m, home } = setup();
  const spot = depotSpot(m);
  assert.ok(spot, 'a spot beside a flank seam');
  assert.ok(!inTerritory(m.structures.values(), 0, spot.x, spot.z), 'outside the territory');
  assert.ok(flat(spot, spot.seam) <= DEPOT.seamRange);
  // A sentry at the same spot is refused: the territory rule still holds for everything else.
  const ctx = { ...m.placementContext(0), flux: 1e9 };
  assert.equal(canPlace(ctx, 0, 'sentry', spot.x, spot.z, 0).ok, false);
  // Inside the territory but far from every seam: refused.
  const near = m.gathering.seams.reduce((a, q) => Math.min(a, flat(q, { x: home.x, z: home.z + 40 })), Infinity);
  if (near > DEPOT.seamRange + 2) {
    const r = canPlace(ctx, 0, 'depot', home.x, home.z + 40, 0);
    assert.equal(r.ok, false);
    assert.equal(r.reason, ECONOMY_TEXT.nearSeam);
  }
  assert.equal(typeof m.build(0, 'depot', spot.x, spot.z, 0), 'object');
});

test('the per-team limit holds, and a classic economy (no seams) cannot place one', () => {
  const { m } = setup();
  let placed = 0;
  for (const q of m.gathering.seams.filter((s) => s.side === 0)) {
    const ctx = { ...m.placementContext(0), flux: 1e9 };
    for (let i = 0; i < 24; i++) {
      const a = i * 0.9, r = 9 + (i % 3) * 5;
      const res = canPlace(ctx, 0, 'depot', q.x + Math.sin(a) * r, q.z + Math.cos(a) * r, 0);
      if (res.ok && typeof m.build(0, 'depot', res.x, res.z, 0) === 'object') { placed++; break; }
    }
  }
  assert.equal(placed, STRUCTURES.depot.max, 'stops at the limit');
  const c = setup({ settings: { economy: 'classic' } });
  assert.equal(c.m.gathering.seams.length, 0);
  const r = c.m.build(0, 'depot', c.home.x, c.home.z + 30, 0);
  assert.equal(r, ECONOMY_TEXT.nearSeam);
});

test('a soldier delivers at a finished depot (not at an unfinished site) and the delivery is booked as a depot delivery', () => {
  const m = new Match({ seed: 5, soldiers: 0, settings: { opening: false } });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Hauler', team: 0, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  secs(m, MATCH.firstSpawnTime + 0.5);
  const p = c.player;
  assert.ok(p.alive);
  m.teams[0].flux = 5000;
  const spot = depotSpot(m);
  const s = m.build(0, 'depot', spot.x, spot.z, 0);
  assert.ok(s.site && s.progress < 1, 'a construction site first');
  m.gathering.setCarry(p, 60);
  put(m, p, s.x + STRUCTURES.depot.radius + 2, s.z);
  const before = m.teams[0].flux;
  tick(m, 3);
  assert.equal(m.gathering.carryOf(p), 60, 'an unfinished depot takes nothing');
  s.progress = 1; s.hp = s.maxHp; m.completeStructure(s);
  tick(m, 3);
  assert.equal(m.gathering.carryOf(p), 0, 'delivered');
  assert.ok(m.teams[0].flux - before >= 60 - 1);
  assert.equal(m.gathering.stats.points.depot.soldier, 60);
  assert.equal(m.gathering.stats.income[0].soldier, 60);
  // The enemy's depot is not a drop-off for team 0.
  assert.equal(m.gathering.dropOffAt(1, s.x, s.z), null);
});

test('a loaded worker walks to the nearest drop-off: the depot beside its seam, not the far stronghold', () => {
  const { m, home } = setup();
  const { s, seam } = finishedDepot(m);
  m.teams[0].flux = 5000;
  const w = m.workers.hire(0).worker;
  assert.ok(w);
  put(m, w, seam.x + 2, seam.z);
  m.workers.order(0, [w.num], { k: 'gather', seam: seam.id });
  w.ore = w.def.carry; // full: it must go and deliver
  let to = null;
  for (let i = 0; i < 20 * 60 && m.workers.stats.deliveries === 0; i++) { m.tick(0.05); if (w.state === WS.DELIVER && !to) to = { x: w.pos.x, z: w.pos.z }; }
  assert.ok(m.workers.stats.deliveries > 0, 'it delivered');
  assert.ok(m.workers.stats.depot > 0 && m.gathering.stats.points.depot.worker > 0, 'at the depot');
  assert.ok(flat(w.pos, s) < flat(w.pos, home), 'it stands by the depot, not at home');
});

test('bots carry their load to the nearest drop-off (a depot near their seam)', () => {
  const m = new Match({ seed: 3, soldiers: 2, settings: { workers: false } });
  const { s, seam } = finishedDepot(m);
  const bot = [...m.players.values()].find((q) => q.team === 0 && q.bot);
  for (let i = 0; i < 20 * 30 && !bot.alive; i++) m.tick(0.05);
  assert.ok(bot.alive);
  put(m, bot, seam.x + 2, seam.z);
  bot.bot.gather = { phase: 'go', seam, since: m.time, x: seam.x, z: seam.z };
  m.gathering.setCarry(bot, E.carry.capacity); // full at the seam: the job turns home
  bot.bot.threats = 0; bot.bot.clearTarget?.();
  thinkGather(bot.bot);
  const job = bot.bot.gather;
  assert.equal(job?.phase, 'back');
  assert.ok(Math.hypot(job.x - s.x, job.z - s.z) < STRUCTURES.depot.radius + DEPOT.deliverRange, `its trip ends at the depot (${Math.round(job.x)}, ${Math.round(job.z)})`);
});

test('the AI commander puts a depot beside a far seam and its team delivers there (AI-only match)', () => {
  const m = new Match({ seed: 3, soldiers: 5 });
  let t = 0;
  while (m.time < 9 * 60 && !(m.gathering.stats.points.depot.n > 0)) { m.tick(0.05); t++; }
  const placed = m.teams.map((tm) => tm.ai.stats.depots ?? 0);
  assert.ok(placed[0] + placed[1] > 0, `depots placed ${placed}`);
  assert.ok(m.gathering.stats.points.depot.n > 0, 'ore delivered at a depot');
  for (const s of m.structures.values()) {
    if (s.type !== 'depot') continue;
    const home = m.teams[s.team].stronghold;
    assert.ok(flat(s, home) > BOT_ORE.depot.minHomeDist - DEPOT.seamRange, 'forward, not at home');
  }
  void t; void E;
});
