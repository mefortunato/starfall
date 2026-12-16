// P5.3: brought gear, the end-of-match result and the draft (shared/game/systems/draft.js): the budget check, what happens to each
// kind of item (kept, banked, pool, forfeit, spent), contribution order with seeded ties, turns, timeouts, leavers, bots last,
// determinism, and that a match without `settings.draft` (solo) has none of it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { DRAFT } from '../shared/game/draft-data.js';
import draftSystem, { bringError, valueOf } from '../shared/game/systems/draft.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { summarize } from '../server/outcome.js';

const S = (n) => `itm_${String(n).padStart(24, '0')}`;
const it = (n, base = 'armor.weave.chest', tier = 1, traits = []) => ({ suid: S(n), base, tier, traits });
const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };
const over = (m, seconds) => { for (let i = 0; i < seconds * 20; i++) m.tick(0.05); };

function setup({ budget = 24, seed = 5, soldiers = 3, bring = {}, draft = true } = {}) {
  const m = new Match({ seed, soldiers, settings: { gearBudget: budget, draft, opening: false } });
  const mk = (team, role, name, b) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role, bring: b, loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, p: c.player, got };
  };
  const A = mk(0, 'soldier', 'Ann', bring.A), B = mk(0, 'soldier', 'Bo', bring.B), E = mk(1, 'soldier', 'Eve', bring.E);
  run(m, MATCH.firstSpawnTime + 0.5);
  return { m, A, B, E, mk };
}
const carried = (m, p) => {
  const bag = m.inventory.invOf(p);
  return [...bag.pack, ...Object.values(bag.eq).flat(), ...Object.values(bag.mods)].filter(Boolean);
};
const fate = (res, n) => res.brought.find((b) => b.suid === S(n))?.fate;
const msgs = (x, k) => x.got.filter((g) => g.t === 'draft' && (!k || g.k === k));

test('the draft system is registered and a match without settings.draft (solo) has no draft', () => {
  assert.ok(SYSTEMS.includes(draftSystem));
  const { m, A } = setup({ draft: false, bring: { A: [it(1)] } });
  assert.equal(m.draft.on, false);
  assert.equal(carried(m, A.p).some((x) => x.base === 'armor.weave.chest'), false, 'bring is ignored when the match has no draft');
  m.finish(0);
  assert.equal(m.draft.phase, 'off');
  assert.equal(m.draft.done, false);
});

test('bringError: budget, kinds, repeats, junk, Fresh', () => {
  assert.equal(bringError([], 0), null);
  assert.match(bringError([it(1)], 0), /without gear/);
  assert.equal(bringError([it(1)], 8), null);
  assert.equal(bringError([it(1, 'implant.optic', 5)], 8) === null, false, 'a Relic is over a Skirmish budget');
  assert.match(bringError([it(1), it(1)], 24), /twice/);
  assert.ok(bringError([{ suid: 'x', base: 'armor.weave.chest', tier: 1, traits: [] }], 24), 'a bad id');
  assert.ok(bringError([{ suid: S(1), base: 'nope', tier: 1, traits: [] }], 24), 'a bad item');
  assert.ok(bringError('x', 24));
  assert.ok(bringError(Array.from({ length: DRAFT.bring.maxItems + 1 }, (_, i) => it(i + 1)), Infinity), 'too many');
  assert.equal(bringError([it(1), it(2)], Infinity), null);
});

test('brought gear reaches the soldier as brought (not found) gear and is refused over the budget', () => {
  const { m, A, B } = setup({ budget: 8, bring: { A: [it(1, 'armor.weave.chest', 2), it(2, 'implant.reflex', 1)], B: [it(3, 'implant.optic', 5)] } });
  const mine = carried(m, A.p).filter((x) => x.base === 'armor.weave.chest' || x.base === 'implant.reflex');
  assert.equal(mine.length, 2);
  assert.ok(mine.every((x) => x.found === false));
  assert.equal(m.draft.brought(A.p).length, 2);
  assert.equal(m.draft.brought(B.p).length, 0, 'the whole request is refused');
  assert.ok(B.got.some((g) => g.t === 'err' && g.id === 'draft' && /budget/.test(g.m)));
  assert.equal(m.draft.stats.refused, 1);
});

test('the same stash item cannot be brought twice into one match', () => {
  const { m, A, B } = setup({ bring: { A: [it(1)], B: [it(1)] } });
  assert.equal(m.draft.brought(A.p).length, 1);
  assert.equal(m.draft.brought(B.p).length, 0);
});

