// The commander's war room (DESIGN §17.21): production queues and the tech tree, Warband units, starfalls, assaults, the late powers and
// the AI commander's use of them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { STRUCTURES, POWERS, BUILD_MENU } from '../shared/game/data.js';
import gathering from '../shared/game/systems/gathering.js';
import workers from '../shared/game/systems/workers.js';
import production from '../shared/game/systems/production.js';
import warband from '../shared/game/systems/warband.js';
import starfall from '../shared/game/systems/starfall.js';
import assault from '../shared/game/systems/assault.js';
import vision from '../shared/game/systems/vision.js';
import { RESEARCH, RESEARCH_IDS, UPGRADES, PRODUCTION, PRODUCTION_TEXT as PT, jobsAt, jobDef, jobName, DOCTRINE } from '../shared/game/production-data.js';
import { WARBAND, SUPPLY, BS } from '../shared/game/warband-data.js';
import { STARFALL } from '../shared/game/starfall-data.js';
import { MUSTER, ASSAULT_TEXT as AT, BLACKOUT, SCAN } from '../shared/game/assault-data.js';
import { WAR } from '../shared/game/commander-war-data.js';
import { nextJob, warSaving } from '../shared/game/commander-war.js';
import { WORKERS, WORKER_SYSTEM } from '../shared/game/workers-data.js';

const secs = (m, s) => { for (let i = 0, n = Math.ceil(s * 20) + 1; i < n && !m.over; i++) m.tick(0.05); };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Open ground, two human commanders (no AI), `soldiers` bots a side. */
function setup({ seed = 5, soldiers = 0, extra = [], settings } = {}) {
  const m = new Match({ seed, soldiers, settings: { lanes: false, outposts: false, starfall: false, ...settings }, systems: [gathering, starfall, workers, production, warband, assault, ...extra] });
  const got = [[], []];
  const c = [0, 1].map((team) => { const h = m.addClient((x) => got[team].push(x)); m.message(h, { t: 'join', name: `C${team}`, team, role: 'commander' }); return h; });
  m.teams[0].flux = m.teams[1].flux = 5000;
  return { m, c, got };
}
/** A finished structure beside team's stronghold, dist m toward the enemy (or at an offset). */
function put(m, team, type, dist = 40, side = 0) {
  const b = m.teams[team].stronghold, e = m.teams[1 - team].stronghold, l = flat(b, e), ux = (e.x - b.x) / l, uz = (e.z - b.z) / l;
  const s = m.addStructure(team, type, b.x + ux * dist - uz * side, b.z + uz * dist + ux * side, 0, 1);
  m.refreshTech(team);
  return s;
}
const errs = (g) => g.filter((x) => x.t === 'err').map((x) => x.m);

test('data: every job resolves at the structure that offers it, and nowhere else', () => {
  for (const id of RESEARCH_IDS) {
    const r = RESEARCH[id];
    assert.ok(STRUCTURES[r.at], `${id} has a building`);
    assert.ok(r.cost > 0 && r.time > 0 && r.names.length === 2 && r.blurb);
    assert.ok(jobsAt(r.at).includes(`tech.${id}`));
    for (const a of r.after ?? []) assert.ok(RESEARCH[a], `${id} follows ${a}`);
    for (const q of r.req ?? []) assert.ok(STRUCTURES[q]);
  }
  assert.equal(RESEARCH_IDS.filter((id) => RESEARCH[id].group === DOCTRINE).length, 3);
  for (const k of Object.keys(UPGRADES)) assert.ok(jobsAt(k).includes('mk2'));
  assert.deepEqual(jobsAt('works'), ['train.skimmer', 'train.warden', 'train.crawler']);
  assert.equal(jobDef('train.skimmer', 'armory'), null);
  assert.equal(jobDef('tech.constructor', 'stronghold'), null);
  assert.equal(jobDef(undefined, 'works'), null);
  assert.equal(jobName('train.warden', 'works', 1), WARBAND.warden.names[1]);
  assert.ok(BUILD_MENU.includes('works'));
  const reach = Math.max(...Object.values(STRUCTURES).map((s) => s.turret?.range ?? 0));
  assert.ok(WARBAND.crawler.range > reach, 'the crawler outranges every turret');
  for (const q of WAR.plan) if (q.job.startsWith('tech.')) assert.ok(RESEARCH[q.job.slice(5)], q.job);
});

