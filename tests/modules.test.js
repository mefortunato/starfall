// Commander modules (shared/game/systems/modules.js): the commander's equipped modules change
// the team's costs, build times, structure hp, income, turret range and powers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { canPlace } from '../shared/game/rules.js';
import { STRUCTURES, POWERS } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import modules from '../shared/game/systems/modules.js';
import { MODULE_RULES } from '../shared/game/modules-data.js';
import { COMBAT } from '../shared/game/combat-data.js';
COMBAT.turretPlayerDamage = 1; // these tests assert raw turret damage

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, `${msg ?? ''} expected ${b}, got ${a}`);
const mod = (base, tier = 1) => ({ uid: `${base}#${tier}`, base: `module.${base}`, tier, traits: [], found: 0 });

/**
 * A match with a stub inventory. equip: { [player name]: [module items] }. Joins one person per
 * name on team 0 (the first takes the commander seat) and returns the clients' messages.
 */
function setup({ equip = {}, systems = [modules], seed = 5 } = {}) {
  const m = new Match({ seed, soldiers: 2, systems }); // 2: a commander steps down only into a free soldier seat (2c0a751), and Bo holds one
  m.inventory = { modulesOf: (p) => equip[p.name] || [] };
  const people = {};
  for (const [i, name] of Object.keys(equip).entries()) {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team: 0, role: i === 0 ? 'commander' : 'soldier' });
    people[name] = { c, p: c.player, got };
  }
  return { m, people };
}
function spotFor(m, type, team = 0) {
  const b = m.map.bases[team];
  const ctx = () => ({ ...m.placementContext(team), flux: 1e9, tech: new Set(['armory', 'nanolab', 'siege', 'hold2', 'hold3']) });
  const near = [...m.map.wells].sort((u, v) => Math.hypot(u.x - b.x, u.z - b.z) - Math.hypot(v.x - b.x, v.z - b.z));
  if (type === 'extractor') for (const w of near) { const res = canPlace(ctx(), team, type, w.x, w.z, 0); if (res.ok) return res; }
  for (let r = 20; r < 70; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
    const res = canPlace(ctx(), team, type, b.x + Math.sin(a) * r, b.z + Math.cos(a) * r, 0);
    if (res.ok) return res;
  }
  throw new Error(`no spot for ${type}`);
}
const place = (m, type, team = 0, progress = 1) => { const at = spotFor(m, type, team); return m.addStructure(team, type, at.x, at.z, at.rot ?? 0, progress, at.well); };

test('no modules: every value is the data value', () => {
  for (const equip of [{}, { Cmd: [] }]) {
    const { m } = setup({ equip });
    for (const type of ['sentry', 'cannon', 'wall', 'beacon', 'extractor', 'armory']) {
      assert.equal(m.structureCost(0, type), STRUCTURES[type].cost);
      const s = place(m, type, 0, 0);
      assert.equal(s.maxHp, STRUCTURES[type].hp);
      assert.equal(s.buildTime, STRUCTURES[type].time);
      if (STRUCTURES[type].turret) assert.equal(m.turretRange(s), STRUCTURES[type].turret.range);
      assert.equal(m.reduce('teamIncome', 1.5, 0, s), 1.5);
    }
    assert.equal(m.powerCost(0, 'strike'), POWERS.strike.cost);
    assert.equal(m.teamModules(0).turretRange, 1);
    assert.equal(m.teamModules(0).strikeSplit, 0);
  }
});

test('Long Watch: turret range +20%, turret cost +15%', () => {
  const { m } = setup({ equip: { Cmd: [mod('longwatch')] } });
  const s = place(m, 'sentry');
  close(m.turretRange(s), 48);
  assert.equal(m.structureCost(0, 'sentry'), Math.round(90 * 1.15));
  assert.equal(m.structureCost(0, 'cannon'), Math.round(220 * 1.15));
  assert.equal(m.structureCost(0, 'armory'), 200);
  const enemy = place(m, 'sentry', 1);
  assert.equal(m.turretRange(enemy), 40, 'the other team is unaffected');
  assert.equal(m.structureCost(1, 'sentry'), 90);
  // Tier strength scales the upside, not the penalty.
  const t5 = setup({ equip: { Cmd: [mod('longwatch', 5)] } }).m;
  close(t5.turretRange(place(t5, 'sentry')), 40 * (1 + 0.2 * 1.48));
  assert.equal(t5.structureCost(0, 'sentry'), Math.round(90 * 1.15));
});

