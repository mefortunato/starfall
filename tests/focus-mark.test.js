// Focus marks (N.10d, DESIGN §17.10 item 5): validation, permission, rate, one mark per marker, the team cap, expiry and
// death, the event shape and team isolation, the focus command, the bots' preference, the bots' own marks, and the one
// auto-focus pair (synergies `tricks.followFocus`, Kestrel Deadeye) with its behaviour.

import { runUntil } from './helpers/run.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { SYNERGIES } from '../shared/game/synergies-data.js';
import { FOCUS } from '../shared/game/focus-data.js';
import { parseMarkRef, admitMark, preferMarks, followsFocus, markWire } from '../shared/game/focus.js';
import { applyMarkEvent, pruneMarks, markAlpha, markIntent, pickNearest } from '../client/src/focus-ui.js';
import { cmdPayload } from '../client/src/command-ui.js';
import { COMMANDS as KEYS } from '../client/src/keybinds.js';

const run = (m, s) => { for (let i = 0; i < Math.round(s * 20) && !m.over; i++) m.tick(0.05); };
const marksTo = (x) => x.got.filter((g) => g.t === 'mark');
const errs = (x) => x.got.filter((g) => g.t === 'err' && g.id === 'mark').map((g) => g.m);

/** Team 0: commander A, soldiers B, C, E (E optional race/profession); team 1: soldiers D, F. No bots unless asked. */
function setup({ soldiers = 0, seed = 5, eRace = 'terran', eProf = undefined } = {}) {
  const m = new Match({ seed, soldiers });
  const mk = (team, role, name, race = 'terran', profession = undefined) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role, race, profession, loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, got, p: c.player };
  };
  const A = mk(0, 'commander', 'Cmdr'), B = mk(0, 'soldier', 'Bee'), C = mk(0, 'soldier', 'Cee'), E = mk(0, 'soldier', 'Eve', eRace, eProf);
  const D = mk(1, 'soldier', 'Dee'), F = mk(1, 'soldier', 'Eff');
  run(m, MATCH.firstSpawnTime + 0.5);
  for (let i = 0; i < 40 && [...m.players.values()].some((q) => q.role === 'soldier' && !q.alive); i++) run(m, 0.5);
  for (const x of [B, C, E, D, F]) { assert.ok(x.p.alive); x.p.hp = x.p.maxHp = 1e9; }
  const stand = (q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; q.vel.x = q.vel.z = 0; q.spawnedAt = -99; };
  const mark = (who, id, extra = {}) => m.message(who.c, { t: 'mark', id, ...extra });
  const clear = () => { for (const x of [A, B, C, E, D, F]) x.got.length = 0; };
  return { m, A, B, C, E, D, F, mark, clear, stand };
}
/** Tries places over the map until `ok()` holds after `put(x, z)` (open ground: nothing blocks the sight lines). */
function findOpen(put, ok) {
  for (let z = -160; z <= 160; z += 16) for (let x = -160; x <= 160; x += 16) { put(x, z); if (ok()) return true; }
  return false;
}
const enemyStructures = (m, team = 1) => [...m.structures.values()].filter((s) => s.team === team && s.hp > 0);

// ---------------------------------------------------------------- pure rules

test('parseMarkRef: typed ids, numbers with a kind, junk refused', () => {
  assert.deepEqual(parseMarkRef('p3'), { id: 'p3', idk: 'player' });
  assert.deepEqual(parseMarkRef('s12'), { id: 's12', idk: 'structure' });
  assert.deepEqual(parseMarkRef('a5'), { id: 'a5', idk: 'entity' });
  assert.deepEqual(parseMarkRef(4, 'player'), { id: 'p4', idk: 'player' });
  assert.deepEqual(parseMarkRef(9, 'structure'), { id: 's9', idk: 'structure' });
  for (const bad of [[4], [4, 'bogus'], [''], [null], [{}], ['x'.repeat(40)], [1.5, 'player']]) assert.equal(parseMarkRef(...bad), null, JSON.stringify(bad));
});