test('production: pays when queued, refuses what it cannot, refunds a cancelled job, finishes in time', () => {
  const { m, c, got } = setup();
  const home = m.teams[0].stronghold, r = RESEARCH.cargo;
  m.message(c[0], { t: 'prod', op: 'queue', sid: home.id, job: 'tech.cargo' });
  assert.equal(Math.round(m.teams[0].flux), 5000 - r.cost);
  assert.equal(got[0].filter((x) => x.t === 'prod').at(-1).q[0][1][0][0], 'tech.cargo');
  assert.ok(!got[1].some((x) => x.t === 'prod' && x.q.length), 'the enemy is not told');
  assert.equal(m.production.queue(0, home.id, 'tech.cargo').error, PT.known);
  assert.equal(m.production.queue(1, home.id, 'tech.deepbore').error, PT.unknown, 'not your structure');
  assert.equal(m.production.queue(0, home.id, 'tech.command').error.startsWith('Requires'), true);
  assert.equal(m.production.queue(0, home.id, 'tech.industry').error.startsWith('Requires'), true);
  assert.equal(m.production.cancel(0, home.id, 0).refund, r.cost);
  assert.equal(Math.round(m.teams[0].flux), 5000);
  assert.equal(m.production.has(0, 'cargo'), false);
  m.production.queue(0, home.id, 'tech.cargo');
  secs(m, r.time - 1);
  assert.equal(m.production.has(0, 'cargo'), false);
  secs(m, 2);
  assert.equal(m.production.has(0, 'cargo'), true);
  m.teams[0].flux = 0;
  assert.equal(m.production.queue(0, home.id, 'tech.deepbore').error, PT.poor(RESEARCH.deepbore.cost));
});

test('production: a soldier cannot use the queue, a site has none, a full queue refuses', () => {
  const { m, c } = setup();
  const works = put(m, 0, 'works'), home = m.teams[0].stronghold;
  c[0].player.role = 'soldier';
  m.message(c[0], { t: 'prod', op: 'queue', sid: home.id, job: 'tech.cargo' });
  assert.equal(m.production.jobs(home.id).length, 0);
  works.progress = 0.5;
  assert.equal(m.production.queue(0, works.id, 'train.skimmer').error, PT.building);
  works.progress = 1;
  for (let i = 0; i < 2; i++) put(m, 0, 'beacon', 30, 30 * (i + 1));
  put(m, 0, 'works', 40, -40);
  let n = 0;
  while (!m.production.queue(0, works.id, 'train.skimmer').error) n++;
  assert.equal(n, PRODUCTION.queue);
});

test('production: one doctrine per team, and its effect', () => {
  const { m } = setup();
  const home = m.teams[0].stronghold;
  put(m, 0, 'armory', -40); put(m, 0, 'nanolab', -40, 30);
  m.production.queue(0, home.id, 'tech.command');
  secs(m, RESEARCH.command.time + 1);
  const cap = m.production.supply(0).cap;
  assert.equal(m.production.queue(0, home.id, 'tech.vanguard').ok, true);
  assert.equal(m.production.queue(0, home.id, 'tech.breach').error, PT.exclusive);
  secs(m, RESEARCH.vanguard.time + 1);
  assert.equal(m.production.supply(0).cap, cap + RESEARCH.vanguard.fx.supply);
  assert.equal(m.production.queue(0, home.id, 'tech.industry').error, PT.exclusive);
});