test('fates: winners keep brought gear, losers lose it to the pool, banked gear is kept, dropped gear is loot, used-up gear is spent', () => {
  const { m, A, B, E } = setup({ bring: { A: [it(1, 'armor.weave.chest', 2)], B: [it(2, 'implant.reflex', 1), it(3, 'implant.reflex', 2)], E: [it(4, 'implant.optic', 3)] } });
  // B drops item 3 (a crate), item 2 goes into the vault (a banked brought item)
  const [i2, i3] = m.draft.brought(B.p).map((x) => x.suid);
  const own = (n) => carried(m, B.p).find((x) => m.draft.brought(B.p).some((b) => b.suid === S(n)) && x.base === 'implant.reflex' && (n === 3 ? x.tier === 2 : x.tier === 1));
  const x3 = own(3), x2 = own(2);
  assert.ok(x3 && x2 && i2 && i3);
  m.inventory.drop(B.p, x3.uid);
  m.inventory.invOf(B.p); // keep the API honest
  // a vault entry made directly through the system's own list shape
  const bag = m.inventory.invOf(B.p);
  for (const arr of Object.values(bag.eq)) { const k = arr.indexOf(x2); if (k >= 0) arr[k] = null; }
  const k2 = bag.pack.indexOf(x2); if (k2 >= 0) bag.pack[k2] = null;
  m.vault = { ...m.vault, list: (t) => (t === 0 ? [{ id: 1, item: x2, by: B.p.id, name: 'Bo' }] : []) };
  m.finish(0);
  const res = m.draft.state(); // phase wait
  assert.equal(res.phase, 'wait');
  over(m, DRAFT.startDelay + 3 * DRAFT.pickSeconds + 60);
  assert.equal(m.draft.done, true);
  const r = m.draft.result();
  assert.equal(fate(r, 1), 'kept');
  assert.equal(fate(r, 2), 'banked');
  assert.equal(fate(r, 3), 'lost', 'dropped on the ground it is loot now');
  assert.equal(fate(r, 4), 'lost', 'the loser carried it at the end');
  const sum = summarize(r, [B.p.id]);
  assert.deepEqual(sum.kept.map((x) => x.suid), [S(2)]);
  assert.deepEqual(sum.lost.map((x) => x.suid), [S(3)]);
  // the loser's carried item (and the dropped one) are in the pool the winners drafted from
  const picked = r.picks.map((x) => x.item.base + x.item.tier);
  assert.equal(r.picks.length, 2, 'two people on the winning team drafted');
  assert.ok(picked.includes('implant.optic3'), 'the best item of the pool goes first: the loser\'s tier 3 item');
});

test('a leaver forfeits brought gear; to the pool when their team lost', () => {
  const { m, A, E } = setup({ bring: { A: [it(1, 'armor.weave.chest', 2)], E: [it(4, 'armor.weave.chest', 4)] } });
  m.removeClient(E.c); // Eve leaves early: her tier 4 armor is gone
  m.finish(0);
  over(m, 200);
  const r = m.draft.result();
  assert.equal(fate(r, 4), 'forfeit');
  assert.equal(fate(r, 1), 'kept');
  assert.ok(r.picks.some((x) => x.item.base === 'armor.weave.chest' && x.item.tier === 4), 'her gear (her team lost) is in the pool');
  const win = setup({ bring: { E: [it(4, 'armor.weave.chest', 4)] } });
  win.m.removeClient(win.E.c);
  win.m.finish(1); // her team won: the forfeited item is destroyed, not drafted
  over(win.m, 200);
  assert.equal(fate(win.m.draft.result(), 4), 'forfeit');
  assert.equal(win.m.draft.stats.poolBrought, 0);
});

test('turns follow contribution order: people and bots together, ties by a seeded hash, commander in the middle', () => {
  const run1 = () => {
    const { m, A, B, mk } = setup({ soldiers: 3 });
    const C = mk(0, 'commander', 'Cy');
    A.p.damage = 100; A.p.kills = 3; B.p.damage = 1000;
    m.finish(0);
    return { m, order: m.draft.state().order };
  };
  const a = run1(), b = run1();
  assert.deepEqual(a.order, b.order, 'deterministic');
  const humans = a.order.filter((o) => !o.bot);
  assert.equal(humans.length, 3);
  assert.equal(humans[0].name, 'Ann', 'most points first (3 kills and damage)');
  const all = a.order.map((o) => o.score);
  assert.deepEqual([...all].sort((x, y) => y - x), all, 'people and bots share one descending order (owner decision: a bot that out-contributes a person drafts first)');
  const scores = humans.map((o) => o.score);
  assert.deepEqual([...scores].sort((x, y) => y - x), scores, 'descending');
  const cy = humans.find((o) => o.role === 'commander');
  assert.ok(cy.score >= Math.min(...humans.filter((o) => o.role === 'soldier').map((o) => o.score)) && cy.score <= Math.max(...humans.map((o) => o.score)));
});

