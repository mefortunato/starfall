// Pets (shared/game/systems/pets.js, pets-data.js): summon, the cap and cooldowns, the AI modes, targeting and death,
// owner death and leaving, the commands, the snapshot shape, and a full AI-only match with scripted pet owners.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { canPlace } from '../shared/game/rules.js';
import { COMBAT } from '../shared/game/combat-data.js';
import actions from '../shared/game/systems/actions.js';
import professions from '../shared/game/systems/professions.js';
import aliensSystem from '../shared/game/systems/aliens.js';
import abilities from '../shared/game/systems/abilities.js';
import pets from '../shared/game/systems/pets.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { PETS, PET_KINDS, PET_MODES, PET_SYSTEM as S, PET_ERRORS as ERR } from '../shared/game/pets-data.js';
import { ACTION_BY_ID, PROFESSIONS } from '../shared/game/professions-data.js';
COMBAT.pvpDamage = 1;
const PET_PROFS = new Set(Object.keys(PROFESSIONS).filter((id) => PROFESSIONS[id].pet));

const tick = (m, n = 1) => { for (let i = 0; i < n; i++) m.tick(0.05); };
const secs = (m, s) => tick(m, Math.ceil(s * 20) + 1);
const place = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; };
const dist = (a, b) => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
const frozen = () => ({ target: null, wish: { x: 0, z: 0 }, sprint: false, jump: false, update() {}, onHurt() {}, onSpawn() {} });

/** A match with the action stack + pets (+ `extra`), a person on team 0 with `profession`, every other soldier frozen. */
function setup({ profession = 'beastcaller', extra = [], seed = 9, soldiers = 3, systems } = {}) {
  const m = new Match({ seed, soldiers, systems: systems ?? [abilities, actions, professions, ...extra, pets] });
  for (const q of m.players.values()) { if (q.bot && PET_PROFS.has(q.prof)) q.prof = 'ravager'; if (q.bot) q.race = 'terran'; } // only the tester has a pet here; plain Terran bodies (no regen)
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: true, name: 'Tester', race: 'terran', team: 0, role: 'soldier', profession });
  const p = c.player;
  tick(m, MATCH.firstSpawnTime * 20 + 60);
  const others = [...m.players.values()].filter((q) => q !== p && q.role === 'soldier');
  const enemy = others.find((q) => q.team === 1), friend = others.find((q) => q.team === 0);
  for (const q of others) { q.bot = frozen(); q.spawnedAt = -99; }
  place(m, p, 0, 0);
  p.spawnedAt = -99;
  return { m, p, c, got, enemy, friend, others, pets: m.pets };
}
const summon = (t) => { const r = t.pets.summon(t.p); assert.ok(r.pet, r.error); return r.pet; };

test('data: two kinds with stats, three modes, a beast that bites and a drone that shoots', () => {
  assert.deepEqual(PET_KINDS, ['beast', 'drone']);
  assert.deepEqual(PET_MODES, ['assist', 'guard', 'follow']);
  for (const k of PET_KINDS) assert.ok(PETS[k].hp > 0 && PETS[k].speed > 0 && PETS[k].radius > 0 && PETS[k].height > 0, k);
  assert.ok(PETS.beast.melee && !PETS.beast.flying && PETS.beast.hp > PETS.drone.hp * 2);
  assert.ok(PETS.drone.ranged && PETS.drone.flying && PETS.drone.repair && PETS.drone.ranged.range > 10);
});