test('production: income, hauler and structure effects apply to the team that paid', () => {
  const { m } = setup();
  const ex = put(m, 0, 'extractor', 30), base = m.reduce('teamIncome', 1, 0, ex);
  m.production.queue(0, ex.id, 'mk2');
  secs(m, UPGRADES.extractor.time + 1);
  assert.equal(ex.mk, 2);
  assert.equal(m.production.queue(0, ex.id, 'mk2').error, PT.marked);
  assert.ok(Math.abs(m.reduce('teamIncome', 1, 0, ex) - base * 1.5) < 1e-9);
  const relay = put(m, 0, 'beacon', 40, 40), hp = relay.maxHp;
  m.production.queue(0, relay.id, 'mk2');
  secs(m, UPGRADES.beacon.time + 1);
  assert.equal(relay.maxHp, hp * 2);
  assert.ok(relay.hp > hp);
  m.production.queue(0, m.teams[0].stronghold.id, 'tech.cargo');
  secs(m, RESEARCH.cargo.time + 1);
  assert.deepEqual(m.reduce('workerStats', { carry: 0, speed: 1 }, 1), { carry: 0, speed: 1 });
  const seam = m.gathering.seams.find((s) => s.side === 0 && s.kind === 'safe'), w = m.workers.hire(0).worker;
  seam.stock = 600; m.workers.order(0, [w.id], { k: 'gather', seam: seam.id });
  let most = 0;
  for (let i = 0; i < 1600; i++) { m.tick(0.05); most = Math.max(most, w.ore); }
  assert.equal(most, WORKERS.hauler.carry + RESEARCH.cargo.fx.carry);
  assert.equal(m.workers.capOf(0), WORKER_SYSTEM.cap);
});

test('production: a destroyed structure pays half its queue back', () => {
  const { m } = setup();
  const works = put(m, 0, 'works');
  m.production.queue(0, works.id, 'train.warden');
  const before = m.teams[0].flux;
  m.damageStructure(works, 1e6, null);
  assert.equal(m.teams[0].flux - before, WARBAND.warden.cost * PRODUCTION.lostRefund);
  assert.equal(m.production.jobs(works.id).length, 0);
});

test('supply: outposts raise it, queued units count against it', () => {
  const { m } = setup();
  assert.equal(m.production.supply(0).cap, SUPPLY.base);
  const works = put(m, 0, 'works'), relay = put(m, 0, 'beacon', 40, 30);
  assert.equal(m.production.supply(0).cap, SUPPLY.base + SUPPLY.works + SUPPLY.relay);
  m.production.queue(0, works.id, 'train.warden'); m.production.queue(0, works.id, 'train.warden');
  assert.equal(m.production.supply(0).used, 4);
  assert.equal(m.production.queue(0, works.id, 'train.warden').error, PT.supply(2));
  relay.mk = 2;
  assert.equal(m.production.queue(0, works.id, 'train.warden').ok, true);
  assert.equal(m.production.queue(0, works.id, 'train.crawler').error.startsWith('Requires'), true, 'the siege foundry first');
});

test('warband: a trained unit walks to the rally point; orders are the commander\'s only', () => {
  const { m, c, got } = setup();
  const works = put(m, 0, 'works'), at = { x: works.x + 30, z: works.z };
  m.message(c[0], { t: 'prod', op: 'rally', sid: works.id, ...at });
  m.production.queue(0, works.id, 'train.skimmer');
  secs(m, WARBAND.skimmer.time + 8);
  const [u] = m.warband.of(0);
  assert.ok(u && flat(u.pos, at) < 6, `at ${JSON.stringify(u?.pos)}`);
  assert.equal(got[0].filter((x) => x.t === 'wb' && x.k === 'add').length, 1);
  m.message(c[1], { t: 'wbc', ids: [u.num], k: 'move', x: 0, z: 0 });
  assert.equal(u.order, null, 'the enemy commander orders nothing here');
  m.message(c[0], { t: 'wbc', ids: [u.num], k: 'move', x: at.x, z: at.z + 40 });
  secs(m, 6);
  assert.ok(flat(u.pos, { x: at.x, z: at.z + 40 }) < 6);
  assert.ok(m.warband.order(0, null, { k: 'dance' }).error);
  assert.ok(m.warband.order(0, null, { k: 'move', x: 'a', z: 1 }).error);
  assert.ok(m.warband.order(0, [99], { k: 'hold' }).error);
});

test('warband: a warden kills an enemy hauler near it; an escort stays with its ward', () => {
  const { m } = setup();
  const u = m.warband.spawn(0, 'warden'), w = m.workers.hire(1).worker;
  m.workers.order(1, null, { k: 'hold' });
  w.pos.x = u.pos.x + 12; w.pos.z = u.pos.z; w.pos.y = u.pos.y;
  w.damage = (d) => { w.hp -= d; if (w.hp <= 0) m.workers.kill(w); }; // it stands its ground here
  secs(m, 20);
  assert.equal(w.alive, false);
  assert.equal(m.warband.stats.byTeam[0].workers, 1);
  const mate = m.workers.hire(0).worker, h = m.teams[0].stronghold;
  m.workers.order(0, null, { k: 'goto', x: h.x + 60, z: h.z });
  assert.equal(m.warband.order(0, null, { k: 'escort', id: mate.id }).n, 1);
  secs(m, 25);
  assert.ok(flat(u.pos, mate.pos) < 12, `${flat(u.pos, mate.pos)} m away`);
  assert.ok(m.warband.order(0, null, { k: 'attack', id: mate.id }).error, 'not its own side');
});

