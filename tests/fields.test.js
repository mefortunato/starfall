// Control Field capture windows (P3.2, DESIGN §8.2): schedule and announcements, capture speed by soldiers in the zone,
// contesting, the extension, flips (more than once in a window), the holder's defence, wire data, and the bots' answer.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, TEAMS } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import fields from '../shared/game/systems/fields.js';
import { WINDOWS as W, FIELDS as F } from '../shared/game/fields-data.js';
import { FIELD_AI as A } from '../shared/game/bots-roles-data.js';
import { planFields, holdSpot, answerable, fieldFree } from '../shared/game/bot-fields.js';

const flips = [];
const probe = () => ({ id: 'probe', onFieldFlip(field, from, to) { flips.push({ n: field.n, from, to }); } });

/** Humans only (no bots), the fields system alone: `a` soldiers on team 0, `b` on team 1, all deployed and healthy. */
function setup({ a = 1, b = 1, seed = 7, fieldsSetting = undefined } = {}) {
  flips.length = 0;
  const m = new Match({ seed, soldiers: 0, systems: [fields, probe], settings: fieldsSetting === undefined ? {} : { fields: fieldsSetting } });
  const got = [];
  const humans = [[], []];
  for (const [team, n] of [[0, a], [1, b]]) {
    for (let i = 0; i < n; i++) {
      const first = got.length === 0 && humans.flat().length === 0; // only the first client's messages are kept
      const c = m.addClient((msg) => { if (first) got.push(msg); });
      m.message(c, { t: 'join', deploy: true, name: `T${team}${i}`, race: 'terran', team, role: 'soldier' });
      humans[team].push(c.player);
    }
  }
  const step = (dt = 0.05) => { m.tick(dt); for (const p of humans.flat()) if (p.alive) p.hp = p.maxHp; };
  const run = (s) => { for (let i = 0; i < Math.round(s * 20) && !m.over; i++) step(); };
  const until = (t) => { while (m.time < t - 1e-9 && !m.over) step(); };
  run(MATCH.firstSpawnTime + 0.5);
  for (const p of humans.flat()) assert.ok(p.alive);
  const put = (p, fi, dx = 0, dz = 0) => { const f = m.map.fields[fi]; p.pos.x = f.x + dx; p.pos.z = f.z + dz; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z); };
  const park = (p) => { const b = m.map.bases[p.team]; p.pos.x = b.x + 12; p.pos.z = b.z; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z); };
  for (const p of humans.flat()) park(p);
  const msgs = (k) => got.filter((g) => g.t === 'fld' && (!k || g.k === k));
  return { m, got, humans, step, run, until, put, park, msgs, fl: () => m.fields };
}

test('the data: the opening window at 3:00 for 90 s, then a field window every 3 minutes, announced 30 s ahead', () => {
  assert.equal(W.openingAt, 180);
  assert.equal(W.openingSeconds, 90);
  assert.equal(W.every, 180);
  assert.equal(W.announce, 30);
  assert.equal(W.seconds, 90);
  assert.equal(W.extendMax, 30);
  assert.deepEqual(W.captureSeconds, [40, 28, 22]);
  assert.equal(F.zoneRadius, 20);
});

test('the system is registered, and a match can leave fields out', () => {
  assert.ok(SYSTEMS.includes(fields));
  const off = setup({ fieldsSetting: false });
  assert.deepEqual(off.fl().list(), []);
  assert.equal(off.fl().owned(0), 0);
  off.until(200);
  assert.equal(off.msgs().length, 0);
  assert.equal(off.fl().botGoal({}), null);
  assert.equal(off.m.systems.find((s) => s.id === 'fields').snapshot(), undefined);
  const three = setup({ fieldsSetting: 3 });
  assert.equal(three.fl().list().length, 3);
});

test('towers are solid, indestructible map fixtures (colliders, no structures)', () => {
  const { m } = setup();
  const solids = new Set();
  for (const list of m.colliders.grid.values()) for (const c of list) if (String(c.owner).startsWith('field:')) solids.add(c);
  assert.equal(solids.size, m.map.fields.length);
  for (const c of solids) {
    const f = m.map.fields[Number(c.owner.slice(6))];
    assert.deepEqual([c.x, c.z], [f.x, f.z]);
    assert.ok(c.top - c.y0 > F.tower.height);
  }
  assert.ok(![...m.structures.values()].some((s) => s.type?.includes('tower') && s.field !== undefined));
});