test('admitMark: one mark per marker, one per target, the team cap drops the oldest', () => {
  const mk = (by, id, t) => ({ by, id, since: t });
  let r = admitMark([], mk(1, 'p9', 0));
  r = admitMark(r.list, mk(2, 'p8', 1));
  r = admitMark(r.list, mk(1, 'p7', 2)); // marker 1 moves its mark
  assert.deepEqual(r.list.map((x) => x.id), ['p8', 'p7']);
  assert.deepEqual(r.dropped.map((d) => [d.mark.id, d.why]), [['p9', 'replaced']]);
  r = admitMark(r.list, mk(3, 'p8', 3)); // marker 3 takes over p8
  assert.deepEqual(r.list.map((x) => `${x.by}:${x.id}`), ['1:p7', '3:p8']);
  r = admitMark(r.list, mk(4, 's1', 4));
  r = admitMark(r.list, mk(5, 's2', 5));
  assert.equal(r.list.length, FOCUS.teamCap);
  assert.deepEqual(r.dropped.map((d) => [d.mark.id, d.why]), [['p7', 'cap']]);
});

test('preferMarks adds the weight to a listed mark, pushes an unlisted one, skips a null weight', () => {
  const cands = [[100, 'p1', 'player'], [60, 'p2', 'player']];
  const n = preferMarks(cands, [{ id: 'p2' }, { id: 'p3' }, { id: 'p4' }], (mk) => (mk.id === 'p4' ? null : 45), (mk, w) => [50 + w, mk.id, 'player']);
  assert.equal(n, 2);
  assert.deepEqual(cands, [[100, 'p1', 'player'], [105, 'p2', 'player'], [95, 'p3', 'player']]);
});

test('tricks.followFocus: exactly one pair (Kestrel Deadeye) carries it, and focus-data reads it from the table', () => {
  const carriers = Object.entries(SYNERGIES).filter(([, e]) => e.tricks?.followFocus).map(([k]) => k);
  assert.deepEqual(carriers, ['kestrel.deadeye']);
  assert.deepEqual(FOCUS.follow.pairs, carriers);
  assert.ok(followsFocus({ race: 'kestrel', prof: 'deadeye' }));
  assert.ok(!followsFocus({ race: 'terran', prof: 'deadeye' }) && !followsFocus({ race: 'kestrel', prof: 'ravager' }));
  assert.match(SYNERGIES['kestrel.deadeye'].text, /focus mark/, 'the picker text names the trick');
  for (const k of Object.keys(SYNERGIES)) if (k !== 'lumen.herald') assert.ok(!SYNERGIES[k].tricks?.recallInCombat, 'the recall exception is untouched');
});

test('numbers live in focus-data.js', () => {
  assert.ok(FOCUS.expire > 0 && FOCUS.teamCap === 3 && FOCUS.perMarker === 1);
  assert.ok(FOCUS.bot.weight > 0 && FOCUS.follow.botWeight > FOCUS.bot.weight);
  assert.deepEqual(FOCUS.kinds, ['player', 'alien', 'structure']);
});

// ---------------------------------------------------------------- the server system

test('a soldier marks an enemy: the team hears { id, idk, by, name, role, since, until }, the enemy hears nothing; welcome lists it', () => {
  const { m, B, C, D, mark, clear } = setup();
  clear();
  mark(B, `p${D.p.id}`);
  const ev = marksTo(C).at(-1);
  assert.deepEqual(Object.keys(ev).sort(), ['by', 'id', 'idk', 'name', 'role', 'since', 't', 'until']);
  assert.deepEqual({ id: ev.id, idk: ev.idk, by: ev.by, name: ev.name, role: ev.role }, { id: `p${D.p.id}`, idk: 'player', by: B.p.id, name: 'Bee', role: 'player' });
  assert.ok(Math.abs(ev.until - ev.since - FOCUS.expire) < 1e-9);
  assert.equal(marksTo(D).length, 0, 'the other team never hears it');
  assert.deepEqual(m.welcome(C.p).sys.focus.marks, [markWire(m.focus.marksOf(0)[0])]);
  assert.deepEqual(m.welcome(D.p).sys.focus.marks, []);
  assert.equal(m.focus.stats.placed, 1);
});