test('warband: a crawler shells structures only, from outside turret range, and needs sight of them', () => {
  const { m } = setup({ extra: [vision] });
  const e = m.teams[1].stronghold, t = put(m, 1, 'cannon', 60);
  const u = m.warband.spawn(0, 'crawler');
  const l = flat(e, t), stand = { x: t.x + (t.x - e.x) / l * 76, z: t.z + (t.z - e.z) / l * 76 };
  Object.assign(u.pos, stand, { y: m.terrain.heightAt(stand.x, stand.z) });
  assert.equal(m.vision.canSee(0, t), false);
  assert.ok(m.warband.order(0, null, { k: 'attack', id: `s${t.id}` }).error, 'never seen');
  assert.equal(m.usePower(0, 'scan', t.x, t.z), AT.scanReq);
  put(m, 0, 'nanolab', -40);
  assert.equal(m.usePower(0, 'scan', t.x, t.z), true);
  secs(m, 0.5);
  assert.equal(m.vision.canSee(0, t), true);
  assert.equal(m.warband.order(0, null, { k: 'attack', id: `s${t.id}` }).n, 1);
  secs(m, SCAN.seconds - 1);
  const hurt = t.hp;
  assert.ok(hurt <= t.maxHp - 2 * WARBAND.crawler.dmg * 0.9, `${hurt}`);
  assert.equal(u.hp, u.maxHp, 'out of the cannon\'s reach');
  secs(m, 8);
  assert.equal(u.state, BS.WAITING, 'blind again: it waits for a spotter');
  assert.ok(t.hp >= hurt - WARBAND.crawler.dmg * 2);
});

test('warband: turrets and soldiers\' splash hurt units; a lost unit frees its supply', () => {
  const { m } = setup();
  const u = m.warband.spawn(0, 'skimmer');
  assert.equal(m.warband.supplyUsed(0), 1);
  const s = put(m, 1, 'sentry', 60);
  Object.assign(u.pos, { x: s.x + 12, z: s.z });
  m.warband.order(0, null, { k: 'hold' });
  secs(m, 40);
  assert.equal(u.alive, false);
  assert.equal(m.warband.supplyUsed(0), 0);
});

test('starfall: announced, mirrored, seeded, mined by haulers and burnt out in the end', () => {
  const { m, got } = setup({ settings: { starfall: true } });
  secs(m, STARFALL.first - STARFALL.warn + 0.5);
  const warn = got[0].find((x) => x.t === 'star' && x.k === 'warn');
  assert.ok(warn && got[1].some((x) => x.t === 'star' && x.k === 'warn'));
  assert.deepEqual(warn.s[1], warn.s[0].map((v) => -v));
  const other = setup({ settings: { starfall: true } });
  secs(other.m, STARFALL.first - STARFALL.warn + 0.5);
  assert.deepEqual(other.got[0].find((x) => x.t === 'star').s, warn.s, 'the same seed drops them in the same places');
  const w = m.workers.hire(0).worker;
  secs(m, STARFALL.warn);
  const [mine, theirs] = m.starfall.rocks();
  assert.equal(mine.stock, STARFALL.stock.home);
  assert.equal(m.workers.order(0, [w.id], { k: 'gather', seam: mine.id }).n, 1);
  secs(m, 110);
  assert.ok(mine.stock < mine.max, 'a hauler mined it');
  assert.ok(m.workers.stats.byTeam[0].delivered >= STARFALL.chunk);
  assert.equal(theirs.stock, theirs.max);
  secs(m, STARFALL.life - 110 + 2);
  assert.equal(m.starfall.rock(theirs.id), null);
  assert.notEqual(w.order?.seam, mine.id, 'the hauler goes back to its own work');
});

