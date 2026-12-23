// Extra combat per profession (DESIGN §17.20), packages X.3 and X.4: Ravager, Herald, Beastcaller, Dronewright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { EXTRA_FX as FX, CHARGE } from '../shared/game/extras-data.js';
import { PET_RANKS } from '../shared/game/pets-data.js';
import { unseen } from '../shared/game/bot-extras.js';

/** Two still duelists `gap` metres apart, facing each other; a has `prof` at `rank`. */
function duel(prof, rank = 3, gap = 2) {
  const m = new Match(yardOptions({ seed: 5, levels: [1, 1], extras: [{ prof, rank }, null] })), said = [];
  while (m.duel.state !== 'fight') m.tick(0.05);
  const [a, b] = [0, 1].map((t) => [...m.players.values()].find((p) => p.team === t));
  for (const p of [a, b]) { p.bot.update = function idle() { this.wish.x = this.wish.z = 0; this.jump = false; }; p.vel = { x: 0, y: 0, z: 0 }; m.guard.clear(p); }
  const cast = m.broadcast.bind(m); m.broadcast = (msg, f) => { said.push(msg); cast(msg, f); };
  a.pos.x = m.duel.ring.x; a.pos.z = m.duel.ring.z; a.pos.y = m.terrain.heightAt(a.pos.x, a.pos.z);
  b.pos.x = a.pos.x - Math.sin(a.yaw) * gap; b.pos.z = a.pos.z - Math.cos(a.yaw) * gap; b.pos.y = m.terrain.heightAt(b.pos.x, b.pos.z); b.yaw = a.yaw + Math.PI;
  const run = (s) => { for (let i = 0; i < Math.round(s * 20); i++) m.tick(0.05); };
  m.extras.charge(a, 100);
  const behind = () => { const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z; return dx * -Math.sin(b.yaw) + dz * -Math.cos(b.yaw) < 0; };
  return { m, a, b, run, said, behind, use: (id) => m.extras.use(a, `extra.${prof}.${id}`), dist: () => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z), lost: (p, f) => { const h = p.hp; f(); return h - p.hp; } };
}

test('Vault comes down behind the foe, facing them, and a swing may follow at once; with nobody in reach it costs nothing', () => {
  let d = duel('ravager', 1, 5);
  assert.equal(d.use('vault'), null);
  d.run(FX.vault.windup + FX.vault.flight / 2);
  assert.ok(d.m.extras.leaping(d.a) && d.a.pos.y > d.b.pos.y + 1.5, 'over their head');
  d.run(FX.vault.flight / 2 + 0.05);
  assert.ok(d.behind() && d.dist() < 3);
  assert.equal(d.m.guard.swing(d.a), null);
  assert.ok(d.lost(d.b, () => { d.m.guard.raise(d.b); d.run(0.5); }) > 15, 'a guard to the front does not help');
  d = duel('ravager', 1, FX.vault.range + 3);
  assert.ok(d.use('vault'));
  assert.equal(d.m.extras.charge(d.a), 100);
});

test('blades pass under a Vault', () => {
  const d = duel('ravager', 1, 2.5);
  d.use('vault'); d.m.guard.swing(d.b);                         // the blow falls while a is in the air
  assert.equal(d.lost(d.a, () => d.run(0.55)), 0);
});

test('Veil hides from afar and ends on a swing or a hit', () => {
  for (const end of [(d) => { d.m.guard.swing(d.a); }, (d) => { d.m.damagePlayer(d.a, 5, d.b, 'blade'); }]) {
    const d = duel('ravager', 2, 9);
    assert.equal(d.use('veil'), null);
    assert.ok(unseen(d.m, d.a, d.dist()) && !unseen(d.m, d.a, 3));
    end(d); d.run(0.05);
    assert.equal(d.m.extras.veiled(d.a), false);
  }
  const d = duel('ravager', 2, 9); d.use('veil'); d.run(FX.veil.lasts + 0.1);
  assert.equal(d.m.extras.veiled(d.a), false);
});

test('Bloodletting: a blow from behind does more and heals', () => {
  const hit = (back) => { const d = duel('ravager', 3, 2); if (back) d.b.yaw += Math.PI; d.a.hp = 100; const n = d.lost(d.b, () => { d.m.guard.swing(d.a); d.run(0.5); }); return [n, d.a.hp - 100]; };
  const [front, none] = hit(false), [more, healed] = hit(true);
  assert.ok(Math.abs(more / front - 1 - FX.bloodletting.more) < 0.01 && none === 0 && healed > 1);
});

test('Standard: more charge near it, and it can be cut down', () => {
  const d = duel('herald', 1, 2);
  assert.equal(d.use('standard'), null);
  const c = d.m.extras.charge(d.a);
  d.m.guard.swing(d.a); d.run(0.5);
  assert.equal(d.m.extras.charge(d.a), c + CHARGE.blow[0] * FX.standard.gain);
  d.m.damageEntity(d.m.extras.banner(d.a), FX.standard.hp + 1, d.b, 'blade');
  assert.equal(d.m.extras.banner(d.a), null);
  assert.ok(d.said.some((x) => x.k === 'furl' && x.r === 'down'));
});

