// Extra combat per profession (DESIGN §17.20): charge, ranks, and what every move does and how it is answered.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { yardOptions } from '../shared/game/systems/duel.js';
import { CHARGE, EXTRAS, EXTRA_FX as FX, ACTION_BY_ID, ACTION_LIST } from '../shared/game/extras-data.js';
import { runYard } from '../tools/duel-yard.mjs';
import { slamJump } from '../shared/game/bot-extras.js';

/** Two still duelists `gap` metres apart, facing each other; a has `prof` at `rank`. */
function duel(prof, rank = 3, gap = 2, other = null) {
  const m = new Match(yardOptions({ seed: 5, levels: [1, 1], extras: [{ prof, rank }, other] })), said = [];
  while (m.duel.state !== 'fight') m.tick(0.05);
  const [a, b] = [0, 1].map((t) => [...m.players.values()].find((p) => p.team === t));
  for (const p of [a, b]) { p.bot.update = function idle() { this.wish.x = this.wish.z = 0; this.jump = false; }; p.vel = { x: 0, y: 0, z: 0 }; m.guard.clear(p); }
  const cast = m.broadcast.bind(m); m.broadcast = (msg, f) => { said.push(msg); cast(msg, f); };
  const face = (p, q) => { p.yaw = Math.atan2(p.pos.x - q.pos.x, p.pos.z - q.pos.z); };
  const place = (d) => { b.pos.x = a.pos.x - Math.sin(a.yaw) * d; b.pos.z = a.pos.z - Math.cos(a.yaw) * d; b.pos.y = m.terrain.heightAt(b.pos.x, b.pos.z); face(b, a); };
  a.pos.x = m.duel.ring.x; a.pos.z = m.duel.ring.z; a.pos.y = m.terrain.heightAt(a.pos.x, a.pos.z);
  place(gap);
  const run = (s) => { for (let i = 0; i < Math.round(s * 20); i++) m.tick(0.05); };
  const use = (id, p = a) => m.extras.use(p, `extra.${prof}.${id}`);
  const lost = (p, f) => { const h = p.hp; f(); return h - p.hp; };
  const near = (x, y, e = 0.01) => assert.ok(Math.abs(x - y) <= e, `${x} is not ${y}`);
  m.extras.charge(a, 100);
  return { m, a, b, run, use, lost, place, face, said, near, dist: () => Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z), light: (p) => m.guard.unit(p).swings.light };
}

test('charge comes from landed swings and timed guards, never from waiting, and pays for the moves', () => {
  const { m, a, b, run, use, light } = duel('lifewright', 1);
  m.extras.charge(a, CHARGE.start); run(3);
  assert.equal(m.extras.charge(a), CHARGE.start);
  m.guard.swing(a); run(light(a).windup + 0.1);
  assert.equal(m.extras.charge(a), CHARGE.start + CHARGE.blow[0]);
  run(1); m.guard.swing(b); run(light(b).windup - 0.1); m.guard.raise(a); run(0.2);
  assert.equal(m.extras.charge(a), CHARGE.start + CHARGE.blow[0] + CHARGE.timed);
  m.guard.lower(a); run(1);
  m.extras.charge(a, 29);
  assert.ok(use('envenom'), 'too little charge');
  m.extras.charge(a, 31);
  assert.equal(use('envenom'), null);
  assert.equal(m.extras.charge(a), 1);
});

test('a rank opens its button and no more; without a rank nothing is offered or earned', () => {
  const { m, a, b } = duel('aegis', 1);
  assert.deepEqual(m.actions.available(a).filter((x) => x.startsWith('extra.')), ['extra.aegis.shockwave']);
  assert.ok(m.extras.use(a, 'extra.aegis.chain'));
  assert.ok(m.extras.use(a, 'extra.lifewright.envenom'));
  assert.deepEqual(m.actions.available(b).filter((x) => x.startsWith('extra.')), []);
});

test('Shockwave goes through a guard and staggers; jumping, standing aside or having just been staggered answers it', () => {
  const W = FX.shockwave;
  let d = duel('aegis', 1, 4);
  d.m.guard.raise(d.b);
  assert.equal(d.use('shockwave'), null);
  d.near(d.lost(d.b, () => d.run(W.windup + 0.05)), W.dmg);
  assert.ok(d.m.guard.staggered(d.b));
  d = duel('aegis', 1, 4); d.use('shockwave'); d.run(W.windup - 0.1); d.b.pos.y += 1; d.b.vel.y = 1; d.b.onGround = false;
  assert.equal(d.lost(d.b, () => d.run(0.15)), 0);
  d = duel('aegis', 1, 4); d.use('shockwave'); d.b.pos.x += Math.cos(d.a.yaw) * 5; d.b.pos.z -= Math.sin(d.a.yaw) * 5;
  assert.equal(d.lost(d.b, () => d.run(W.windup + 0.05)), 0);
  d = duel('aegis', 1, 4); d.m.guard.stagger(d.b, 0.3); d.run(0.4); d.use('shockwave'); d.run(W.windup + 0.05);
  assert.equal(d.m.guard.staggered(d.b), false, 'no second stagger so soon');
});