test('validation: friendly, own structure, unknown, dead, cloaked and bad ids are refused; aliens and enemy structures are fine', () => {
  const { m, A, B, C, D, F, mark, clear } = setup();
  clear();
  mark(B, `p${C.p.id}`);
  mark(B, `s${enemyStructures(m, 0)[0].id}`);
  mark(B, 'p999');
  mark(B, 42);
  F.p.alive = false;
  mark(B, `p${F.p.id}`);
  assert.equal(m.focus.marksOf(0).length, 0);
  assert.equal(errs(B).length, 5);
  assert.match(errs(B)[0], /enemy soldier, creature or structure/);
  mark(A, `s${enemyStructures(m)[0].id}`); // the commander marks too
  assert.equal(m.focus.marksOf(0)[0].role, 'commander');
  const a = m.aliens.spawn('skitter', B.p.pos.x + 30, B.p.pos.z);
  mark(C, a.id);
  assert.equal(m.focus.marksOf(0).at(-1).idk, 'entity');
  mark(C, D.p.id, { kind: 'player' }); // a plain number with kind
  assert.equal(m.focus.marksOf(0).at(-1).id, `p${D.p.id}`);
  // A cloaked soldier cannot be marked.
  const realCloak = m.abilities.isCloaked;
  m.abilities.isCloaked = (q) => q === D.p || realCloak(q);
  mark(B, `p${D.p.id}`);
  assert.match(errs(B).at(-1), /cloaked/);
  m.abilities.isCloaked = realCloak;
  // A dead soldier cannot mark.
  B.p.alive = false;
  mark(B, `p${D.p.id}`);
  assert.match(errs(B).at(-1), /cannot mark/);
});

test('permission and rate: the team permission applies; a sender may place FOCUS.rate.count marks per window', () => {
  const { m, A, B, D, mark, clear } = setup();
  m.message(A.c, { t: 'fcmd', op: 'perm', perm: 'commander' });
  clear();
  mark(B, `p${D.p.id}`);
  assert.equal(m.focus.marksOf(0).length, 0);
  assert.match(errs(B).at(-1), /Only the commander/);
  m.message(A.c, { t: 'fcmd', op: 'perm', perm: 'everyone' });
  const targets = enemyStructures(m).map((s) => `s${s.id}`);
  assert.ok(targets.length >= 1);
  for (let i = 0; i < FOCUS.rate.count + 1; i++) mark(B, targets[i % targets.length]);
  assert.match(errs(B).at(-1), /Too many marks/);
  assert.equal(m.focus.marksOf(0).filter((x) => x.by === B.p.id).length, 1, 'one mark per marker');
  run(m, FOCUS.rate.window + 0.1);
  mark(B, `p${D.p.id}`);
  assert.equal(m.focus.marksOf(0).find((x) => x.by === B.p.id).id, `p${D.p.id}`);
});

test('team cap 3: the oldest goes with a clear event; clearing my own mark; a marker moving its mark', () => {
  const { m, A, B, C, E, D, F, mark, clear } = setup();
  clear();
  mark(B, `p${D.p.id}`);
  run(m, 0.1);
  mark(C, `p${F.p.id}`);
  run(m, 0.1);
  mark(E, `s${enemyStructures(m)[0].id}`);
  run(m, 0.1);
  mark(A, `s${enemyStructures(m).at(-1).id}`);
  const list = m.focus.marksOf(0);
  assert.equal(list.length, FOCUS.teamCap);
  assert.ok(!list.some((x) => x.by === B.p.id), 'the oldest (B) went');
  const gone = marksTo(C).find((g) => g.id === null);
  assert.deepEqual(gone, { t: 'mark', id: null, by: B.p.id, was: `p${D.p.id}`, why: 'cap' });
  clear();
  mark(C, null);
  assert.ok(!m.focus.marksOf(0).some((x) => x.by === C.p.id));
  assert.equal(marksTo(B).at(-1).why, 'cleared');
  // Moving a mark: the old target is cleared for the team, the new one arrives.
  clear();
  mark(E, `p${D.p.id}`);
  const evs = marksTo(B);
  assert.equal(evs[0].id, null);
  assert.equal(evs[0].why, 'replaced');
  assert.equal(evs[1].id, `p${D.p.id}`);
  assert.equal(m.focus.marksOf(0).filter((x) => x.by === E.p.id).length, 1);
});

