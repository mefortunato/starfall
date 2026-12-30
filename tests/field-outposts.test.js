// Outposts on Control Field pads (P3.3, DESIGN §8.3): which structures a pad takes and who may build, the snap, the one-relay limit, the
// relay as a spawn point and redeploy target, the collapse when the field flips (with the capturers' credits), the Forward relay's build
// time, the placement rule shared with the commander's ghost, and the AI commander's use of the pads.
// (The file is `field-outposts.test.js`: `outposts.test.js` is the abandoned outposts, V.2d.)

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import fieldOutposts from '../shared/game/systems/field-outposts.js';
import { OUTPOSTS as O, FIELDS as F } from '../shared/game/fields-data.js';
import { canPlace } from '../shared/game/rules.js';
import { padRules } from '../shared/game/field-pads.js';
import { finishSites } from './helpers/sites.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

/** Both teams get a human commander (so no AI builds) and team 0 one soldier; plenty of flux; fields forced to 5 on seed 7. */
function setup({ seed = 7, count = 5 } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: { fields: count, opening: false } });
  const got = [];
  const cmds = [0, 1].map((team) => {
    const c = m.addClient((msg) => { if (team === 0) got.push(msg); });
    m.message(c, { t: 'join', name: `C${team}`, team, role: 'commander' });
    return c;
  });
  const sc = m.addClient((msg) => got.push(msg));
  m.message(sc, { t: 'join', deploy: true, name: 'S0', team: 0, role: 'soldier', loadout: { primary: 'pistol', mender: false, grenades: false } });
  const p = sc.player;
  run(m, MATCH.firstSpawnTime + 0.5);
  for (const t of m.teams) { t.flux = 5000; t.tech = new Set(['armory', 'nanolab', 'siege', 'hold2', 'hold3']); }
  return { m, got, p, cmds, f: (n) => m.fields.get(n) };
}
const padOf = (m, n, i = 0) => m.fields.get(n).pads[i];
const build = (m, team, type, n, i = 0) => { const pad = padOf(m, n, i); return m.build(team, type, pad.x, pad.z, 0); };
const flip = (m, n, team, by = []) => m.fields.capture(n, team, by);

test('the data: which structures a pad takes, one relay per field, the systems are registered', () => {
  assert.deepEqual([...O.types].sort(), ['beacon', 'cannon', 'pylon', 'sentry', 'vault', 'wall']);
  for (const t of O.types) assert.ok(STRUCTURES[t], t);
  assert.equal(O.maxPerField.beacon, 1);
  assert.equal(F.pads.count, 3);
  assert.ok(O.snap > F.pads.radius);
  assert.ok(SYSTEMS.includes(fieldOutposts));
});

test('padRules (pure): holder only, snap to the pad, taken pads, the relay limit, the zone refuses everything else', () => {
  const field = { n: 0, x: 100, z: 100, radius: 20, owner: 0, pads: [{ x: 110, z: 100, r: 3.6 }, { x: 100, z: 110, r: 3.6 }, { x: 90, z: 100, r: 3.6 }] };
  const built = [];
  const r = padRules({ fields: () => [field], structures: () => built });
  assert.equal(r.rule(0, 'sentry', 300, 300), null, 'away from every field: normal rules');
  assert.deepEqual(r.rule(0, 'sentry', 112, 101), { ok: true, x: 110, z: 100 }, 'snaps onto the pad');
  assert.match(r.rule(1, 'sentry', 110, 100).reason, /Hold this field/);
  field.owner = -1;
  assert.match(r.rule(0, 'sentry', 110, 100).reason, /Hold this field/, 'a neutral field takes nothing');
  field.owner = 0;
  assert.match(r.rule(0, 'extractor', 110, 100).reason, /turrets, walls/);
  assert.match(r.rule(0, 'armory', 110, 100).reason, /turrets, walls/);
  assert.match(r.rule(0, 'sentry', 100, 100).reason, /only the pads/i, 'the middle of the zone');
  assert.match(r.rule(0, 'sentry', 100, 124).reason, /only the pads/i, 'just outside the ring');
  assert.equal(r.rule(0, 'sentry', 100, 140), null, 'beyond the keep-out');
  built.push({ type: 'sentry', team: 0, x: 110, z: 100 });
  assert.match(r.rule(0, 'wall', 110, 100).reason, /taken/);
  assert.equal(r.on(built[0]).pad, field.pads[0]);
  assert.equal(r.on({ type: 'sentry', team: 0, x: 105, z: 100 }), null);
  built.push({ type: 'beacon', team: 0, x: 100, z: 110 });
  assert.match(r.rule(0, 'beacon', 90, 100).reason, /takes 1/, 'one relay per field');
  assert.ok(r.rule(0, 'cannon', 90, 100).ok);
});