test('Long Watch: a turret engages at its longer range', () => {
  for (const [equip, expect] of [[[], false], [[mod('longwatch')], true]]) {
    const { m } = setup({ equip: { Cmd: equip } });
    const s = place(m, 'sentry');
    const foe = [...m.players.values()].find((p) => p.team === 1);
    m.spawn(foe);
    // 44 m away, on a line the turret can see: inside 48 m, outside 40 m.
    let found = false;
    for (let a = 0; a < 6.28 && !found; a += 0.2) {
      foe.pos.x = s.x + Math.sin(a) * 44; foe.pos.z = s.z + Math.cos(a) * 44;
      foe.pos.y = m.terrain.heightAt(foe.pos.x, foe.pos.z);
      if (!m.los([s.x, s.y + 3, s.z], [foe.pos.x, foe.pos.y + 1, foe.pos.z], s.id)) continue;
      found = true;
      s.think = 0;
      m.updateTurret(s, STRUCTURES.sentry.turret, 0.05);
      assert.equal(s.target === foe.id, expect);
    }
    assert.ok(found, 'found a spot in sight');
  }
});

test('Prefab Works: build time -30%, structure hp -10%', () => {
  const { m } = setup({ equip: { Cmd: [mod('prefab')] } });
  const s = place(m, 'armory', 0, 0);
  close(s.buildTime, 28 * 0.7);
  close(s.maxHp, 1800 * 0.9);
  m.completeStructure(s); // (the build rate itself is covered in construction.test.js: sites advance only with builders)
  assert.equal(s.progress, 1);
  assert.ok(s.hp >= 1800 * 0.9 * 0.999 && s.hp <= 1800 * 0.9 + 1e-6, 'completes at its own max hp');
});

test('Forward Doctrine: relays build 50% faster with half hp; other structures unchanged', () => {
  const { m } = setup({ equip: { Cmd: [mod('forward')] } });
  const r = place(m, 'beacon', 0, 0);
  close(r.buildTime, 10);
  close(r.maxHp, 400);
  const s = place(m, 'sentry', 0, 0);
  assert.equal(s.buildTime, 12);
  assert.equal(s.maxHp, 650);
});

test('Iron Curtain: walls cost 50% less and build 50% slower', () => {
  const { m } = setup({ equip: { Cmd: [mod('curtain')] } });
  assert.equal(m.structureCost(0, 'wall'), 15);
  const at = spotFor(m, 'wall');
  m.teams[0].flux = 20;
  const w = m.build(0, 'wall', at.x, at.z, 0);
  assert.equal(typeof w, 'object', 'affordable at the lower cost');
  assert.equal(m.teams[0].flux, 5);
  close(w.buildTime, 9);
});

test('Deep Bore: extractors earn 25% more and cost 40 more', () => {
  const { m } = setup({ equip: { Cmd: [mod('deepbore')] } });
  assert.equal(m.structureCost(0, 'extractor'), 160);
  const at = spotFor(m, 'extractor');
  m.teams[0].flux = 150;
  assert.equal(m.build(0, 'extractor', at.x, at.z, 0), 'Not enough flux');
  m.teams[0].flux = 160;
  const e = m.build(0, 'extractor', at.x, at.z, 0);
  assert.equal(typeof e, 'object');
  m.completeStructure(e);
  close(m.reduce('teamIncome', 2, 0, e), 2.5);
  assert.equal(m.reduce('teamIncome', 2, 0, m.teams[0].stronghold), 2, 'the stronghold is not an extractor');
  // Over a tick the team earns stronghold + 1.25 × extractor income.
  m.teams[0].flux = 0;
  m.tick(0.05);
  close(m.teams[0].flux, (STRUCTURES.stronghold.income + STRUCTURES.extractor.income * 1.25) * 0.05);
});