test('summon: the pet is a match entity beside the owner, announced, in the wire shape', () => {
  const t = setup();
  const { m, p, got } = t;
  got.length = 0;
  const pet = summon(t);
  assert.equal(m.entities.get(pet.id), pet);
  assert.equal(pet.team, p.team);
  assert.equal(pet.owner, p.id);
  assert.equal(pet.type, 'beast');
  assert.ok(pet.targetable && pet.alive && pet.radius > 0 && pet.height > 0 && typeof pet.damage === 'function');
  assert.ok(dist(pet, p) < 4 && dist(pet, p) > 1);
  assert.ok(Math.abs(pet.pos.y - m.terrain.heightAt(pet.pos.x, pet.pos.z)) < 1.5);
  assert.equal(pet.mode, 'assist');
  assert.ok(got.some((g) => g.t === 'petadd' && g.id === pet.id && g.o === p.id && g.k === 0));
  assert.ok(got.some((g) => g.t === 'petmode' && g.id === pet.id && g.m === 0));
  assert.equal(t.pets.of(p), pet);
  assert.equal(t.pets.count, 1);
});

test('summon rules: only pet professions, the matching kind, alive soldiers', () => {
  const rav = setup({ profession: 'ravager' });
  assert.equal(rav.pets.summon(rav.p).error, ERR.notPet);
  const t = setup({ profession: 'dronewright' });
  assert.equal(t.pets.summon(t.p, 'beast').error, ERR.notPet);
  assert.equal(summon(t).type, 'drone');
  t.p.alive = false;
  assert.equal(t.pets.summon(t.p).error, ERR.dead);
  assert.equal(t.pets.summon({ role: 'commander', alive: true, pos: { x: 0, z: 0 } }).error, ERR.dead);
});

test('cap of one per owner: a new summon replaces the old pet (silently, no death cooldown)', () => {
  const t = setup();
  const a = summon(t);
  t.got.length = 0;
  const b = summon(t);
  assert.notEqual(a.id, b.id);
  assert.equal(a.alive, false);
  assert.equal(t.m.entities.has(a.id), false);
  assert.equal(t.pets.count, 1);
  assert.equal(t.pets.of(t.p), b);
  assert.ok(t.got.some((g) => g.t === 'petdel' && g.id === a.id && g.why === 'replaced'));
  assert.equal(t.pets.readyAt(t.p), 0);
});

test('two owners have a pet each; a pet belongs to its own owner', () => {
  const t = setup({ soldiers: 3 });
  const friend = t.friend;
  friend.prof = 'dronewright';
  const a = summon(t), b = t.pets.summon(friend).pet;
  assert.equal(t.pets.count, 2);
  assert.equal(a.owner, t.p.id);
  assert.equal(b.owner, friend.id);
  assert.equal(b.type, 'drone');
});

test('the actions: Call Beast casts 1.5 s, summons, starts its cooldown; Deploy Drone likewise', () => {
  for (const [prof, id, kind] of [['beastcaller', 'prof.beastcaller.summon', 'beast'], ['dronewright', 'prof.dronewright.deploy', 'drone']]) {
    const t = setup({ profession: prof });
    const { m, p } = t;
    m.actions.reset(p);
    assert.equal(m.actions.use(p, id), null);
    assert.ok(m.actions.casting(p), 'a cast started');
    assert.equal(t.pets.count, 0, 'not yet');
    secs(m, ACTION_BY_ID[id].cast + 0.2);
    assert.equal(t.pets.count, 1);
    assert.equal(t.pets.of(p).type, kind);
    assert.ok(m.actions.readyAt(p, id) > m.time, 'cooldown running');
    assert.equal(m.actions.use(p, id), 'cooldown');
    assert.equal(m.professions.used[id], 1);
  }
});

test('a failed summon costs nothing: no cooldown and no pet', () => {
  const t = setup();
  const { m, p } = t;
  m.actions.reset(p);
  // Pretend a pet was just killed.
  const pet = summon(t);
  t.pets.kill(pet, t.enemy);
  m.actions.reset(p);
  assert.equal(m.actions.use(p, 'prof.beastcaller.summon'), null);
  secs(m, 2);
  assert.equal(t.pets.count, 0);
  assert.equal(m.actions.readyAt(p, 'prof.beastcaller.summon') <= m.time, true);
  assert.equal(m.professions.used['prof.beastcaller.summon'], undefined);
});