test('canPlace: a pad needs no territory and no team limit; the rest of the zone and a foreign field refuse', () => {
  const { m } = setup();
  flip(m, 0, 0);
  const pad = padOf(m, 0);
  const ctx = { ...m.placementContext(0), flux: 1e9 };
  assert.ok(ctx.pads);
  const res = canPlace(ctx, 0, 'sentry', pad.x + 1.5, pad.z - 1, 0);
  assert.equal(res.ok, true);
  assert.equal(res.x, pad.x);
  assert.equal(res.z, pad.z);
  const f = m.fields.get(0);
  assert.match(canPlace(ctx, 0, 'sentry', f.x, f.z, 0).reason, /Only the pads/);
  assert.match(canPlace({ ...ctx }, 1, 'sentry', pad.x, pad.z, 0).reason, /Hold this field/);
  // The team limit on relays does not count the ones on pads, and a pad relay ignores it.
  const base = m.teams[0].stronghold;
  for (let k = 0; k < 3; k++) m.addStructure(0, 'beacon', base.x + 20 + k * 8, base.z + 20, 0, 1);
  assert.match(canPlace({ ...m.placementContext(0), flux: 1e9 }, 0, 'beacon', base.x + 20, base.z + 40, 0).reason, /Limit of 3/);
  assert.equal(canPlace({ ...m.placementContext(0), flux: 1e9 }, 0, 'beacon', pad.x, pad.z, 0).ok, true, 'a pad relay is beyond the team limit');
  m.addStructure(0, 'beacon', pad.x, pad.z, 0, 1);
  assert.match(canPlace({ ...m.placementContext(0), flux: 1e9 }, 0, 'beacon', base.x + 20, base.z + 40, 0).reason, /Limit of 3/, 'and does not count towards it');
});

test('the holder builds on its pads through match.build; flux is paid, the structure stands on the pad centre', () => {
  const { m, f } = setup();
  assert.match(build(m, 0, 'sentry', 0), /Hold this field/, 'neutral');
  flip(m, 0, 0);
  const flux = m.teams[0].flux;
  const s = build(m, 0, 'sentry', 0);
  assert.equal(typeof s, 'object');
  assert.equal(s.x, padOf(m, 0).x);
  assert.equal(s.z, padOf(m, 0).z);
  assert.equal(m.teams[0].flux, flux - STRUCTURES.sentry.cost);
  assert.match(build(m, 0, 'sentry', 0), /taken/);
  assert.equal(typeof build(m, 0, 'cannon', 0, 1), 'object');
  assert.equal(typeof build(m, 0, 'wall', 0, 2), 'object');
  assert.match(m.build(0, 'sentry', padOf(m, 0, 1).x, padOf(m, 0, 1).z, 0), /taken/);
  assert.match(build(m, 1, 'sentry', 1), /Hold this field/, 'the other team cannot build on a field it does not hold');
  assert.equal(m.fieldOutposts.free(0).length, 0);
  assert.equal(m.fieldOutposts.free(1).length, 3);
  assert.equal(f(0).pads.length, 3);
  run(m, 0.5);
  assert.deepEqual(m.fieldOutposts.stats.built, [3, 0]);
});

test('only one relay per field, a relay on a pad is a spawn point for its holder and a redeploy target', () => {
  const { m, p } = setup();
  flip(m, 0, 0);
  const relay = build(m, 0, 'beacon', 0, 0);
  assert.equal(typeof relay, 'object');
  assert.match(build(m, 0, 'beacon', 0, 1), /takes 1/);
  assert.ok(!m.spawnPoints(0).includes(relay), 'not yet complete');
  finishSites(m);
  run(m, 0.1);
  assert.ok(relay.progress >= 1);
  assert.ok(m.spawnPoints(0).includes(relay));
  assert.ok(!m.spawnPoints(1).includes(relay));
  // A person picks it as their spawn point.
  p.spawnAt = relay.id;
  p.alive = false; p.hp = 0; p.respawnAt = m.time;
  m.spawn(p);
  assert.ok(Math.hypot(p.pos.x - relay.x, p.pos.z - relay.z) < STRUCTURES.beacon.radius + 10, 'spawned at the relay');
  // Redeploy sees it as a target from the stronghold.
  const home = m.teams[0].stronghold;
  p.pos.x = home.x + STRUCTURES.stronghold.radius + 4; p.pos.z = home.z; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z);
  assert.ok(m.redeploy.options(p).includes(relay.id), 'redeploy lists the field relay');
  // The safety net: a relay on a field the team does not hold is no spawn point.
  const fo = m.systems.find((s) => s.id === 'fieldOutposts');
  assert.deepEqual(fo.spawnPoints([relay], 1), [], 'for the other team it is dropped');
  assert.deepEqual(fo.spawnPoints([relay], 0), [relay]);
});