test('a mark ends after FOCUS.expire s, or at once when its target dies', () => {
  const { m, B, C, D, F, mark, clear } = setup();
  mark(B, `p${D.p.id}`);
  mark(C, `p${F.p.id}`);
  clear();
  F.p.alive = false; F.p.respawnAt = 1e9;
  run(m, 0.1);
  assert.deepEqual(marksTo(B).at(-1), { t: 'mark', id: null, by: C.p.id, was: `p${F.p.id}`, why: 'dead' });
  run(m, FOCUS.expire);
  assert.equal(m.focus.marksOf(0).length, 0);
  assert.equal(marksTo(B).at(-1).why, 'expired');
  assert.equal(m.focus.stats.ended.expired, 1);
  assert.equal(m.focus.stats.ended.dead, 1);
});

test('the focus command places the same mark, even when a higher command holds the team slot (no refusal then)', () => {
  const { m, A, B, D, clear } = setup();
  D.p.pos.x = B.p.pos.x + 10; D.p.pos.z = B.p.pos.z;
  m.message(A.c, { t: 'cmd', k: 'defend', x: 0, z: 0 });
  clear();
  m.message(B.c, { t: 'cmd', k: 'focus', id: `p${D.p.id}` });
  assert.equal(m.comms.activeOf(0).k, 'defend', 'the commander order stays');
  const mk = m.focus.marksOf(0)[0];
  assert.equal(mk.id, `p${D.p.id}`);
  assert.equal(mk.by, B.p.id);
  assert.equal(B.got.filter((g) => g.t === 'err').length, 0);
  assert.equal(m.focus.stats.fromCmd, 1);
  // A focus command on a friend places nothing.
  m.message(A.c, { t: 'cmd', k: 'focus', id: `p${B.p.id}` });
  assert.equal(m.focus.marksOf(0).length, 1);
});

// ---------------------------------------------------------------- bots

test('bots prefer a mark after their obedience roll: the marked enemy wins over a closer one', () => {
  const m = new Match({ seed: 11, soldiers: 1 });
  const mk = (team, name) => {
    const c = m.addClient(() => {});
    m.message(c, { t: 'join', deploy: true, name, team, role: 'soldier', race: 'terran', loadout: { primary: 'carbine', mender: false, grenades: false } });
    return c.player;
  };
  const D1 = mk(1, 'Near'), D2 = mk(1, 'Far');
  run(m, MATCH.firstSpawnTime + 1);
  for (let i = 0; i < 40 && [...m.players.values()].some((q) => q.role === 'soldier' && !q.alive); i++) run(m, 0.5);
  const q = [...m.players.values()].find((x) => x.bot && x.team === 0);
  for (const x of m.players.values()) if (x.bot && x !== q) { x.alive = false; x.respawnAt = 1e9; x.bot = null; }
  const stand = (o, x, z) => { o.pos.x = x; o.pos.z = z; o.pos.y = m.terrain.heightAt(x, z) + 0.2; };
  const see = (o) => m.combat.canAttack(q, `p${o.id}`, Infinity) === null;
  assert.ok(findOpen((x, z) => { stand(q, x, z); stand(D1, x + 8, z); stand(D2, x + 20, z + 12); }, () => see(D1) && see(D2)));
  for (const o of [q, D1, D2]) o.hp = o.maxHp = 1e9;
  q.bot.skill = 1;
  q.bot.perceive();
  assert.equal(q.bot.tid, `p${D1.id}`, 'without a mark the nearer enemy');
  // Its own mark: always followed.
  assert.ok(m.focus.mark(q, { id: `p${D2.id}` }).ok);
  q.bot.perceive();
  assert.equal(q.bot.tid, `p${D2.id}`);
  // The roll is made once per bot and mark, with the seeded rng, and only an obeying bot raises the score.
  const cands = [[100, `p${D1.id}`, 'player'], [90, `p${D2.id}`, 'player']];
  const other = { id: 9999, team: 0 };
  m.focus.marksOf(0)[0].by = other.id; // pretend a teammate placed it
  const before = m.focus.stats.rolls;
  m.focus.prefer(q.bot, cands, 200);
  const obeyed = m.focus.stats.obeyed;
  assert.equal(m.focus.stats.rolls, before + 1);
  m.focus.prefer(q.bot, [[0, 'x', 'player']], 200);
  assert.equal(m.focus.stats.rolls, before + 1, 'rolled once');
  assert.equal(cands[1][0], obeyed > 0 ? 90 + FOCUS.bot.weight : 90);
});