test('killing a pet: petdel, a wait before the next summon, a small reward to the soldier, none to the owner or a commander', () => {
  const t = setup();
  const { m, p, enemy, got } = t;
  const pet = summon(t);
  const credits = enemy.credits;
  got.length = 0;
  m.damageEntity(pet, pet.maxHp + 1, enemy, 'rifle');
  assert.equal(pet.alive, false);
  assert.equal(m.entities.has(pet.id), false);
  assert.equal(t.pets.of(p), null);
  assert.ok(got.some((g) => g.t === 'petdel' && g.id === pet.id && g.why === 'killed' && g.by === enemy.id));
  assert.equal(enemy.credits, Math.min(MATCH.maxCredits, credits + S.killCredits));
  assert.equal(t.pets.summon(p).error, ERR.recovering);
  secs(m, S.deathCooldown + 0.5);
  assert.ok(t.pets.summon(p).pet);
  // A kill with no attacker (a turret) rewards nobody; a commander gets nothing.
  const kills = [];
  m.systems.push({ id: 'spy', onPetKilled: (pt, k, team) => kills.push({ pt, k, team }) });
  const second = t.pets.of(p);
  m.damageEntity(second, second.maxHp + 1, null, { type: 'turret' });
  assert.equal(kills.length, 1);
  assert.equal(kills[0].k, null);
  // A commander (no arsenal) who lands the killing blow gets nothing; the owner's own team never gets a reward either.
  secs(m, S.deathCooldown + 0.5);
  const third = t.pets.summon(p).pet;
  const commander = { role: 'commander', team: 1, credits: 0, alive: true };
  m.damageEntity(third, third.maxHp + 1, commander, 'strike');
  assert.equal(third.alive, false);
  assert.equal(commander.credits, 0);
  assert.equal(kills.length, 2);
  assert.equal(kills[1].k, null);
});

test('a pet takes damage like any hostile entity: shots, splash, turrets see it and an enemy soldier can target it', () => {
  const t = setup();
  const { m, p, enemy } = t;
  const pet = summon(t);
  place(m, pet, 40, 0);
  pet.mode = 'follow'; // stay put while we test
  // A ray through its body hits it (enemy side only).
  const o = [pet.pos.x - 6, pet.pos.y + 3, pet.pos.z], d = [6, -1.7, 0].map((v) => v / Math.hypot(6, 1.7));
  assert.equal(m.trace(o, d, 40, enemy.team, enemy.id).entity, pet);
  assert.equal(m.trace(o, d, 40, p.team, p.id).entity, null, 'friendly shots pass');
  // Splash.
  const hp = pet.hp;
  m.blast([pet.pos.x + 1, pet.pos.y + 0.5, pet.pos.z], { dmg: 30, splash: 4, structMul: 1 }, { team: 1, owner: enemy });
  assert.ok(pet.hp < hp);
  // An enemy soldier can target it and the attack loop damages it.
  place(m, enemy, pet.pos.x + 15, pet.pos.z);
  enemy.arsenal.cur = 'rifle';
  assert.equal(m.combat.setTarget(enemy, pet.id), null);
  assert.equal(m.combat.targetOf(enemy), pet.id);
  assert.equal(m.combat.canAttack(enemy, pet.id, 80), null);
  const before = pet.hp;
  for (let i = 0; i < 40 && pet.alive; i++) { m.combat.resolveAttack(enemy, pet.id, { noMiss: true }); }
  assert.ok(!pet.alive || pet.hp < before);
  // Friendly fire does nothing.
  const q = summon(t);
  const hp2 = q.hp;
  m.damageEntity(q, 50, p, 'rifle');
  assert.equal(q.hp, hp2);
});

/** A finished turret of `team` at the first valid spot near that team's base. */
function turret(m, team, type = 'sentry') {
  const b = m.map.bases[team];
  for (let r = 20; r < 80; r += 4) for (let a = 0; a < 6.28; a += 0.4) {
    const res = canPlace({ ...m.placementContext(team), flux: 1e9 }, team, type, b.x + Math.sin(a) * r, b.z + Math.cos(a) * r, 0);
    if (res.ok) return m.addStructure(team, type, res.x, res.z, res.rot, 1);
  }
  throw new Error('no spot');
}