test('schedule: opening window announced at 1:30 and open 3:00-4:30 for every field, then one field every 3 minutes', () => {
  const { m, until, msgs, fl } = setup();
  const n = m.map.fields.length;
  assert.equal(fl().nextWindow().kind, 'opening');
  until(89);
  assert.equal(msgs('ann').length, 0);
  assert.ok(fl().windows().length === 0);
  until(91);
  const ann = msgs('ann')[0];
  assert.equal(ann.w, 'opening');
  assert.equal(ann.f.length, n);
  assert.ok(Math.abs(ann.in - 89.9) < 1);
  assert.ok(fl().windows().every((v) => v.win.state === 'announced'));
  until(179);
  assert.equal(msgs('open').length, 0);
  until(181);
  const op = msgs('open')[0];
  assert.deepEqual(op.f, ann.f);
  assert.equal(op.left, 90);
  assert.ok(fl().windows().every((v) => v.win.state === 'open'));
  assert.equal(msgs('next')[0].in, 180);
  until(269);
  assert.equal(fl().windows().length, n);
  until(271);
  assert.equal(fl().windows().length, 0);
  assert.equal(msgs('close').length, n);
  // Window 2: announced at 5:30 (30 s ahead), open at 6:00 for 90 s, one field.
  until(329);
  assert.equal(msgs('ann').length, 1);
  until(331);
  assert.equal(msgs('ann').length, 2);
  const a2 = msgs('ann')[1];
  assert.equal(a2.w, 'field');
  assert.equal(a2.f.length, 1);
  assert.equal(a2.dur, 90);
  assert.ok(Math.abs(a2.in - 29.9) < 1);
  until(361);
  assert.equal(fl().windows().length, 1);
  assert.equal(fl().windows()[0].win.state, 'open');
  until(451);
  assert.equal(fl().windows().length, 0);
  // Windows 3 and 4 follow every 180 s and rotate through different fields.
  until(541);
  const a3 = msgs('ann')[2];
  until(721);
  const a4 = msgs('ann')[3];
  assert.ok(a3 && a4);
  // Every second one is the centre field, equally far from both bases (WINDOWS.centreEvery, M.4); the others rotate.
  const centre = m.map.fields.find((f) => f.kind === 'centre').n;
  assert.equal(a2.f[0], centre);
  assert.notEqual(a3.f[0], centre);
  assert.equal(a4.f[0], centre);
});

test('nothing is captured outside a window', () => {
  const { m, humans, put, until, fl } = setup();
  put(humans[0][0], 0);
  until(60);
  assert.equal(fl().get(0).owner, -1);
  assert.equal(fl().get(0).prog.v, 0);
  assert.equal(fl().get(0).win, null);
  assert.equal(m.time > 59, true);
});

/** Opening window with the given soldiers in field 0's zone: seconds until it flips (null if it did not within `limit`). */
function flipTime(a, b, limit = 80) {
  const t = setup({ a, b });
  t.until(181);
  t.humans[0].slice(0, a).forEach((p, i) => t.put(p, 0, 3 + i * 2, 0));
  t.humans[1].slice(0, b).forEach((p, i) => t.put(p, 0, -3 - i * 2, 0));
  const t0 = t.m.time;
  while (t.m.time - t0 < limit && t.fl().get(0).owner === -1) t.step();
  return t.fl().get(0).owner === -1 ? null : t.m.time - t0;
}

test('capture speed: 1 soldier 40 s, 2 soldiers 28 s, 3 or more 22 s (more do not speed it up)', () => {
  const near = (v, want) => assert.ok(v !== null && Math.abs(v - want) < 1, `${v} vs ${want}`);
  near(flipTime(1, 0), 40);
  near(flipTime(2, 0), 28);
  near(flipTime(3, 0), 22);
  near(flipTime(4, 0), 22);
});

test('a flip: owner changes, the capturers are paid, messages and the onFieldFlip hook fire; the other team can take it back in the same window', () => {
  const t = setup({ a: 2, b: 1 });
  const { m, humans, put, until, fl, msgs } = t;
  until(181);
  const [a0, a1] = humans[0], [b0] = humans[1];
  const before = a0.credits;
  put(a0, 1); put(a1, 1, 4, 0);
  until(181 + 29);
  assert.equal(fl().get(1).owner, 0);
  assert.equal(fl().owned(0), 1);
  assert.equal(fl().owned(1), 0);
  assert.equal(fl().get(1).prog.v, 0);
  assert.deepEqual(flips, [{ n: 1, from: -1, to: 0 }]);
  const fm = msgs('flip')[0];
  assert.deepEqual([fm.f, fm.o, fm.from, fm.n], [1, 0, -1, 2]);
  assert.ok(a0.credits >= before + W.captureCredits - 1);
  assert.equal(fl().get(1).win.state, 'open', 'the window stays open after a flip');
  // The attackers leave; team 1 stands alone in the zone: 40 s for the field to flip back (a different team must beat the holder).
  put(a0, 1, 60, 0); put(a1, 1, 61, 0);
  put(b0, 1);
  const t1 = m.time;
  until(Math.min(t1 + 38, 270));
  assert.equal(fl().get(1).owner, 0);
  until(t1 + 41.5 > 270 ? 270 : t1 + 41.5);
  if (m.time < 270) assert.equal(fl().get(1).owner, 1);
  assert.ok(flips.length === 2 || m.time >= 270);
});