test('Salvage Protocol: demolishing refunds 75% instead of 50%, capped', () => {
  for (const [equip, share] of [[[], 0.5], [[mod('salvage')], 0.75]]) {
    const { m, people } = setup({ equip: { Cmd: equip } });
    const s = place(m, 'sentry');
    m.teams[0].flux = 0;
    m.message(people.Cmd.c, { t: 'demolish', id: s.id });
    close(m.teams[0].flux, 90 * share);
  }
  // An unfinished structure would refund 0.8 × 1.5 = 120%: capped below its cost.
  const { m, people } = setup({ equip: { Cmd: [mod('salvage')] } });
  const s = place(m, 'sentry');
  s.progress = 0.5;
  m.teams[0].flux = 0;
  m.message(people.Cmd.c, { t: 'demolish', id: s.id });
  close(m.teams[0].flux, 90 * MODULE_RULES.maxRefund);
});

test('Split Lance: the orbital strike becomes 3 smaller strikes', () => {
  const { m } = setup({ equip: { Cmd: [mod('splitlance')] } });
  const e = m.teams[1].stronghold;
  m.teams[0].flux = 1000;
  assert.equal(m.usePower(0, 'strike', e.x, e.z), true);
  assert.equal(m.strikes.length, 3);
  const sp = MODULE_RULES.split, def = POWERS.strike;
  m.strikes.forEach((k, i) => {
    close(Math.hypot(k.x - e.x, k.z - e.z), sp.ring);
    close(k.scale, sp.scale);
    close(k.radius, def.radius * sp.radius);
    close(k.at - m.time, def.delay + i * sp.stagger);
  });
  const before = e.hp;
  run(m, def.delay + 3 * sp.stagger + 0.1);
  assert.equal(m.strikes.length, 0);
  assert.ok(before - e.hp > 0 && before - e.hp < def.structDmg * 3 * sp.scale + 1, 'each hits for less');
});

test('Lingering Surge: heal wave heals 40% less but leaves a 10 s regeneration zone', () => {
  const { m, people } = setup({ equip: { Cmd: [mod('surge')], Sol: [] } });
  const me = people.Sol.p;
  m.spawn(me);
  me.hp = 1;
  m.teams[0].flux = 1000;
  assert.equal(m.usePower(0, 'surge', me.pos.x, me.pos.z), true);
  close(me.hp, 1 + POWERS.surge.heal * 0.6);
  const zone = people.Sol.got.find((g) => g.t === 'modules' && g.zone);
  assert.ok(zone && zone.zone.team === 0 && zone.zone.until > m.time, 'everyone is told about the zone');
  const hp0 = me.hp, pos = { ...me.pos };
  for (let i = 0; i < 20; i++) { me.pos.x = pos.x; me.pos.z = pos.z; m.tick(0.05); }
  assert.ok(me.hp - hp0 >= MODULE_RULES.healZone.regen * 0.99, 'regenerates inside the zone');
  // After the zone ends, nothing more (this race has no own regeneration while recently hurt).
  run(m, 10);
  me.pos.x = pos.x; me.pos.z = pos.z; me.hp = 5; me.lastHurt = m.time;
  m.tick(0.05);
  assert.equal(me.hp, 5, 'the zone has expired');
});

test('Without Lingering Surge the heal wave heals in full and leaves no zone', () => {
  const { m, people } = setup({ equip: { Cmd: [], Sol: [] } });
  const me = people.Sol.p;
  m.spawn(me);
  me.hp = 1;
  m.teams[0].flux = 1000;
  m.usePower(0, 'surge', me.pos.x, me.pos.z);
  assert.equal(me.hp, Math.min(me.maxHp, 1 + POWERS.surge.heal));
  assert.ok(!people.Sol.got.some((g) => g.t === 'modules' && g.zone));
});