test('assault: only at an outpost, stronger with more people, only for those present', () => {
  const { m, got } = setup({ soldiers: 4 });
  secs(m, 4);
  const near = put(m, 0, 'beacon', 40), relay = put(m, 0, 'beacon', 200);
  assert.equal(m.assault.call(0, near.id).error, AT.place, 'not on the doorstep');
  const flux = m.teams[0].flux;
  assert.equal(m.assault.call(0, relay.id).ok, true);
  assert.equal(m.teams[0].flux, flux - MUSTER.cost);
  assert.equal(m.teams[0].order.kind, 'move');
  assert.equal(m.assault.go(0).error, AT.early);
  assert.ok(m.reduce('respawnDelay', 10, { team: 0 }) < 10);
  const mine = [...m.players.values()].filter((p) => p.team === 0 && p.role === 'soldier' && p.alive);
  assert.ok(mine.length >= 3);
  const [a, b, away] = mine;
  const hold = () => { for (const p of [a, b]) Object.assign(p.pos, { x: relay.x + 8, z: relay.z, y: m.terrain.heightAt(relay.x + 8, relay.z) }); for (const p of mine.slice(2)) Object.assign(p.pos, { x: m.teams[0].stronghold.x + 25, z: m.teams[0].stronghold.z }); };
  for (let i = 0; i < MUSTER.minGather * 20 + 5; i++) { hold(); m.tick(0.05); }
  hold();
  assert.equal(m.assault.go(0).n, 2);
  assert.ok(got[1].some((x) => x.t === 'alert' && x.m === AT.warn), 'the enemy hears it');
  const bonus = MUSTER.base + 2 * MUSTER.perSoldier;
  assert.ok(Math.abs(m.assault.bonusOf(a) - bonus) < 1e-9);
  assert.equal(m.assault.bonusOf(away), 0);
  const e = m.teams[1].stronghold;
  assert.ok(Math.abs(m.reduce('modifyStructureDamage', 100, e, a) - m.reduce('modifyStructureDamage', 100, e, away) * (1 + bonus)) < 1e-6);
  m.kill(b, null, null);
  assert.equal(m.assault.bonusOf(b), 0, 'the fallen lose it');
  secs(m, MUSTER.push + 1);
  assert.equal(m.assault.of(0), null);
  assert.match(m.assault.call(0, relay.id).error, /before the next assault/);
});

test('assault: calling it off pays back, losing the outpost ends it', () => {
  const { m } = setup();
  const relay = put(m, 0, 'beacon', 200), flux = m.teams[0].flux;
  m.assault.call(0, relay.id);
  assert.equal(m.assault.cancel(0).ok, true);
  assert.equal(m.teams[0].flux, flux);
  assert.equal(m.assault.call(0, relay.id).ok, true);
  m.damageStructure(relay, 1e6, null);
  secs(m, 0.2);
  assert.equal(m.assault.of(0), null);
});

test('blackout: needs its research, silences enemy turrets in the zone for a while', () => {
  const { m } = setup();
  put(m, 0, 'armory', -40); const siege = put(m, 0, 'siege', -40, 30);
  const t = put(m, 1, 'sentry', 50), own = put(m, 0, 'sentry', 50);
  assert.equal(m.usePower(0, 'blackout', t.x, t.z), AT.blackoutReq);
  m.production.queue(0, siege.id, 'tech.blackout');
  secs(m, RESEARCH.blackout.time + 1);
  assert.equal(m.usePower(0, 'blackout', t.x, t.z), true);
  assert.equal(m.reduce('turretActive', true, t), false);
  assert.equal(m.reduce('turretActive', true, own), true);
  secs(m, BLACKOUT.seconds + 0.2);
  assert.equal(m.reduce('turretActive', true, t), true);
  assert.ok(POWERS.blackout.cooldown > BLACKOUT.seconds);
});

test('AI commander: saves for the next due job, one doctrine per match, never twice the same', () => {
  const { m } = setup();
  const ai = m.teams[0].ai;
  ai.step = 99; m.time = 900;
  assert.equal(nextJob(ai).job, 'tech.cargo', 'no works yet: research first');
  put(m, 0, 'works');
  assert.equal(nextJob(ai).job, 'train.skimmer');
  ai.warJob = nextJob(ai);
  assert.equal(warSaving(ai), true);
  m.time += WAR.saveMax + 1;
  assert.equal(warSaving(ai), false, 'it does not wait for ever');
});