test('the holder does not need to stand in the zone, but standing alone in it undoes the attackers\' bar', () => {
  const { humans, put, until, fl, step, m } = setup({ a: 1, b: 1 });
  until(181);
  const [a0] = humans[0], [b0] = humans[1];
  put(a0, 1);
  until(181 + 29);               // the flip for a lone soldier needs 40 s: this is 72%
  const mid = fl().get(1);
  assert.equal(mid.owner, -1);
  assert.equal(mid.prog.team, 0);
  assert.ok(mid.prog.v > 0.65 && mid.prog.v < 0.8, `${mid.prog.v}`);
  // Team 1 (not the holder: nobody holds it) walks in alone after team 0 leaves: it first undoes team 0's bar.
  put(a0, 1, 70, 0);
  put(b0, 1);
  const t0 = m.time;
  while (fl().get(1).prog.team === 0 && m.time - t0 < 60) step();
  const undo = m.time - t0;
  assert.ok(undo > 0.72 * 40 / W.holderBack - 2 && undo < 0.72 * 40 / W.holderBack + 2, `undo took ${undo}`);
  assert.equal(fl().get(1).owner, -1);
  // An empty zone slowly loses progress.
  put(b0, 1, 70, 0);
  const v0 = fl().get(1).prog.v;
  run1(m, step, 10);
  assert.ok(fl().get(1).prog.v < v0 || v0 === 0);
});
function run1(m, step, s) { for (let i = 0; i < s * 20; i++) step(); }

test('the holder alone in the zone undoes an attacker\'s partial bar', () => {
  const { humans, put, until, fl, step, m } = setup({ a: 1, b: 1 });
  until(181);
  const [a0] = humans[0], [b0] = humans[1];
  put(a0, 2); until(181 + 30);             // team 0 owns field 2 ... (opening window, 40 s alone)
  until(181 + 41);
  assert.equal(fl().get(2).owner, 0);
  put(a0, 2, 70, 0);                        // the holder steps out of the zone
  put(b0, 2, 0, 5);                         // team 1 starts a bar ...
  until(m.time + 20);
  assert.equal(fl().get(2).prog.team, 1);
  const v = fl().get(2).prog.v;
  assert.ok(v > 0.4, `${v}`);
  put(b0, 2, 70, 0);                        // ... leaves; the holder walks into the empty zone and undoes it
  put(a0, 2, -4, 0);
  const t0 = m.time;
  while (fl().get(2).prog.v > 0 && m.time - t0 < 40) step();
  assert.ok(m.time - t0 < v * 40 / W.holderBack + 2, `undone in ${m.time - t0}`);
  assert.equal(fl().get(2).owner, 0, 'the holder kept it');
});

test('both teams in the zone: contested, the bar freezes; a contested window stays open up to 30 s past its end, then the bar is lost', () => {
  const { humans, put, until, fl, step, m, msgs } = setup({ a: 1, b: 1 });
  until(181);
  const [a0] = humans[0], [b0] = humans[1];
  put(a0, 0, 4, 0);
  until(181 + 20);
  const v = fl().get(0).prog.v;
  assert.ok(v > 0.4);
  put(b0, 0, -4, 0);
  step();
  until(m.time + 5);
  assert.equal(fl().get(0).contested, true);
  assert.deepEqual(fl().zone(0).counts, [1, 1]);
  assert.ok(Math.abs(fl().get(0).prog.v - v) < 1e-6, 'the bar froze');
  // The window ends at 270: still contested, so it stays open as 'extended' ...
  until(272);
  assert.equal(fl().get(0).win.state, 'extended');
  assert.equal(msgs('ext').length, 1);
  assert.equal(msgs('ext')[0].f, 0);
  // ... other fields of the opening window closed on time.
  assert.equal(fl().get(1).win, null);
  until(299);
  assert.equal(fl().get(0).win?.state, 'extended');
  until(301);
  assert.equal(fl().get(0).win, null, 'closed after 30 s');
  assert.equal(fl().get(0).owner, -1);
  assert.equal(fl().get(0).prog.v, 0, 'partial progress lost');
  assert.equal(fl().windows().length, 0);
});