test('seat rule: the modules of whoever holds the commander seat apply', () => {
  const { m, people } = setup({ equip: { Ann: [mod('longwatch')], Bo: [mod('prefab')] } });
  assert.equal(m.teams[0].commander, people.Ann.p.id);
  close(m.teamModules(0).turretRange, 1.2);
  // Ann leaves the chair: the AI commander has no modules.
  m.message(people.Ann.c, { t: 'role', role: 'soldier' });
  assert.equal(m.teamModules(0).turretRange, 1);
  // Bo takes it: Bo's modules apply.
  m.message(people.Bo.c, { t: 'role', role: 'commander' });
  assert.equal(m.teams[0].commander, people.Bo.p.id);
  assert.equal(m.teamModules(0).turretRange, 1);
  close(m.teamModules(0).buildTime, 0.7);
  close(place(m, 'armory', 0, 0).buildTime, 28 * 0.7);
});

test('the team is told when its module effects change; welcome carries them', () => {
  const { m, people } = setup({ equip: { Ann: [mod('curtain')], Bo: [] } });
  const welcome = people.Bo.got.find((g) => g.t === 'welcome');
  assert.deepEqual(welcome.sys.modules.costs, { wall: 15 });
  close(welcome.sys.modules.fx.wallCost, 0.5);
  run(m, 1.1);
  m.message(people.Ann.c, { t: 'role', role: 'soldier' });
  run(m, 1.1);
  const last = people.Bo.got.filter((g) => g.t === 'modules' && !g.zone).at(-1);
  assert.deepEqual(last, { t: 'modules', team: 0, fx: {}, costs: {} });
});

test('later-phase keys are exposed through match.teamModules', () => {
  const { m } = setup({ equip: { Cmd: [mod('freight'), mod('xenoscope'), mod('windowintel'), mod('deepscan')] } });
  const fx = m.teamModules(1 - 1);
  assert.equal(fx.vaultSlots, 2);
  assert.equal(fx.uplinkCost, 100);
  assert.equal(fx.extraPerkCard, 1);
  assert.equal(fx.fieldIntel, 30);
  assert.equal(fx.nestReveal, 1);
  assert.equal(m.teamModules(1).vaultSlots, 0);
});

test('module traits: turret damage and power cooldowns', () => {
  const item = { ...mod('longwatch'), traits: [{ id: 'cmd_turret_dmg', roll: 1 }, { id: 'cmd_power_cd', roll: 1 }] };
  const { m } = setup({ equip: { Cmd: [item] } });
  const fx = m.teamModules(0);
  assert.ok(fx.turretDmg > 1 && fx.powerCooldown < 1);
  const s = place(m, 'sentry');
  const foe = [...m.players.values()].find((p) => p.team === 1);
  m.spawn(foe);
  foe.spawnedAt = -10;
  const hp = foe.hp;
  m.damagePlayer(foe, 10, null, null, s);
  close(hp - foe.hp, 10 * fx.turretDmg * m.statsOf(foe).dmgTaken);
  m.teams[0].flux = 1000;
  m.usePower(0, 'surge', 0, 0);
  close(m.teams[0].cooldowns.surge - m.time, POWERS.surge.cooldown * fx.powerCooldown);
});

test('with all systems, an AI-only match still runs with the modules system', () => {
  const m = new Match({ seed: 11, soldiers: 2, systems: SYSTEMS });
  assert.equal(typeof m.teamModules, 'function');
  run(m, 60);
  assert.equal(m.teamModules(0).turretRange, 1, 'AI commanders have no modules yet');
});

test('the AI commander seat\'s generated modules apply to its team', () => {
  const m = new Match({ seed: 7, soldiers: 1, settings: { gearBudget: 24 } });
  for (let i = 0; i < 40; i++) m.tick(0.05);
  for (const t of [0, 1]) {
    const mods = m.teams[t].ai.modules();
    assert.ok(mods.length > 0, 'AI seat holds modules at budget 24');
    const fx = m.teamModules(t);
    assert.ok(Object.values(fx).some((v) => v !== 1 && v !== 0 && v !== false), 'some module effect is active');
  }
  const fresh = new Match({ seed: 7, soldiers: 1, settings: { gearBudget: 0 } });
  for (let i = 0; i < 40; i++) fresh.tick(0.05);
  assert.equal(fresh.teams[0].ai.modules().length, 0);
});
