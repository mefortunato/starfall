// The Vey: alien entities, damage in and out, the brain, nests and the wire data.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import aliensSystem from '../shared/game/systems/aliens.js';
import { ALIENS, ALIEN_TYPES, ALIEN_TEAM, ALIEN_SYSTEM, NEST_REGROW } from '../shared/game/aliens-data.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

/** A match with only the aliens system, no soldiers, `nests` on the map, and one human per team in `teams`. */
function setup({ nests = [], teams = [0], threat } = {}) {
  const m = new Match({ seed: 9, soldiers: 0, settings: { lanes: false }, systems: [(mm) => { mm.map.nests = nests; return aliensSystem(mm); }] });
  if (threat !== undefined) m.threat = threat;
  const got = [];
  const players = teams.map((team) => {
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name: `T${team}`, race: 'terran', team, role: 'soldier' });
    return c.player;
  });
  run(m, MATCH.firstSpawnTime + 0.5);
  const [a, b] = m.map.bases;
  players.forEach((p, i) => { place(m, p, (a.x * 3 + b.x) / 4 + i * 300, (a.z * 3 + b.z) / 4); p.spawnedAt = -99; });
  got.length = 0;
  return { m, players, p: players[0], got, al: m.aliens, sys: m.systems[0] };
}
function place(m, q, x, z) { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z); }
const near = (p, dx, dz = 0) => [p.pos.x + dx, p.pos.z + dz];
const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const spy = (m) => { const kills = []; m.systems.push({ id: 'spy', onAlienKilled: (a, k, team) => kills.push({ a, k, team }) }); return kills; };