test('an extended window ends as soon as the contest does', () => {
  const { humans, put, until, fl, step } = setup({ a: 1, b: 1 });
  until(181);
  const [a0] = humans[0], [b0] = humans[1];
  put(a0, 0, 4, 0); put(b0, 0, -4, 0);
  until(272);
  assert.equal(fl().get(0).win.state, 'extended');
  put(b0, 0, 90, 0);
  for (let i = 0; i < 12; i++) step();
  assert.equal(fl().get(0).win, null);
  assert.equal(fl().get(0).owner, -1);
});

test('the dead and soldiers outside the zone do not count; the zone is 20 m', () => {
  const { humans, put, until, fl, step } = setup({ a: 2, b: 0 });
  until(181);
  const [a0, a1] = humans[0];
  put(a0, 0, F.zoneRadius + 1, 0);
  put(a1, 0, F.zoneRadius - 1, 0);
  step(); until(190);
  assert.deepEqual(fl().zone(0).counts, [1, 0]);
  a1.alive = false;
  until(192);
  assert.deepEqual(fl().zone(0).counts, [0, 0]);
});

test('wire data: welcome carries the layout, owners, windows and the next one; snapshots carry only the windows', () => {
  const t = setup({ a: 1, b: 0 });
  const { m, humans, put, until, fl } = t;
  const sys = m.systems.find((s) => s.id === 'fields');
  const w = sys.welcome();
  assert.equal(w.f.length, m.map.fields.length);
  assert.deepEqual(w.o, w.f.map(() => -1));
  assert.deepEqual(w.w, []);
  assert.equal(w.nx.kind, 'opening');
  assert.equal(w.f[0].pads.length, 3);
  assert.deepEqual(Object.keys(w.f[0]).sort(), ['id', 'k', 'n', 'nm', 'pads', 'r', 's', 't', 'ty', 'x', 'z']);
  assert.equal(sys.snapshot(), undefined);
  until(100);
  const s1 = sys.snapshot();
  assert.equal(s1.w.length, m.map.fields.length);
  assert.deepEqual(s1.w[0].slice(0, 2), [0, 0]);          // announced
  assert.ok(s1.w[0][2] >= 79 && s1.w[0][2] <= 81, `left ${s1.w[0][2]}`);
  until(181);
  put(humans[0][0], 0);
  until(200);
  const s2 = sys.snapshot();
  const row = s2.w.find((r) => r[0] === 0);
  assert.equal(row[1], 1);                                   // open
  assert.ok(row[2] > 0 && row[2] <= 71);
  assert.ok(row[3] > 0 && row[3] < 100);                     // percent
  assert.equal(row[4], 0);                                   // capturing team
  assert.equal(row[5], 0);                                   // not contested
  assert.deepEqual(row.slice(6), [1, 0]);
  assert.ok(JSON.stringify(s2).length < 400, 'snapshot data stays small');
  assert.equal(sys.welcome().w.length, m.map.fields.length);
  assert.ok(fl().list().length === m.map.fields.length);
});

// ---------------------------------------------------------------- bots

const bot = (id, team, x, z, o = {}) => ({ p: { id, team, alive: true, role: 'soldier', pos: { x, z }, hp: 100, maxHp: 100, ...o.p }, role: 'attack', ...o });
const view = (n, x, z, win, owner = -1) => ({ n, x, z, radius: 20, owner, win });
const open = (seq = 1) => ({ state: 'open', openAt: 0, closeAt: 90, seq });
const ann = (inSeconds, now = 0) => ({ state: 'announced', openAt: now + inSeconds, closeAt: now + inSeconds + 90, seq: 1 });

test('bots: only windows announced within joinBefore or open are answered', () => {
  assert.equal(answerable([view(0, 0, 0, ann(A.joinBefore + 5))], 0).length, 0);
  assert.equal(answerable([view(0, 0, 0, ann(A.joinBefore - 1))], 0).length, 1);
  assert.equal(answerable([view(0, 0, 0, open())], 0).length, 1);
  assert.equal(answerable([view(0, 0, 0, null)], 0).length, 0);
});