test('a field that flips takes the old owner\'s outpost with it; the capturers collect the structure-kill credits', () => {
  const { m, got } = setup();
  flip(m, 0, 0);
  const s1 = build(m, 0, 'sentry', 0, 0), s2 = build(m, 0, 'cannon', 0, 1), s3 = build(m, 0, 'beacon', 0, 2);
  const other = build(m, 0, 'sentry', 0, 0);
  assert.equal(typeof other, 'string');
  finishSites(m);
  run(m, 1);
  assert.ok(s1.progress >= 1 && s2.progress >= 1);
  const home = m.teams[0].stronghold;
  const mine = m.addStructure(0, 'sentry', home.x + 30, home.z + 10, 0, 1);
  const capt = m.addClient(() => {});
  m.message(capt, { t: 'join', deploy: true, name: 'S1', team: 1, role: 'soldier', loadout: { primary: 'pistol', mender: false, grenades: false } });
  const q = capt.player;
  run(m, 10);
  const before = q.credits;
  got.length = 0;
  flip(m, 0, 1, [q]);
  assert.equal(m.fields.get(0).owner, 1);
  for (const s of [s1, s2, s3]) assert.ok(!m.structures.has(s.id), 'collapsed');
  assert.ok(m.structures.has(mine.id), 'the rest of the base stands');
  assert.equal(new Set(got.filter((g) => g.t === 'sdel').map((g) => g.id)).size, 3);
  assert.ok(q.credits >= before + MATCH.structureKillCredits * 2, 'credits for the finished structures');
  assert.deepEqual(m.fieldOutposts.stats.collapsed, [3, 0]);
  assert.ok(got.some((g) => g.t === 'note' && /collapsed/.test(g.m)));
  // The new holder can build there at once.
  assert.equal(typeof build(m, 1, 'sentry', 0, 0), 'object');
  assert.match(build(m, 0, 'sentry', 0, 1), /Hold this field/);
  // Neutral to owned collapses nothing.
  const n0 = m.fieldOutposts.stats.collapsed[0] + m.fieldOutposts.stats.collapsed[1];
  flip(m, 1, 0);
  assert.equal(m.fieldOutposts.stats.collapsed[0] + m.fieldOutposts.stats.collapsed[1], n0);
});

test('a relay on a Forward field builds in 5 seconds, elsewhere at its normal time', () => {
  const { m } = setup();
  const fwd = m.fields.list().find((f) => f.type === 'forward');
  const other = m.fields.list().find((f) => f.type !== 'forward');
  if (!fwd) return; // the seed has no Forward field
  flip(m, fwd.n, 0);
  const r1 = build(m, 0, 'beacon', fwd.n);
  run(m, 0.6);
  assert.equal(r1.buildTime, O.forwardRelaySeconds);
  finishSites(m);
  run(m, 0.1);
  assert.ok(r1.progress >= 1);
  flip(m, other.n, 0);
  const r2 = build(m, 0, 'beacon', other.n);
  run(m, 0.6);
  assert.equal(r2.buildTime, STRUCTURES.beacon.time);
});

test('fields off: no pads, normal placement rules', () => {
  const m = new Match({ seed: 7, soldiers: 0, settings: { fields: false } });
  assert.equal(m.fieldPads, null);
  assert.equal(m.placementContext(0).pads, null);
  assert.deepEqual(m.fieldOutposts.onPads(), []);
});

test('the AI commander builds on the pads of fields its team holds, in the order of the data, within its flux', () => {
  const m = new Match({ seed: 7, soldiers: 0, settings: { fields: 5 } });
  for (const t of m.teams) { t.flux = 4000; }
  run(m, 1);
  flip(m, 0, 0);
  flip(m, 1, 1);
  const ai = m.teams[0].ai;
  ai.step = O.ai.minStep;
  run(m, 60);
  const mineOn = m.fieldOutposts.onPads(0);
  assert.ok(mineOn.length >= 1, 'built something on its field');
  assert.ok(mineOn.every((o) => o.field.n === 0));
  assert.equal(mineOn[0].s.type, O.ai.order[0]);
  assert.ok(mineOn.length <= O.ai.perField);
  assert.ok(m.teams[0].ai.stats.outposts >= 1);
  // Before its opening is under way it keeps its flux for the base.
  const m2 = new Match({ seed: 7, soldiers: 0, settings: { fields: 5 } });
  m2.teams[0].flux = 4000;
  flip(m2, 0, 0);
  m2.teams[0].ai.step = 0;
  m2.teams[0].ai.outpostThink = 0;
  m2.teams[0].ai.buildOutpost();
  assert.equal(m2.fieldOutposts.onPads(0).length, 0);
});