test('alien types: ids in wire order, stats exist for each', () => {
  assert.deepEqual(ALIEN_TYPES, ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant', 'warden', 'sporecap', 'gloomtoad', 'gravelmaw', 'hoarfur']);
  for (const t of ALIEN_TYPES) assert.ok(ALIENS[t].hp > 0 && ALIENS[t].radius > 0, t);
});

test('an alien is a match entity: spawn announces it, shots, splash and traces hit it', () => {
  const { m, p, al, got } = setup();
  const [x, z] = near(p, 30);
  const a = al.spawn('skitter', x, z);
  assert.equal(a.team, ALIEN_TEAM);
  assert.equal(a.kind, 'alien');
  assert.ok(m.entities.get(a.id) === a && a.targetable);
  assert.deepEqual(al.list(), [a]);
  assert.equal(al.byId(a.id), a);
  assert.ok(got.some((g) => g.t === 'alienadd' && g.id === a.id && g.type === 0));
  // A ray through its body hits it.
  const o = [x - 6, a.pos.y + 4, z], d = [6, -3.5, 0].map((v) => v / Math.hypot(6, 3.5));
  assert.equal(m.trace(o, d, 40, p.team, p.id).entity, a);
  // Splash hurts it.
  const hp = a.hp;
  m.blast([x + 1, a.pos.y + 0.5, z], { dmg: 20, splash: 4, structMul: 1 }, { team: 0, owner: p });
  assert.ok(a.hp < hp);
  // A direct damage call, like a shot, with the alienhit throttle.
  m.damageEntity(a, 5, p);
  assert.ok(got.some((g) => g.t === 'alienhit' && g.id === a.id));
});

test('killing an alien sends aliendel and onAlienKilled with the killer and their team; turrets give team null', () => {
  const { m, p, al, got } = setup({ teams: [1] });
  const kills = spy(m);
  const [x, z] = near(p, 40);
  const a = al.spawn('skitter', x, z), b = al.spawn('skitter', x + 3, z);
  m.damageEntity(a, 1e6, p);
  assert.ok(!a.alive && !m.entities.has(a.id) && !al.byId(a.id));
  assert.ok(got.some((g) => g.t === 'aliendel' && g.id === a.id && g.by === p.id));
  assert.equal(kills.length, 1);
  assert.equal(kills[0].a, a); assert.equal(kills[0].k, p); assert.equal(kills[0].team, 1);
  m.damageEntity(b, 1e6, null);
  assert.equal(kills[1].k, null); assert.equal(kills[1].team, null);
  assert.equal(al.list().length, 0);
});

test('carapace takes 60% less damage from the front only', () => {
  const { m, p, al } = setup();
  const [x, z] = near(p, 20);
  const a = al.spawn('carapace', x, z);
  a.yaw = Math.atan2(-(p.pos.x - x), -(p.pos.z - z)); // facing the soldier
  a.ai.thinkAt = 1e9;
  const hp = a.hp;
  m.damageEntity(a, 100, p);
  assert.ok(Math.abs(hp - a.hp - 100 * ALIENS.carapace.front) < 1e-6, 'front');
  a.yaw += Math.PI; // back to the soldier
  const hp2 = a.hp;
  m.damageEntity(a, 100, p);
  assert.ok(Math.abs(hp2 - a.hp - 100) < 1e-6, 'back');
  const s = al.spawn('skitter', x + 8, z);
  s.yaw = Math.atan2(-(p.pos.x - s.pos.x), -(p.pos.z - s.pos.z));
  m.damageEntity(s, 10, p);
  assert.ok(Math.abs(s.maxHp - s.hp - 10) < 1e-6, 'skitters have no armour');
});

test('a skitter chases a soldier and hits them', () => {
  const { m, p, al, got } = setup();
  const [x, z] = near(p, 18);
  const a = al.spawn('skitter', x, z);
  const d0 = dist(a, p);
  run(m, 1);
  assert.ok(dist(a, p) < d0 - 5, 'closing in');
  run(m, 4);
  assert.ok(p.hp < p.maxHp, 'soldier was hurt');
  assert.ok(got.some((g) => g.t === 'alienatk' && g.kind === 'melee' && g.id === a.id));
});

test('a spitter keeps its distance and spits arcs that hurt', () => {
  const { m, p, al, got } = setup();
  const [x, z] = near(p, 7);
  const a = al.spawn('spitter', x, z);
  run(m, 3);
  assert.ok(dist(a, p) > ALIENS.spitter.spit.keepMin * 0.7, `backed off (${dist(a, p).toFixed(1)} m)`);
  run(m, 10);
  const d = dist(a, p);
  assert.ok(d > ALIENS.spitter.spit.keepMin * 0.7 && d < ALIENS.spitter.spit.range + 5, `holds range (${d.toFixed(1)} m)`);
  assert.ok(got.some((g) => g.t === 'alienatk' && g.kind === 'spit'), 'spat');
  assert.ok(p.hp < p.maxHp || !p.alive, 'acid hurt');
});

test('aliens attack both teams (and structures)', () => {
  const { m, players, al } = setup({ teams: [0, 1] });
  const hits = [];
  const orig = m.damagePlayer.bind(m);
  m.damagePlayer = (v, dmg, att, w, s) => { if (w === 'alien') hits.push(v.team); return orig(v, dmg, att, w, s); };
  for (const q of players) { const [x, z] = near(q, 15); al.spawn('skitter', x, z); }
  run(m, 5);
  assert.ok(hits.includes(0) && hits.includes(1));
  // A structure is a target too.
  const s = m.teams[0].stronghold;
  const hp = s.hp;
  const a = al.spawn('skitter', s.x + 20, s.z);
  run(m, 6);
  assert.ok(s.hp < hp, `stronghold damaged (${a.hp})`);
});

test('a broodmother spawns skitters over time, up to its cap', () => {
  const { m, p, al } = setup();
  const [x, z] = near(p, 400);
  place(m, p, 0, 0); // far from the brood
  const b = al.spawn('broodmother', x, z);
  assert.equal(b.def.speed, 0);
  run(m, ALIENS.broodmother.brood.every + 2);
  const kids = al.list().filter((a) => a.type === 'skitter');
  assert.ok(kids.length >= 1, 'spawned a skitter');
  run(m, ALIENS.broodmother.brood.every * ALIENS.broodmother.brood.cap + 10);
  assert.ok(al.list().filter((a) => a.type === 'skitter').length <= ALIENS.broodmother.brood.cap);
});

test('in a nest the Broodmother stands tall in the mouth of the hive, a blade still reaches her from its foot, and a birth is announced', () => {
  const { m, p, got, al } = setup();
  const [x, z] = near(p, 0, 60), blade = 3;
  for (const kind of ['home', 'flank']) {
    m.map.nests = [{ id: `n-${kind}`, kind, x, z: z + (kind === 'flank' ? 80 : 0), radius: 20 }];
    m.tick(0.05);
    const b = al.list().find((a) => a.type === 'broodmother' && a.nest === `n-${kind}`);
    assert.equal(b.height, ALIENS.broodmother.perch[kind]);
    place(m, p, b.pos.x + b.radius + blade - 0.2, b.pos.z);
    p.pos.y = b.pos.y;
    assert.notEqual(m.combat.canAttack(p, b.id, blade), 'range', `${kind}: a blade reaches her`);
    place(m, p, b.pos.x + b.radius + blade + 0.5, b.pos.z);
    p.pos.y = b.pos.y;
    assert.equal(m.combat.canAttack(p, b.id, blade), 'range', `${kind}: but from no further than before`);
  }
  assert.equal(al.spawn('broodmother', 0, 0).height, ALIENS.broodmother.height, 'outside a nest: her own height');
  p.hp = 1e9;
  run(m, ALIENS.broodmother.brood.every + 2);
  assert.ok(got.some((g) => g.t === 'alienatk' && g.kind === 'brood'), 'the client hears of the birth');
});

test('threat scales hp and damage by ALIEN_SYSTEM.threatScale per step over 1', () => {
  const { m, p, al } = setup({ threat: 1 });
  const [x, z] = near(p, 20);
  const a = al.spawn('skitter', x, z, { threat: 6 });
  assert.ok(Math.abs(a.hp - ALIENS.skitter.hp * (1 + 5 * ALIEN_SYSTEM.threatScale)) < 1e-6);
  m.threat = 3;
  assert.ok(Math.abs(al.spawn('skitter', x, z + 5).hp - ALIENS.skitter.hp * (1 + 2 * ALIEN_SYSTEM.threatScale)) < 1e-6);
  assert.equal(al.spawn('skitter', x, z + 9, { threat: 1 }).hp, ALIENS.skitter.hp);
  const dmg = [];
  const orig = m.damagePlayer.bind(m);
  m.damagePlayer = (v, d, att, w, s) => { if (w === 'alien') dmg.push(d); return orig(v, d, att, w, s); };
  for (const q of al.list()) if (q !== a) al.despawn(q);
  place(m, p, a.pos.x + 1.2, a.pos.z);
  run(m, 3);
  assert.ok(dmg.length && Math.abs(dmg[0] - ALIENS.skitter.melee.dmg * (1 + 5 * ALIEN_SYSTEM.threatScale)) < 1e-6, `melee scaled (${dmg[0]})`);
});

test('nests spawn their pack at start and regrow 180 s after the broodmother dies', () => {
  const { m, al, p } = setup({ nests: [] });
  place(m, p, 0, 0);
  const b = m.map.bases[1];
  const nx = b.x * 0.2, nz = b.z * 0.2 + 250;
  m.map.nests = [{ id: 'tn0', x: nx, z: nz, kind: 'flank', side: null, radius: 13 }];
  run(m, 0.2);
  const mine = () => al.list().filter((a) => a.nest === 'tn0');
  assert.ok(mine().length >= 5 && mine().some((a) => a.type === 'broodmother'));
  assert.deepEqual(al.nests().map((n) => [n.id, n.alive]), [['tn0', true]]);
  const brood = mine().find((a) => a.type === 'broodmother');
  const killedAt = m.time;
  m.damageEntity(brood, 1e9, p);
  const n = al.nests()[0];
  assert.equal(n.alive, false);
  assert.ok(Math.abs(n.regrowAt - (killedAt + NEST_REGROW)) < 0.1);
  assert.equal(NEST_REGROW, 180);
  // The rest of the pack is cleared so regrowth is visible.
  for (const a of mine()) al.despawn(a);
  run(m, NEST_REGROW - 5);
  assert.equal(al.nests()[0].alive, false);
  assert.equal(mine().length, 0);
  run(m, 6);
  assert.equal(al.nests()[0].alive, true);
  assert.ok(mine().some((a) => a.type === 'broodmother'));
});

test('an alien dragged beyond its leash walks back home', () => {
  const { m, p, al } = setup();
  place(m, p, 0, 0);
  const [x, z] = near({ pos: { x: -200, z: 200 } }, 0);
  const a = al.spawn('skitter', x, z);
  a.pos.x += ALIENS.skitter.leash + 40; a.pos.y = m.terrain.heightAt(a.pos.x, a.pos.z);
  const d0 = dist(a, { pos: { x, z } });
  run(m, 5);
  assert.ok(dist(a, { pos: { x, z } }) < d0 - 20, 'heading home');
});

test('snapshots only include aliens near the soldier; commanders and spectators get all', () => {
  const { m, p, al, sys } = setup();
  const [x1, z1] = near(p, 100), [x2, z2] = near(p, 400);
  const a1 = al.spawn('skitter', x1, z1), a2 = al.spawn('skitter', x2, z2);
  for (const a of [a1, a2]) a.ai.thinkAt = 1e9;
  let snap = sys.snapshot(p);
  assert.deepEqual(snap.a.map((r) => r[0]), [a1.num]);
  assert.equal(snap.a[0].length, 6);
  p.role = 'commander';
  assert.equal(sys.snapshot(p).a.length, 2);
  p.role = 'soldier';
  assert.equal(sys.snapshot({ id: -1, team: 0 }).a.length, 2);
  const w = sys.welcome(p);
  assert.deepEqual(w.types, ALIEN_TYPES);
  assert.equal(w.aliens.length, 2);
  assert.ok(ALIEN_SYSTEM.snapshotRange >= 200);
});

test('no nests and no aliens: no entities, no wire data, no work', () => {
  const { m, p, al, sys } = setup();
  run(m, 5);
  assert.equal(al.list().length, 0);
  assert.equal(m.entities.size, 0);
  assert.equal(sys.snapshot(p), undefined);
  assert.equal(sys.welcome(p), undefined);
  assert.deepEqual(al.nests(), []);
});

test('the registered system builds aliens from the generated map nests', () => {
  const m = new Match({ settings: { lanes: false }, seed: 7, soldiers: 1 });
  assert.ok(m.aliens, 'match.aliens exists');
  if (m.map.nests?.length) {
    assert.equal(m.aliens.nests().length, m.map.nests.length);
    assert.ok(m.aliens.list().length > 0);
  }
});

test('a turret kill credits the turret\'s team in onAlienKilled', async () => {
  const { Match } = await import('../shared/game/match.js');
  const m = new Match({ settings: { lanes: false }, seed: 7, soldiers: 0 });
  const seen = [];
  m.systems.push({ id: 'probe', onAlienKilled: (a, k, team) => { if (a === target) seen.push(team); } });
  const base = m.teams[0].stronghold;
  const s = m.addStructure(0, 'sentry', base.x + 30, base.z, 0, 1);
  const target = m.aliens.spawn('spitter', s.x + 15, s.z);
  const hold = { ...target.pos };
  for (let i = 0; i < 1200 && target.alive; i++) {
    target.pos.x = hold.x; target.pos.z = hold.z; target.vel.x = target.vel.z = 0; // keep it in the turret's sights
    m.tick(0.05);
  }
  assert.equal(target.alive, false);
  assert.deepEqual(seen, [0]);
});

test('a turret shell\'s blast credits the turret\'s team in onAlienKilled', async () => {
  const { Match } = await import('../shared/game/match.js');
  const m = new Match({ settings: { lanes: false }, seed: 7, soldiers: 0 });
  const seen = [];
  m.systems.push({ id: 'probe', onAlienKilled: (a, k, team) => { if (a === target) seen.push(team); } });
  const base = m.teams[1].stronghold;
  const target = m.aliens.spawn('skitter', base.x + 60, base.z);
  const at = [target.pos.x, target.pos.y, target.pos.z];
  for (let i = 0; i < 20 && target.alive; i++) m.blast(at, { dmg: 200, splash: 5, structMul: 1 }, { team: 1, source: base });
  assert.equal(target.alive, false);
  assert.deepEqual(seen, [1]);
});

test('a decoy passes for a soldier: aliens go for it over a farther soldier and bite it until it breaks', () => {
  const { m, p, al } = setup();
  const [x, z] = near(p, 14);
  let e;
  e = m.addEntity({ id: 'h1', team: 0, kind: 'decoy', targetable: true, pos: { x: x + 4, y: m.terrain.heightAt(x + 4, z), z }, vel: { x: 0, y: 0, z: 0 },
    radius: 0.55, height: 1.8, hp: 6, damage(d) { e.hp -= d; if (e.hp <= 0) m.removeEntity(e); } });
  const a = al.spawn('skitter', x, z), hp = p.hp;
  run(m, 1);
  assert.equal(a.ai.te, e);
  assert.equal(p.hp, hp);
  run(m, 5);
  assert.ok(!e.alive, 'bitten to pieces');
  assert.ok(al.deployedStats.decoy > 0);
  run(m, 2);
  assert.equal(a.ai.te, null);
  assert.equal(a.ai.tp, p, 'then the soldier');
});

/** A Bastion Wall as the abilities system builds one, 3 m from p towards +x, facing it. */
function wallNear(m, p, x, { hp = 300, half = 2 } = {}) {
  const z = p.pos.z, y = m.terrain.heightAt(x, z);
  let e;
  e = m.addEntity({ id: 'w1', team: p.team, kind: 'wall', structure: true, pos: { x, y: y + 1.3, z }, vel: { x: 0, y: 0, z: 0 }, radius: half, hp,
    span: { half, thick: 0.6, x: 0, z: 1 }, damage(d) { e.hp -= d; if (e.hp <= 0) { m.colliders.remove(col); m.removeEntity(e); } } });
  const col = m.colliders.add({ kind: 'box', x, z, yaw: 0, hx: 0.3, hz: half, y0: y - 0.6, top: y + 2.6, owner: 'w1' });
  return e;
}

test('a wall in the way is bitten through, at its face, for structure damage', () => {
  const { m, p, al } = setup();
  const w = wallNear(m, p, p.pos.x + 3);
  const a = al.spawn('carapace', p.pos.x + 12, p.pos.z);
  let gap = null;
  const hp = w.hp;
  for (let i = 0; i < 200 && w.hp === hp; i++) m.tick(0.05);
  gap = a.pos.x - a.radius - (w.pos.x + 0.3);
  assert.ok(w.hp < hp, 'it strikes the wall');
  assert.ok(gap <= ALIENS.carapace.melee.range + 1, `up against it, not ${gap} m away`);
  assert.ok(hp - w.hp >= ALIENS.carapace.melee.dmg * ALIENS.carapace.melee.structMul, 'structMul applies');
  run(m, 20);
  assert.ok(!w.alive);
});

test('a spitter\'s acid hurts walls, and a lone wall is a target', () => {
  const { m, p, al } = setup();
  const w = wallNear(m, p, p.pos.x + 3);
  p.alive = false;
  al.spawn('spitter', p.pos.x + 23, p.pos.z);
  run(m, 8);
  assert.ok(w.hp < 300);
  assert.ok(al.deployedStats.wall > 0);
});