test('bots: the nearest bots fill the quota (at least minSend), each bot answers one window, far and busy bots stay', () => {
  const members = [];
  for (let i = 0; i < 6; i++) members.push(bot(10 + i, 0, 100 + i * 20, 0));
  members.push(bot(30, 0, 5000, 0));                              // too far
  members.push(bot(31, 0, 0, 5, { role: 'defend' }));             // a base defender
  members.push(bot(32, 0, 0, 5, { trip: true }));                 // on a services trip
  members.push(bot(33, 0, 0, 5, { p: { hp: 20 } }));              // hurt
  members.push(bot(34, 0, 0, 5, { hunt: {} }));                   // hunting
  const views = [view(0, 0, 0, open())];
  const plan = planFields(members, views, 0);
  const total = members.length;
  const quota = Math.max(A.minSend, Math.round(A.share.attack * total));
  assert.equal(plan.size, Math.min(6, quota));
  assert.deepEqual([...plan.keys()].sort((a, b) => a - b), [10, 11, 12, 13, 14, 15].slice(0, Math.min(6, quota)), 'nearest first');
  for (const id of [30, 31, 32, 33, 34]) assert.ok(!plan.has(id));
  // A held field asks for a smaller defence; two windows split the share but each gets at least minSend.
  const held = planFields(members, [view(0, 0, 0, open(), 0)], 0);
  assert.equal(held.size, Math.max(A.minSend, Math.round(A.share.defend * total)));
  const two = planFields(members, [view(0, 0, 0, open()), view(1, 400, 0, open())], 0);
  assert.ok(two.size >= A.minSend * 2 && two.size <= 6);
  assert.deepEqual([...new Set(two.values())].sort(), [0, 1]);
});

test('bots: a bot already sent keeps its window (head start); roles weigh the distance', () => {
  const a = bot(1, 0, 100, 0), b = bot(2, 0, 100, 0);
  const views = [view(0, 0, 0, open()), view(1, 0, 120, open())];
  const first = planFields([a, b], views, 0);
  const again = planFields([a, b], views, 0, first);
  assert.deepEqual([...again], [...first]);
  const tank = bot(3, 0, 140, 0, { p: { prof: 'aegis' } }), plain = bot(4, 0, 125, 0);
  const one = planFields([tank, plain], [view(0, 0, 0, open())], 0);
  const take = [...one.keys()];
  assert.ok(take.includes(3) || take.includes(4));
});

test('bots hold spots spread over the zone, inside it and clear of the tower', () => {
  const f = view(0, 50, -80, open());
  const spots = [];
  for (let id = 1; id <= 12; id++) {
    const s = holdSpot(f, id);
    const d = Math.hypot(s.x - f.x, s.z - f.z);
    assert.ok(d >= A.slotRadius[0] - 1e-9 && d <= f.radius - A.stayBack + 1e-9, `${d}`);
    spots.push(s);
  }
  for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) assert.ok(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z) > 1.2, `spots ${i} ${j} clump`);
  assert.deepEqual(holdSpot(f, 5), holdSpot(f, 5));
  assert.ok(fieldFree(bot(1, 0, 0, 0)));
});

test('AI only: windows open on schedule, bots of both teams answer them and a field changes hands', () => {
  // N.6c: this test assumes a bare start (opening: false, no pre-built base); sites have their own tests in construction.test.js
  const m = new Match({ settings: { opening: false }, seed: 2, soldiers: 5, skill: 0.5, systems: SYSTEMS });
  const got = [];
  m.broadcast = ((orig) => (msg, f) => { if (msg.t === 'fld') got.push({ ...msg, at: m.time }); return orig.call(m, msg, f); })(m.broadcast);
  while (m.time < 7.5 * 60 && !m.over) m.tick(0.05);
  const st = m.fields.stats;
  assert.ok(st.opening === 1 && st.windows >= 2, JSON.stringify(st));
  assert.ok(got.some((g) => g.k === 'open' && Math.abs(g.at - 180) < 1), 'the opening window opened at 3:00');
  assert.ok(got.some((g) => g.k === 'open' && Math.abs(g.at - 360) < 1), 'a field window opened at 6:00');
  assert.ok(st.botZoneSeconds[0] > 0 && st.botZoneSeconds[1] > 0, `bots of both teams stood in a zone: ${st.botZoneSeconds}`);
  assert.ok(st.flips[0] + st.flips[1] > 0, `a field changed hands: ${st.flips}`);
  assert.ok(st.botSent[0] > 0 && st.botSent[1] > 0);
  assert.equal(m.fields.owned(0) + m.fields.owned(1) <= m.map.fields.length, true);
  assert.ok(TEAMS.length === 2);
});