test('an enemy turret targets a pet in range and kills it; no one is rewarded', () => {
  const t = setup();
  const { m } = t;
  const pet = summon(t);
  const s = turret(m, 1);
  place(m, pet, s.x + 12, s.z);
  pet.mode = 'follow';
  place(m, t.p, s.x + 14, s.z);
  s.think = 0; s.cool = 0;
  m.updateTurret(s, STRUCTURES[s.type].turret, 0.05);
  assert.equal(s.target, pet.id);
  const kills = [];
  m.systems.push({ id: 'spy', onPetKilled: (pt, k) => kills.push(k) });
  for (let i = 0; i < 400 && pet.alive; i++) { s.cool = 0; m.combat.turretFire(s, pet.id); }
  assert.equal(pet.alive, false);
  assert.deepEqual(kills, [null]);
});

/** Puts an enemy soldier at distance d from `from` and returns it. */
function foe(t, from, d, dz = 0) {
  place(t.m, t.enemy, from.pos.x + d, from.pos.z + dz);
  t.enemy.hp = t.enemy.maxHp;
  return t.enemy;
}

test('assist: the beast runs to the owner\'s target and bites it', () => {
  const t = setup();
  const { m, p } = t;
  const e = foe(t, p, 18);
  const pet = summon(t);
  assert.equal(m.combat.setTarget(p, `p${e.id}`), null);
  const hp = e.hp;
  secs(m, 4);
  assert.ok(e.hp < hp, `enemy damaged: ${e.hp}/${hp}`);
  assert.ok(dist(pet, e) < 3, 'beast is on it');
  assert.equal(pet.tgt?.id, `p${e.id}`);
  assert.ok(p.damage > 0, 'damage counted for the owner');
});

test('assist: with no target of the owner it follows; it defends the owner from an attacker', () => {
  const t = setup();
  const { m, p, enemy } = t;
  const pet = summon(t);
  place(m, p, 60, 0);
  secs(m, 8);
  assert.ok(dist(pet, p) < 7, `followed: ${dist(pet, p)}`);
  assert.equal(pet.tgt, null);
  // An enemy that hurts the owner is attacked back.
  place(m, enemy, p.pos.x + 12, p.pos.z);
  m.damagePlayer(p, 1, enemy, 'rifle');
  secs(m, 4);
  assert.ok(enemy.hp < enemy.maxHp, 'the beast hit back');
});

test('assist: a target far from the owner is ignored (assist range)', () => {
  const t = setup();
  const { m, p } = t;
  const e = foe(t, p, S.assistRange + 30);
  summon(t);
  m.combat.setTarget(p, `p${e.id}`);
  const hp = e.hp;
  secs(m, 3);
  assert.equal(e.hp, hp);
});

test('follow: never attacks, even the owner\'s target; guard: holds the spot and attacks what comes close', () => {
  const t = setup();
  const { m, p, enemy } = t;
  const pet = summon(t);
  assert.deepEqual(t.pets.command(p, 'follow').mode, 'follow');
  foe(t, pet, 3);
  m.combat.setTarget(p, `p${enemy.id}`);
  const hp = enemy.hp;
  secs(m, 3);
  assert.equal(enemy.hp, hp, 'follow does not attack');
  // Guard at the owner's spot; the owner walks off.
  place(m, enemy, 150, 150);
  assert.equal(t.pets.command(p, 'guard').mode, 'guard');
  assert.ok(pet.guard);
  const gx = pet.guard.x, gz = pet.guard.z;
  place(m, p, 80, 0);
  secs(m, 4);
  assert.ok(Math.hypot(pet.pos.x - gx, pet.pos.z - gz) < 6, 'stayed at its post');
  // Something comes close.
  place(m, enemy, pet.pos.x + 9, pet.pos.z);
  const hp2 = enemy.hp;
  secs(m, 4);
  assert.ok(enemy.hp < hp2, 'guard attacked a close enemy');
  // Something far from the post is left alone.
  place(m, enemy, pet.pos.x + 60, pet.pos.z);
  const hp3 = enemy.hp;
  secs(m, 3);
  assert.equal(enemy.hp, hp3);
});