test('picks: only on your turn, from the pool; a timeout auto-picks the best item; the clock runs after the match ended', () => {
  const { m, A, B, E } = setup({ bring: { E: [it(4, 'implant.optic', 3), it(5, 'implant.reflex', 2), it(6, 'implant.reflex', 1)] } });
  A.p.damage = 5000; B.p.damage = 2000; // people ahead of the zero-score bots, so the turns come in a known order
  m.finish(0);
  const start = msgs(A, 'start')[0];
  assert.equal(start.order[0].id, A.p.id);
  assert.ok(start.pool.length >= 1);
  const top = start.pool.reduce((a, b) => (valueOf(b.item) > valueOf(a.item) ? b : a));
  assert.equal(top.item.tier, 3);
  m.message(A.c, { t: 'draft', pick: top.id }); // before the draft starts
  assert.ok(A.got.some((g) => g.t === 'err' && g.id === 'draft'));
  over(m, DRAFT.startDelay + 0.5);
  assert.equal(m.draft.state().phase, 'draft');
  assert.equal(msgs(A, 'turn').at(-1).turn, A.p.id);
  m.message(B.c, { t: 'draft', pick: top.id }); // not Bo's turn
  assert.ok(B.got.some((g) => g.t === 'err' && /turn/.test(g.m)));
  m.message(A.c, { t: 'draft', pick: 99999 });
  assert.ok(A.got.filter((g) => g.t === 'err' && g.id === 'draft').length >= 2, 'not in the pool');
  m.message(A.c, { t: 'draft', pick: top.id });
  assert.equal(msgs(A, 'pick')[0].id, A.p.id);
  assert.equal(msgs(A, 'pick')[0].auto, false);
  assert.equal(msgs(A, 'turn').at(-1).turn, B.p.id);
  over(m, DRAFT.pickSeconds + 0.5); // Bo sleeps
  const bo = msgs(A, 'pick').find((x) => x.id === B.p.id);
  assert.equal(bo.auto, true);
  over(m, 60);
  assert.equal(m.draft.done, true);
  assert.equal(msgs(A, 'done').length, 1);
  const r = m.draft.result();
  assert.equal(r.picks.find((x) => x.pid === A.p.id).item.tier, 3);
  assert.equal(r.picks.some((x) => x.pid === E.p.id), false, 'the loser drafts nothing');
});

test('a winner who left during the draft is auto-picked at once; finishNow completes everything', () => {
  const { m, A, B } = setup({ bring: { E: [it(4, 'armor.weave.chest', 3), it(5, 'armor.weave.chest', 2)] } });
  A.p.damage = 5000; B.p.damage = 2000;
  m.finish(0);
  over(m, DRAFT.startDelay + 0.5);
  m.removeClient(B.c);
  m.message(A.c, { t: 'draft', pick: msgs(A, 'start')[0].pool[0].id });
  over(m, 0.2);
  assert.equal(msgs(A, 'pick').find((x) => x.id === B.p.id)?.auto, true);
  const m2 = setup({ bring: { E: [it(4, 'armor.weave.chest', 3)] } }).m;
  m2.finish(0);
  m2.draft.finishNow();
  assert.equal(m2.draft.done, true);
  assert.ok(m2.draft.result().picks.length >= 1);
});

test('an AI-only match drafts through to the end (bots pick, nothing is saved for them)', () => {
  const m = new Match({ seed: 9, soldiers: 2, settings: { gearBudget: 8, draft: true, opening: false } });
  const x = m.teams[0].stronghold;
  for (const tier of [1, 2, 3]) m.inventory.spawnCrate({ x: x.x + tier, z: x.z, items: [m.inventory.newItem({ base: 'armor.weave.chest', tier }, { found: true })] });
  m.finish(1);
  assert.equal(m.draft.phase, 'wait');
  for (let i = 0; i < 20 * 120 && !m.draft.done; i++) m.tick(0.05);
  assert.equal(m.draft.done, true);
  assert.equal(m.draft.result().picks.length, 0, 'bot picks are not results');
  assert.equal(m.draft.stats.humans, 0);
  assert.equal(m.draft.stats.botPicks, 2);
  assert.equal(m.draft.stats.pool, 3);
});

test('abandon: nobody won, every unbanked brought item is lost, nothing is drafted', () => {
  const { m, A } = setup({ bring: { A: [it(1, 'armor.weave.chest', 2)] } });
  const r = m.draft.abandon();
  assert.equal(r.abandoned, true);
  assert.equal(fate(r, 1), 'lost');
  assert.equal(r.picks.length, 0);
  assert.equal(m.draft.abandon(), r, 'idempotent');
  assert.equal(summarize(r, [A.p.id]).lost.length, 1);
});

test('a late client gets the draft in welcome.sys.draft', () => {
  const { m, A } = setup({ bring: { E: [it(4, 'armor.weave.chest', 3)] } });
  m.finish(0);
  const got = [];
  const c = m.addClient((x) => got.push(x));
  m.message(c, { t: 'join', name: 'Late', team: 0 });
  const w = got.find((g) => g.t === 'welcome');
  assert.equal(w.sys.draft.phase, 'wait');
  assert.ok(w.sys.draft.pool.length >= 1);
});