test('an AI-only match: bots mark their fights and the marks end', () => {
  const m = new Match({ seed: 7, soldiers: 4 });
  runUntil(m, 300, (x) => x.focus.stats.botMarks > 0 && x.focus.stats.ended.expired + x.focus.stats.ended.dead > 0 && x.focus.stats.rolls > 0); // T.2: until the three facts below hold
  const s = m.focus.stats;
  assert.ok(s.botMarks > 0, `bots placed marks (${JSON.stringify(s)})`);
  assert.ok(s.ended.expired + s.ended.dead > 0);
  assert.ok(s.rolls > 0, 'bots rolled obedience for teammates\' marks');
});

// ---------------------------------------------------------------- the auto-focus pair

function followSetup({ race = 'kestrel', chain = true } = {}) {
  const S = setup({ eRace: race, eProf: 'deadeye' });
  const { m, E, D, F, stand } = S;
  assert.equal(E.p.prof, 'deadeye');
  E.p.arsenal.cur = 'carbine';
  const see = (o) => m.combat.canAttack(E.p, `p${o.id}`) === null;
  assert.ok(findOpen((x, z) => { stand(E.p, x, z); stand(D.p, x + 8, z); stand(F.p, x + 14, z + 10); }, () => see(D.p) && see(F.p)));
  m.message(E.c, { t: 'combat', chain: chain ? 1 : 0 });
  m.combat.engage(E.p, `p${D.p.id}`);
  assert.equal(m.combat.engagedOf(E.p), `p${D.p.id}`);
  return S;
}

test('Kestrel Deadeye with chain on switches its fighting target to a mark in range and sight', () => {
  const { m, B, E, F, mark, clear } = followSetup();
  clear();
  mark(B, `p${F.p.id}`);
  run(m, FOCUS.follow.every + 0.1);
  assert.equal(m.combat.engagedOf(E.p), `p${F.p.id}`);
  assert.ok(E.got.some((g) => g.t === 'combat' && g.id === `p${F.p.id}` && g.focus === 1), 'the client is told');
  assert.equal(m.focus.stats.follows, 1);
  // Leaving it by hand: not pulled back before FOCUS.follow.again s.
  m.combat.disengage(E.p);
  run(m, FOCUS.follow.every * 2);
  assert.equal(m.combat.engagedOf(E.p), null);
  run(m, FOCUS.follow.again);
  assert.equal(m.combat.engagedOf(E.p), `p${F.p.id}`);
});