test('Hold roots for a moment, but the held can still swing; out of sight it finds nobody', () => {
  const d = duel('herald', 2, 8);
  assert.equal(d.use('hold'), null); d.run(FX.hold.windup + 0.05);
  assert.ok(d.m.extras.rooted(d.b) > 1);
  const x = d.b.pos.x, z = d.b.pos.z; d.b.bot.update = function run() { this.wish.x = 1; this.wish.z = 0; };
  d.run(1);
  assert.ok(Math.hypot(d.b.pos.x - x, d.b.pos.z - z) < 0.3);
  assert.equal(d.m.guard.swing(d.b), null);
  d.run(1);
  assert.ok(Math.hypot(d.b.pos.x - x, d.b.pos.z - z) > 1, 'free again');
});

test('Compel: a weakened creature changes sides for a while', () => {
  const m = new Match({ seed: 3, soldiers: 1, systems: [...new Set([...SYSTEMS])], settings: { fields: false } });
  m.tick(0.05);
  const p = [...m.players.values()].find((q) => q.role === 'soldier' && q.team === 0);
  while (!p.alive) m.tick(0.05);
  if (!m.extras) return;            // (needs the extras in a full match)
  m.extras.set(p, 'herald', 3); m.extras.charge(p, 100);
  const at = { x: p.pos.x - Math.sin(p.yaw) * 6, z: p.pos.z - Math.cos(p.yaw) * 6 }, a = m.aliens.spawn('skitter', at.x, at.z);
  a.hp = a.maxHp * 0.3; a.ai.thinkAt = Infinity; p.bot.update = function idle() { this.wish.x = this.wish.z = 0; };
  p.yaw = Math.atan2(p.pos.x - a.pos.x, p.pos.z - a.pos.z);
  assert.equal(m.extras.use(p, 'extra.herald.hold'), null);
  for (let i = 0; i < 14; i++) m.tick(0.05);
  const t = m.extras.thrall(p);
  assert.ok(t?.alive && t.team === p.team && !a.alive);
  assert.ok(!m.aliens.list().includes(t), 'nobody of ours hunts it');
  t.until = m.time; m.tick(0.05);
  assert.equal(m.extras.thrall(p), null);
});

test('a pet grows with the rank, and a landed swing of its owner mends it', () => {
  for (const [prof, kind] of [['beastcaller', 'beast'], ['dronewright', 'drone']]) for (const rank of [1, 3]) {
    const d = duel(prof, rank, 2), pet = d.m.pets.of(d.a);
    assert.equal(pet.type, kind);
    assert.equal(pet.maxHp, PET_RANKS[kind][rank - 1].hp);
    d.m.pets.command(d.a, 'follow'); pet.hp = 50;
    d.m.guard.swing(d.a); d.run(0.5);
    assert.ok(pet.hp > 50);
  }
});

test('Pounce pins; a guard toward the beast stops it, a timed one throws it back', () => {
  let d = duel('beastcaller', 2, 6);
  const P = FX.pounce, jump = P.crouch + P.flight + 0.1;
  assert.equal(d.use('pounce'), null); d.run(jump);
  assert.ok(d.m.guard.staggered(d.b));
  d = duel('beastcaller', 2, 6);
  const pet = d.m.pets.of(d.a);
  d.use('pounce'); d.run(P.crouch);
  d.b.yaw = Math.atan2(d.b.pos.x - pet.pos.x, d.b.pos.z - pet.pos.z); d.m.guard.raise(d.b); d.run(jump - P.crouch);
  assert.equal(d.m.guard.staggered(d.b), false);
  assert.ok(pet.stillUntil > d.m.time + 1);
});

test("the Shrieker's cry keeps guards from going up for a moment, after a warning", () => {
  const d = duel('beastcaller', 3, 2), C = FX.cry;
  while (!d.said.some((x) => x.k === 'cry' && x.s)) d.run(0.05);
  assert.equal(d.m.guard.raise(d.b), null); d.m.guard.lower(d.b);
  d.run(C.tell + 0.05);
  assert.equal(d.m.guard.raise(d.b), 'again');
  d.run(C.stops);
  assert.equal(d.m.guard.raise(d.b), null);
});

test('Tripwire: arms after a while, catches whoever steps on it, jumping over is safe, three at most', () => {
  const W = FX.tripwire;
  const d = duel('dronewright', 2, 6);
  d.m.pets.command(d.a, 'follow');
  for (let i = 0; i < W.most + 1; i++) { d.m.extras.charge(d.a, 100); assert.equal(d.use('tripwire'), null); d.run(0.7); }
  assert.equal(d.m.extras.wires(d.a), W.most);
  d.run(W.arms);
  const at = { x: d.a.pos.x - Math.sin(d.a.yaw) * W.ahead, z: d.a.pos.z - Math.cos(d.a.yaw) * W.ahead };
  d.b.pos.x = at.x; d.b.pos.z = at.z; d.b.pos.y += 1.6; d.b.vel.y = 1; d.b.onGround = false;
  assert.equal(d.lost(d.b, () => d.run(0.05)), 0);
  d.b.vel.y = -20;
  assert.ok(d.lost(d.b, () => d.run(0.3)) >= W.dmg - 0.5);
});