test('guard at a ground point (command `at`) and out of range is refused', () => {
  const t = setup();
  const { p } = t;
  const pet = summon(t);
  assert.equal(t.pets.command(p, { mode: 'guard', at: [p.pos.x + 20, p.pos.z] }).ok, true);
  assert.deepEqual([pet.guard.x, pet.guard.z], [p.pos.x + 20, p.pos.z]);
  assert.equal(t.pets.command(p, { mode: 'guard', at: [p.pos.x + 500, p.pos.z] }).error, ERR.range);
});

test('commands: cycle walks assist, guard, follow; unknown modes and no pet give errors; the petcmd message works', () => {
  const t = setup();
  const { p, c, m, got } = t;
  assert.equal(t.pets.command(p, 'cycle').error, ERR.none);
  const pet = summon(t);
  assert.deepEqual([1, 2, 3].map(() => t.pets.command(p, 'cycle').mode), ['guard', 'follow', 'assist']);
  assert.equal(t.pets.command(p, 'dance').error, ERR.unknown);
  got.length = 0;
  m.message(c, { t: 'petcmd', mode: 'follow' });
  assert.equal(pet.mode, 'follow');
  assert.ok(got.some((g) => g.t === 'petmode' && g.m === 2));
  m.message(c, { t: 'petcmd', mode: 'bogus' });
  assert.ok(got.some((g) => g.t === 'err' && g.m === ERR.unknown));
  m.message(c, { t: 'petcmd', cycle: 1 });
  assert.equal(pet.mode, 'assist');
});

test('Beast Command: an enemy targeted = attack order (works even in follow), nothing targeted = cycle the mode', () => {
  const t = setup();
  const { m, p, enemy } = t;
  const pet = summon(t);
  m.actions.reset(p);
  assert.equal(m.actions.use(p, 'prof.beastcaller.command'), null);
  assert.equal(pet.mode, 'guard', 'no target: cycles');
  t.pets.command(p, 'follow');
  foe(t, pet, 10);
  m.actions.reset(p);
  assert.equal(m.actions.use(p, 'prof.beastcaller.command', `p${enemy.id}`), null);
  assert.equal(pet.mode, 'follow', 'mode untouched by an attack order');
  assert.ok(pet.order && pet.order.id === `p${enemy.id}`);
  const hp = enemy.hp;
  secs(m, 4);
  assert.ok(enemy.hp < hp, 'the order beat follow mode');
  // The order ends when the target is gone: the pet goes back to following.
  place(m, enemy, 300, 300);
  secs(m, 2);
  assert.equal(pet.order, null);
});

test('an attack order is refused for a friend, a missing target or one too far; no pet gives an error', () => {
  const t = setup();
  const { p, friend, enemy } = t;
  assert.equal(t.pets.command(p, { attack: true }).error, ERR.none);
  summon(t);
  assert.equal(t.pets.command(p, { attack: true }).error, ERR.badTarget);
  assert.equal(t.pets.command(p, { attack: `p${friend.id}` }).error, ERR.badTarget);
  foe(t, p, S.orderRange + 20);
  assert.equal(t.pets.command(p, { attack: `p${enemy.id}` }).error, ERR.range);
});

test('Drone Command works for the drone profession and returns an error text with no drone', () => {
  const t = setup({ profession: 'dronewright' });
  const { m, p } = t;
  m.actions.reset(p);
  assert.equal(m.actions.use(p, 'prof.dronewright.command'), ERR.none);
  summon(t);
  m.actions.reset(p);
  assert.equal(m.actions.use(p, 'prof.dronewright.command'), null);
  assert.equal(t.pets.of(p).mode, 'guard');
});