test('no switch with chain off, for another race, or out of weapon range', () => {
  for (const opts of [{ chain: false }, { race: 'terran' }]) {
    const { m, B, E, D, F, mark } = followSetup(opts);
    mark(B, `p${F.p.id}`);
    run(m, 1);
    assert.equal(m.combat.engagedOf(E.p), `p${D.p.id}`, JSON.stringify(opts));
    assert.equal(m.focus.stats.follows, 0);
  }
  const { m, B, E, D, F, mark, stand } = followSetup();
  stand(F.p, E.p.pos.x + 300, E.p.pos.z);
  mark(B, `p${F.p.id}`);
  run(m, 1);
  assert.equal(m.combat.engagedOf(E.p), `p${D.p.id}`);
});

// ---------------------------------------------------------------- client logic

test('client: mark events keyed by marker, prune, fade, the mark key intent, the menu entry and the key default', () => {
  const marks = new Map();
  assert.equal(applyMarkEvent(marks, { id: 'p3', idk: 'player', by: 2, name: 'Bee', role: 'player', since: 0, until: 20 }), 'added');
  assert.equal(applyMarkEvent(marks, { id: 'p4', idk: 'player', by: 2, name: 'Bee', role: 'player', since: 1, until: 21 }), 'added');
  assert.equal(marks.size, 1);
  assert.equal(applyMarkEvent(marks, { id: null, by: 2, was: 'p3', why: 'replaced' }), null, 'a stale clear is ignored');
  assert.equal(applyMarkEvent(marks, { id: null, by: 2, was: 'p4', why: 'dead' }), 'removed');
  applyMarkEvent(marks, { id: 's1', idk: 'structure', by: 5, until: 10 });
  assert.equal(markAlpha(marks.get(5), 2), 1);
  assert.ok(markAlpha(marks.get(5), 9.5) < 1 && markAlpha(marks.get(5), 9.5) > 0);
  assert.equal(pruneMarks(marks, 10), 1);
  const hostile = (id) => id.startsWith('p');
  assert.deepEqual(markIntent({ aim: 'p7', hostile }), { msg: { t: 'mark', id: 'p7' } });
  assert.deepEqual(markIntent({ aim: 'f1', engaged: 'p8', hostile }), { msg: { t: 'mark', id: 'p8' } });
  assert.deepEqual(markIntent({ aim: 'p7', hostile, mine: { id: 'p7' } }), { msg: { t: 'mark', id: null } });
  assert.ok(markIntent({ hostile }).error);
  assert.deepEqual(cmdPayload('focus', { aim: { id: 'a5', hostile: true } }).msg, { t: 'cmd', k: 'focus', id: 'a5' });
  assert.ok(cmdPayload('focus', { aim: { id: 'p2', hostile: false }, ground: [1, 2] }).error);
  const key = KEYS.find((c) => c.id === 'markFocus');
  assert.ok(key && key.def[0] === 'Alt+KeyQ', 'a left-hand default, remappable');
});

// ---------------------------------------------------------------- L.1: the AI commander marks, the commander marks from the top-down view

test('AI commander: marks its wave goal, spaced by the cooldown, capped by the team count, never with a human in the chair', () => {
  const m = new Match({ seed: 9, soldiers: 4 });
  run(m, MATCH.firstSpawnTime + 2);
  const ai = m.teams[0].ai, A = FOCUS.ai;
  assert.ok(ai && m.teams[0].commander === null);
  const goal = [...m.structures.values()].find((s) => s.team === 1 && s.type === 'stronghold');
  m.focus.marksOf(0).length = 0;
  ai.markAt = -1e9;
  const marks = () => m.focus.marksOf(0).filter((x) => x.by === ai.seat.id);
  // Under the fog (B.3) the AI marks only what its team sees, besides its goal: a scout of team 0 stands near the goal.
  const scout = [...m.players.values()].find((q) => q.team === 0 && q.alive && q.role === 'soldier');
  scout.pos.x = goal.x + 40; scout.pos.z = goal.z; scout.pos.y = m.terrain.heightAt(scout.pos.x, scout.pos.z) + 0.2;
  ai.markThink(goal);
  assert.equal(marks().length, 1, 'one mark placed');
  assert.equal(marks()[0].role, 'ai');
  const first = m.focus.stats.byRole.ai;
  m.time += A.cooldown - 1; ai.markThink(goal);
  assert.equal(m.focus.stats.byRole.ai, first, 'the cooldown holds');
  m.time += 2; ai.markThink(goal);
  assert.equal(m.focus.stats.byRole.ai, first + 1, 'after the cooldown it marks again');
  // The cap: the team already holds teamMax marks (from others), so the AI places none.
  const before = m.focus.stats.byRole.ai;
  const T = m.focus.marksOf(0);
  T.length = 0;
  while (T.length < A.teamMax) T.push({ id: `p9${T.length}`, idk: 'player', by: 900 + T.length, role: 'bot', since: m.time, until: m.time + 99, seq: 900 + T.length });
  ai.markAt = -1e9; ai.markThink(goal);
  assert.equal(m.focus.stats.byRole.ai, before, 'the cap holds');
  // A human in the chair: no marks from the AI.
  T.length = 0; m.teams[0].commander = 77; ai.markAt = -1e9; ai.markThink(goal);
  assert.equal(m.focus.stats.byRole.ai, before, 'a person holds the seat');
});

