// match.placementContext(team) must be re-readable: one ctx serves many canPlace calls (CommanderAI.place() tries up to 40 spots
// with one ctx). It used to hand out a one-shot Map iterator, so only the first canPlace saw the structures.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { canPlace, inTerritory } from '../shared/game/rules.js';
import { STRUCTURES, footprintCircles } from '../shared/game/data.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

/** Do two structures' footprints overlap (the gap canPlace keeps, walls may touch walls)? */
function overlaps(a, b) {
  const gap = STRUCTURES[a.type].wall && STRUCTURES[b.type].wall ? 0 : 1;
  for (const p of footprintCircles(a.type, a.x, a.z, a.rot)) {
    for (const q of footprintCircles(b.type, b.x, b.z, b.rot)) {
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < (p.r + q.r + gap - 0.01) ** 2) return true;
    }
  }
  return false;
}

test('placementContext: structures can be read many times', () => {
  const m = new Match({ seed: 5, soldiers: 1 });
  const ctx = m.placementContext(0);
  assert.equal([...ctx.structures].length, m.structures.size);
  assert.equal([...ctx.structures].length, m.structures.size, 'a second read still sees every structure');
  const spread = { ...ctx, flux: 1e9 };
  assert.equal([...spread.structures].length, m.structures.size, 'a spread copy is re-readable too');
});

test('placementContext: the 2nd+ canPlace on one ctx still rejects collisions and out-of-territory spots', () => {
  const m = new Match({ seed: 5, soldiers: 1 });
  const base = m.teams[0].stronghold;
  const ctx = { ...m.placementContext(0), flux: 1e9 };
  for (let k = 0; k < 5; k++) {
    const onTop = canPlace(ctx, 0, 'sentry', base.x, base.z, 0);
    assert.equal(onTop.ok, false, `try ${k + 1}: on top of the stronghold`);
    const far = canPlace(ctx, 0, 'sentry', -base.x, -base.z, 0);
    assert.equal(far.ok, false, `try ${k + 1}: the enemy side`);
    assert.equal(far.reason, 'Outside your territory');
  }
  // A placed structure blocks its own spot for every later call on a fresh ctx, and repeated calls on it.
  let spot = null;
  for (let r = 20; r < 40 && !spot; r += 2) for (let a = 0; a < 6.28 && !spot; a += 0.3) {
    const res = canPlace(ctx, 0, 'sentry', base.x + Math.sin(a) * r, base.z + Math.cos(a) * r, 0);
    if (res.ok) spot = res;
  }
  assert.ok(spot, 'found a free spot');
  m.teams[0].flux = 1e5;
  const built = m.build(0, 'sentry', spot.x, spot.z, 0);
  assert.notEqual(typeof built, 'string', `built: ${built}`);
  const ctx2 = { ...m.placementContext(0), flux: 1e9 };
  for (let k = 0; k < 3; k++) assert.equal(canPlace(ctx2, 0, 'sentry', spot.x, spot.z, 0).reason, 'Blocked by a structure', `try ${k + 1}`);
});

test('CommanderAI.place(): finds spots past its first try, and every spot it offers is valid on a fresh ctx', () => {
  const m = new Match({ seed: 7, soldiers: 2 });
  run(m, 240);
  // With the one-shot iterator only the first random try could pass (later ones saw no territory), so these came back null.
  const mustFind = new Set(['sentry', 'armory', 'wall']);
  for (const t of m.teams) {
    const ai = t.ai;
    assert.ok(ai?.base, `team ${t.id} has an AI commander`);
    t.flux = 1e5; // place() sees the team's real flux; its caller checks the cost first
    for (const type of ['sentry', 'cannon', 'pylon', 'armory', 'beacon', 'wall', 'extractor']) {
      for (let k = 0; k < 4; k++) {
        const s = ai.place(type);
        if (mustFind.has(type)) assert.ok(s, `team ${t.id} found no spot for ${type} (try ${k + 1})`);
        if (!s) continue;
        const res = canPlace({ ...m.placementContext(t.id), flux: 1e9, tech: new Set(Object.keys(STRUCTURES)) }, t.id, type, s.x, s.z, s.rot);
        assert.ok(res.ok, `team ${t.id} ${type} try ${k + 1}: ${res.reason}`);
      }
    }
  }
});

test('CommanderAI over a whole match never places overlapping structures or outside territory', () => {
  const m = new Match({ seed: 11, soldiers: 2 });
  const placed = [];
  const build = m.build.bind(m);
  m.build = (team, type, x, z, rot) => {
    const before = [...m.structures.values()];
    const r = build(team, type, x, z, rot);
    if (typeof r !== 'string') placed.push({ s: r, before });
    return r;
  };
  run(m, 900);
  assert.ok(placed.length >= 6, `the AIs built (${placed.length})`);
  for (const { s, before } of placed) {
    for (const o of before) assert.ok(!overlaps(s, o), `${s.type} #${s.id} overlaps ${o.type} #${o.id}`);
    const def = STRUCTURES[s.type];
    const free = def.onWell || def.depot || m.fieldPads?.on?.(s);
    if (!free) assert.ok(inTerritory(before, s.team, s.x, s.z), `${s.type} #${s.id} outside territory`);
  }
});