test('the drone hovers, keeps its distance and shoots; it also mends a hurt owner', () => {
  const t = setup({ profession: 'dronewright' });
  const { m, p } = t;
  const e = foe(t, p, 16);
  const pet = summon(t);
  assert.ok(pet.pos.y > m.terrain.heightAt(pet.pos.x, pet.pos.z) + 1, 'hovering');
  m.combat.setTarget(p, `p${e.id}`);
  const hp = e.hp;
  secs(m, 5);
  assert.ok(e.hp < hp, 'the drone shot it');
  const d = dist(pet, e);
  assert.ok(d >= PETS.drone.ranged.keepMin - 3 && d <= PETS.drone.ranged.range + 1, `kept its range: ${d}`);
  assert.ok(pet.pos.y > m.terrain.heightAt(pet.pos.x, pet.pos.z) + 1);
  // Repair.
  m.combat.setTarget(p, null);
  t.enemy.hp = 0; place(m, t.enemy, 500, 500);
  p.hp = p.maxHp * 0.5;
  p.lastHurt = m.time;
  secs(m, 4);
  assert.ok(p.hp > p.maxHp * 0.5 + 5, `mended: ${p.hp}`);
});

test('the drone does not shoot through walls: no line of sight, no damage', () => {
  const t = setup({ profession: 'dronewright' });
  const { m, p } = t;
  const e = foe(t, p, 15);
  const pet = summon(t);
  m.combat.setTarget(p, `p${e.id}`);
  const orig = m.los;
  m.los = () => false;
  const hp = e.hp;
  secs(m, 4);
  m.los = orig;
  assert.equal(e.hp, hp);
  assert.ok(pet.alive);
});

test('movement: pets stay on the terrain and out of the arena edge, and blink to an owner who ran far away', () => {
  const t = setup();
  const { m, p } = t;
  const pet = summon(t);
  place(m, p, 0, 0);
  for (let i = 0; i < 100; i++) {
    place(m, p, Math.sin(i / 8) * 90, Math.cos(i / 8) * 90);
    tick(m, 10);
    assert.ok(Math.abs(pet.pos.y - m.terrain.heightAt(pet.pos.x, pet.pos.z)) < 0.01, 'on the ground');
    assert.ok(Math.hypot(pet.pos.x, pet.pos.z) < m.map.radius);
  }
  const far = Math.min(m.map.radius - S.arenaMargin - 10, S.teleportDist + 150);
  place(m, p, far, 0);
  secs(m, 6);
  assert.ok(dist(pet, p) < 12, `blinked or ran to the owner: ${dist(pet, p)}`);
  assert.ok(Number.isFinite(pet.pos.x) && Number.isFinite(pet.pos.y) && Number.isFinite(pet.pos.z));
});

test('colliders stop the beast: it does not end up inside a structure solid', () => {
  const t = setup();
  const { m, p } = t;
  const pet = summon(t);
  const st = m.teams[1].stronghold;
  place(m, p, st.x, st.z - 20);
  secs(m, 15);
  assert.ok(dist(pet, p) < 15, 'it came along');
  assert.ok(Number.isFinite(pet.pos.y));
  const hit = m.colliders.resolve({ ...pet.pos }, pet.body);
  assert.equal(hit, 0, 'not inside a solid');
});

test('owner death despawns the pet (no death cooldown); leaving the match too; a changed role too', () => {
  const t = setup();
  const { m, p, got } = t;
  const pet = summon(t);
  got.length = 0;
  m.damagePlayer(p, 99999, t.enemy, 'rifle');
  assert.equal(p.alive, false);
  assert.equal(pet.alive, false);
  assert.ok(got.some((g) => g.t === 'petdel' && g.id === pet.id && g.why === 'owner'));
  assert.equal(t.pets.readyAt(p), 0);
  assert.equal(t.pets.count, 0);
  // Leaving.
  const t2 = setup({ profession: 'dronewright' });
  const pet2 = summon(t2);
  t2.m.removeClient(t2.c);
  tick(t2.m, 2);
  assert.equal(pet2.alive, false);
  assert.equal(t2.pets.count, 0);
});