test('AI-only match: the AI commanders mark (counted apart from bots) and nothing is refused', () => {
  const m = new Match({ seed: 8, soldiers: 5 }); // a seed whose AI commanders launch waves inside the 10 minutes (was 5 before the Track R perk draft shifted the seeded match; 2 marked the most of seeds 1-8 then; 8 does since the profession extras)
  run(m, 600);
  const f = m.focus.stats;
  assert.ok(f.byRole.ai > 0, `AI commander marks ${f.byRole.ai}`);
  assert.ok(f.botMarks > 0, 'bots still mark');
  assert.equal(f.refused, 0);
  const per = m.teams.map((t) => t.ai.stats.marks);
  assert.equal(per.reduce((a, b) => a + b, 0), f.byRole.ai);
  for (const n of per) assert.ok(n <= Math.ceil(600 / FOCUS.ai.cooldown) + 1, `marks ${n}`);
});

test('commander view: the commander marks an enemy soldier or structure through the same message', () => {
  const x = setup();
  const s = enemyStructures(x.m)[0];
  x.mark(x.A, `s${s.id}`);
  x.mark(x.A, `p${x.D.p.id}`); // one mark per marker: this replaces the structure mark
  const mine = x.m.focus.marksOf(0).filter((k) => k.by === x.A.p.id);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].role, 'commander');
  assert.equal(mine[0].id, `p${x.D.p.id}`);
  x.mark(x.A, null);
  assert.equal(x.m.focus.marksOf(0).filter((k) => k.by === x.A.p.id).length, 0, 'clearing works for the commander');
  x.mark(x.A, `p${x.B.p.id}`); // a teammate
  assert.ok(errs(x.A).length > 0, 'a friendly is refused');
});

test('client: pickNearest, the commander hint, and the locker key', () => {
  const c = [{ id: 'p1', x: 100, y: 100 }, { id: 'a2', x: 110, y: 100 }];
  assert.equal(pickNearest(c, 108, 100), 'a2');
  assert.equal(pickNearest(c, 300, 300), null);
  assert.equal(pickNearest([{ id: 'x', x: 0, y: 0, r: 60 }], 50, 0), 'x', 'a big radius widens the pick');
  assert.equal(markIntent({ hostile: () => true, hint: 'Point at an enemy.' }).error, 'Point at an enemy.');
  assert.deepEqual(markIntent({ aim: 's4', hostile: () => true, hint: 'x' }), { msg: { t: 'mark', id: 's4' } });
  const lk = KEYS.filter((k) => k.id === 'locker');
  assert.equal(lk.length, 1);
  assert.equal(lk[0].def[0], 'Alt+KeyL');
  const all = KEYS.flatMap((k) => k.def).filter(Boolean);
  assert.equal(all.filter((d) => d === lk[0].def[0]).length, 1, 'the locker key is unique among defaults');
});