test('Chain drags to blade reach; a guard stops it and a hit interrupts it', () => {
  const C = FX.chain;
  let d = duel('aegis', 2, 11);
  assert.equal(d.use('chain'), null); d.run(C.windup + 0.4);
  d.near(d.dist(), C.to, 0.6);
  assert.ok(d.m.guard.staggered(d.b));
  d = duel('aegis', 2, 11); d.m.guard.raise(d.b); d.use('chain'); d.run(C.windup + 0.4);
  d.near(d.dist(), 11, 0.3);
  d = duel('aegis', 2, 2); d.m.guard.swing(d.b); d.run(0.1); d.use('chain'); d.run(1);
  assert.ok(d.said.some((x) => x.t === 'clash' && x.r === 'stop' && x.k === 'hook'));
});

test('Bastion sends part of a guarded blow back', () => {
  const d = duel('aegis', 3);
  d.m.guard.swing(d.b); d.run(d.light(d.b).windup - 0.1); d.m.guard.raise(d.a);
  d.near(d.lost(d.b, () => d.run(0.2)), d.light(d.b).dmg * FX.bastion.back);
});

test('Envenom: landed swings leave doses up to three, a guarded one leaves none, and they fade', () => {
  const E = FX.envenom;
  const d = duel('lifewright', 1), id = `p${d.b.id}`;
  d.use('envenom');
  d.m.guard.raise(d.b); d.m.guard.swing(d.a); d.run(d.light(d.a).windup + 0.1);
  assert.equal(d.m.extras.doses(id), 0);
  d.m.guard.clear(d.a); d.m.guard.clear(d.b);
  for (let i = 0; i < 4; i++) { assert.equal(d.m.guard.swing(d.a), null); d.run(d.light(d.a).interval + 0.05); }
  assert.equal(d.m.extras.doses(id), E.doses);
  d.near(d.lost(d.b, () => d.run(1)), E.dps * E.doses, 0.02);
  d.run(E.dose);
  assert.equal(d.m.extras.doses(id), 0);
});

test('Lethargy slows the swings of who stands in the cloud, and for a while after', () => {
  const L = FX.lethargy, d = duel('lifewright', 2, 6);
  assert.equal(d.use('lethargy'), null); d.run(L.windup + L.flight + 0.2);
  assert.ok(d.m.extras.cloudAt(d.b)); assert.equal(d.m.extras.slowed(d.a), 0);
  d.m.guard.swing(d.b);
  const s = d.m.guard.of(d.b).swing;
  d.near(s.impact - s.at, d.light(d.b).windup * L.slow);
  d.b.pos.x += 8; d.run(L.after - 0.3); assert.ok(d.m.extras.slowed(d.b) > 0);
  d.run(0.5); assert.equal(d.m.extras.slowed(d.b), 0);
});

test('Contagion heals from the poison', () => {
  const d = duel('lifewright', 3);
  d.use('envenom'); d.m.guard.swing(d.a); d.run(d.light(d.a).windup + 0.1);
  d.a.hp -= 50;
  const gained = -d.lost(d.a, () => d.run(2));
  d.near(gained, 2 * FX.envenom.dps * FX.contagion.heal, 0.05);
});

test('a new round starts without poison, clouds or saved charge', () => {
  const d = duel('lifewright', 3);
  d.use('envenom'); d.m.guard.swing(d.a); d.run(1);
  d.m.kill(d.b, d.a, 'blade'); d.run(0.2);
  while (d.m.duel.state !== 'fight') d.m.tick(0.05);
  assert.equal(d.m.extras.doses(`p${d.b.id}`), 0);
  assert.equal(d.m.extras.charge(d.a), CHARGE.start);
  assert.equal(d.m.extras.coated(d.a), false);
});

test('bots see a Shockwave coming and jump in time', () => {
  const d = duel('aegis', 1, 4); d.use('shockwave');
  const t = slamJump(d.m, d.b, d.a, 4);
  assert.ok(t > d.m.time && t < d.m.time + FX.shockwave.windup);
});

test('every move has a tell a person can see, a price within the bar, and a text', () => {
  for (const [id, E] of Object.entries(EXTRAS)) {
    assert.equal(E.ranks.length, 3, id);
    for (const a of E.actions) if (a) assert.ok(ACTION_BY_ID[a].charge <= CHARGE.max && ACTION_BY_ID[a].desc, a);
  }
  for (const K of Object.values(FX)) if (K.windup) assert.ok(K.windup + (K.flight ?? 0) >= 0.4);      // (a Vault is seen in the air)
  assert.equal(new Set(ACTION_LIST.map((a) => a.id)).size, ACTION_LIST.length);
});

test('no profession extra is far ahead of another at the same rank (rough check; tools/duel-yard.mjs --pairings measures it)', () => {
  const ids = Object.keys(EXTRAS), off = [];
  for (const rank of [1, 2, 3]) for (let i = 0; i < ids.length; i++) for (let k = i + 1; k < ids.length; k++) {
    const [a, b] = [ids[i], ids[k]].map((prof) => ({ prof, rank }));
    const x = runYard({ levels: [4, 4], extras: [a, b], rounds: 24, seed: 5 }).wins, y = runYard({ levels: [4, 4], extras: [b, a], rounds: 24, seed: 6 }).wins;
    const w = x[0] + y[1], l = x[1] + y[0], share = w / (w + l);
    if (share < 0.2 || share > 0.8) off.push(`${ids[i]}-${ids[k]} ${rank}: ${Math.round(share * 100)}%`);
  }
  assert.deepEqual(off, []);
});