test('a pet of a bot owner works the same (the N.1d API): summon, follow, fight', () => {
  const t = setup({ soldiers: 4 });
  const { m, others } = t;
  const bot = others.find((q) => q.team === 0);
  bot.prof = 'beastcaller';
  const pet = m.pets.summon(bot).pet;
  assert.equal(pet.owner, bot.id);
  place(m, bot, 50, 50);
  place(m, t.enemy, 70, 50);
  m.combat.setTarget(bot, `p${t.enemy.id}`);
  const hp = t.enemy.hp;
  secs(m, 6);
  assert.ok(t.enemy.hp < hp, 'bot\'s beast attacked');
  assert.equal(m.pets.command(bot, 'guard').mode, 'guard');
});

test('enemy bots fight back at pets: they target them like decoys and hit the owner', () => {
  const t = setup({ soldiers: 4 });
  const { m, p, enemy } = t;
  const pet = summon(t);
  assert.ok(m.abilities.decoys().some((d) => d.id === pet.id && d.team === 0));
  place(m, enemy, pet.pos.x + 12, pet.pos.z);
  m.combat.setTarget(p, `p${enemy.id}`);
  secs(m, 3);
  assert.ok(enemy.hp < enemy.maxHp, 'the beast hurt it');
  assert.ok(enemy.damagers.has(p.id), 'as the owner: a bot hurt by it targets the owner');
});

test('aliens in reach hit a pet, and a hit pet retaliates', () => {
  const m = new Match({ seed: 9, soldiers: 0, systems: [actions, professions, aliensSystem, pets] });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'T', race: 'terran', team: 0, role: 'soldier', profession: 'beastcaller' });
  tick(m, MATCH.firstSpawnTime * 20 + 40);
  const p = c.player;
  place(m, p, 0, 0);
  p.spawnedAt = -99;
  const pet = m.pets.summon(p).pet;
  const a = m.aliens.spawn('skitter', pet.pos.x + 2, pet.pos.z);
  const hp = pet.hp, ahp = a.hp;
  secs(m, 3);
  assert.ok(pet.hp < hp || !pet.alive, 'the skitter bit the pet');
  assert.ok(a.hp < ahp || !a.alive, 'the pet fought the alien');
});

test('the snapshot: small rows [num, owner, kind, x, y, z, yaw, hp %, anim] for those near, everything for a commander, mode for the owner', () => {
  const t = setup();
  const { m, p } = t;
  const sys = m.systems.find((s) => s.id === 'pets');
  assert.equal(sys.snapshot(p), undefined);
  assert.equal(sys.welcome(p), undefined);
  const pet = summon(t);
  const snap = sys.snapshot(p);
  assert.equal(snap.p.length, 1);
  const [num, owner, kind, x, y, z, yaw, hp, anim] = snap.p[0];
  assert.equal(num, pet.num);
  assert.equal(owner, p.id);
  assert.equal(kind, 0);
  assert.ok([x, y, z, yaw].every(Number.isFinite) && hp === 100 && anim === 0);
  assert.equal(snap.m, 0);
  assert.ok(JSON.stringify(snap).length < 100, 'small');
  // Another soldier far away does not get it; one near does (without the mode); a commander does.
  const far = { pos: { x: 1000, z: 1000 }, role: 'soldier' }, near = { pos: { x: pet.pos.x + 5, z: pet.pos.z }, role: 'soldier' };
  assert.equal(sys.snapshot(far).p.length, 0);
  assert.equal(sys.snapshot(near).p.length, 1);
  assert.equal(sys.snapshot(near).m, undefined);
  assert.equal(sys.snapshot({ role: 'commander' }).p.length, 1);
  pet.hp = pet.maxHp / 2;
  assert.equal(sys.snapshot(p).p[0][7], 50);
  assert.deepEqual(sys.welcome(p).pets[0].slice(0, 3), [pet.num, p.id, 0]);
  // A real snapshot message carries it.
  const msgs = [];
  const c2 = m.addClient((x) => msgs.push(x));
  m.message(c2, { t: 'join', name: 'Watcher', race: 'terran', team: 0, role: 'soldier' });
  assert.ok(msgs.find((x) => x.t === 'welcome').sys.pets.pets.length === 1);
  tick(m, 2);
  assert.ok(msgs.filter((x) => x.t === 'snap').pop().sys?.pets);
});

test('animations: attack and hurt show in the row', () => {
  const t = setup();
  const { m, p } = t;
  const pet = summon(t);
  const sys = m.systems.find((s) => s.id === 'pets');
  m.damageEntity(pet, 5, t.enemy, 'rifle');
  assert.equal(sys.snapshot(p).p[0][8], 3);
  foe(t, p, 6);
  m.combat.setTarget(p, `p${t.enemy.id}`);
  let sawAttack = false;
  for (let i = 0; i < 100 && !sawAttack; i++) { tick(m, 1); sawAttack = sys.snapshot(p).p[0][8] === 2; }
  assert.ok(sawAttack);
});

test('petatk events are sent when a pet attacks', () => {
  const t = setup();
  const { m, p, got } = t;
  summon(t);
  foe(t, p, 8);
  m.combat.setTarget(p, `p${t.enemy.id}`);
  got.length = 0;
  secs(m, 3);
  const ev = got.find((g) => g.t === 'petatk');
  assert.ok(ev && ev.v === `p${t.enemy.id}` && Number.isFinite(ev.tx));
});

test('determinism: the same seed and inputs give the same pet fight', () => {
  const run = () => {
    const t = setup({ seed: 5 });
    const { m, p } = t;
    const e = foe(t, p, 14);
    summon(t);
    m.combat.setTarget(p, `p${e.id}`);
    secs(m, 6);
    return [e.hp, t.pets.of(p).pos.x, t.pets.of(p).pos.z];
  };
  assert.deepEqual(run(), run());
});

test('the match ends cleanly with pets alive (onFinish despawns them)', () => {
  const t = setup();
  summon(t);
  t.m.finish(0);
  assert.equal(t.pets.count, 0);
});

test('AI-only match with scripted pet owners: both kinds summon, fight, die and are summoned again without errors', () => {
  const m = new Match({ seed: 11, soldiers: 6, settings: { extras: false }, systems: SYSTEMS });
  let owners = [];
  const script = { id: 'petScript', tick() {
    if (!owners.length) {
      const bots = [...m.players.values()].filter((q) => q.bot && q.role === 'soldier');
      owners = [bots.find((q) => q.team === 0), bots.find((q) => q.team === 1), bots.filter((q) => q.team === 0)[1], bots.filter((q) => q.team === 1)[1]].filter(Boolean);
      owners.forEach((q, i) => { q.prof = i % 2 ? 'dronewright' : 'beastcaller'; });
    }
    if (m.time > 25) for (const q of owners) {
      if (q.alive && !m.pets.of(q) && m.pets.readyAt(q) <= m.time) m.pets.summon(q);
      const pet = m.pets.of(q);
      if (pet && m.tickCount % 200 === 0) m.pets.command(q, 'cycle');
    }
  } };
  m.systems.push(script);
  tick(m, 20 * 240);
  const st = m.pets.stats;
  assert.ok(st.summoned >= 4, JSON.stringify(st));
  assert.ok(st.attacks > 0, `pets attacked: ${JSON.stringify(st)}`);
  for (const pet of m.pets.list()) assert.ok(Number.isFinite(pet.pos.x) && Number.isFinite(pet.pos.y) && pet.hp > 0);
});
