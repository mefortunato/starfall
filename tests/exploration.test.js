// Exploration (U.4, DESIGN §17.13): the per-team discovered set, the filter (undiscovered locations are absent from the
// welcome, the snapshots and the events), discovery events, reconnects, solo fog, and the AI obeying the same knowledge.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { VISION } from '../shared/game/vision-data.js';
import { exploreGrid, cellOf, cellCentre, cellsInCircle, encodeCells, decodeCells, locKey } from '../shared/game/vision.js';
import { intelOf } from '../shared/game/ai-vision.js';
import { nestSites } from '../shared/game/bots.js';

const run = (m, s) => { for (let i = 0; i < Math.round(s * 20) && !m.over; i++) m.tick(0.05); };

function duel(settings = {}) {
  const m = new Match({ seed: 5, soldiers: 0, settings: { opening: false, ...settings } });
  const got = [[], []], c = [];
  for (const team of [0, 1]) {
    c[team] = m.addClient((msg) => got[team].push(msg));
    m.message(c[team], { t: 'join', deploy: true, name: `T${team}`, team, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  }
  run(m, MATCH.firstSpawnTime + 0.5);
  const p = c.map((x) => x.player);
  const put = (q, { x, z }) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z); };
  return { m, c, p, got, put };
}

test('grid helpers: cells, circles, hex round trip', () => {
  const g = exploreGrid(520, 30);
  assert.equal(g.n, 35);
  const c = cellOf(g, 0, 0);
  const [x, z] = cellCentre(g, c);
  assert.equal(cellOf(g, x, z), c);
  assert.equal(cellOf(g, 9999, 0), -1);
  const cells = cellsInCircle(g, 0, 0, 100);
  assert.ok(cells.length > 20 && cells.every((k) => Math.hypot(...cellCentre(g, k)) <= 100 + 1e-6));
  assert.deepEqual(decodeCells(encodeCells(cells, g), g).sort((a, b) => a - b), [...cells].sort((a, b) => a - b));
  assert.equal(locKey('camp', 'c1'), 'camp:c1');
});

test('start: the team knows its own base area only; the welcome carries no undiscovered location rows', () => {
  const { m, p } = duel();
  const mine = m.vision.discovered(0), theirs = m.vision.discovered(1);
  assert.ok(mine.length > 0 && mine.length < m.vision.locations().length / 2, `own base area only: ${mine.length}`);
  const enemyHalf = m.vision.locations().filter((l) => !m.vision.knows(0, l.kind, l.id));
  assert.ok(enemyHalf.length > 10);
  const w = m.welcome(p[0]);
  const full = new Match({ seed: 5, soldiers: 0, settings: { opening: false, vision: false } });
  const fw = full.welcome({ team: 0, id: 1, role: 'soldier', pos: { x: 0, y: 0, z: 0 } });
  assert.ok(fw.sys.camps.camps.length > (w.sys.camps?.camps?.length ?? 0), 'the full map has camps the team has not found');
  for (const r of w.sys.camps?.camps ?? []) assert.ok(m.vision.knows(0, 'camp', r.id));
  for (const n of w.sys.aliens?.nests ?? []) assert.ok(m.vision.knows(0, 'nest', n.id));
  for (const f of w.sys.fields?.f ?? []) assert.ok(m.vision.knows(0, 'field', f.n));
  for (const s of w.sys.gathering?.seams ?? []) assert.ok(m.vision.knows(0, 'seam', s.id));
  assert.ok(fw.sys.fields.f.length > (w.sys.fields?.f?.length ?? 0));
  assert.ok(fw.sys.gathering.seams.length > (w.sys.gathering?.seams?.length ?? 0));
  // Nothing of the hidden rows anywhere in the serialized welcome.
  const text = JSON.stringify(w);
  for (const l of enemyHalf.filter((q) => q.kind === 'camp' || q.kind === 'seam')) assert.ok(!text.includes(`"${l.id}"`), `${l.key} leaked`);
  assert.deepEqual(new Set(w.sys.vision.disc.loc), new Set(mine));
  assert.ok(!theirs.every((k) => mine.includes(k)));
});

test('discovery: walking up to a camp sends a disc event with its row; it then stays as a static remembered row', () => {
  const { m, p, got, put } = duel();
  const camp = m.camps.list().find((c) => !m.vision.knows(0, 'camp', c.id));
  assert.ok(camp);
  assert.ok(!got[0].some((g) => g.t === 'camp' && g.id === camp.id));
  got[0].length = 0;
  put(p[0], { x: camp.x + 20, z: camp.z });
  run(m, 0.6);
  const ev = got[0].find((g) => g.t === 'disc' && g.loc?.includes(locKey('camp', camp.id)));
  assert.ok(ev, 'a disc event');
  const row = ev.sys.camps.camps.find((r) => r.id === camp.id);
  assert.ok(row && row.n !== undefined, 'seen now: the live row');
  assert.ok(ev.cells?.length > 0, 'and the explored cells');
  assert.ok(JSON.stringify(ev).length < 1500, `small event: ${JSON.stringify(ev).length}`);
  // Out of vision again: a reconnect's welcome holds the static mark only, the live state waits.
  put(p[0], { x: -camp.x, z: -camp.z });
  run(m, 0.6);
  assert.ok(m.vision.knows(0, 'camp', camp.id));
  const w = m.welcome(p[0]);
  const stat = w.sys.camps.camps.find((r) => r.id === camp.id);
  assert.ok(stat && stat.n === undefined && stat.a === undefined, 'no alive or cleared state of a remembered camp');
  assert.ok(w.sys.vision.disc.loc.includes(locKey('camp', camp.id)));
  const g = exploreGrid(m.map.radius);
  assert.ok(decodeCells(w.sys.vision.disc.cells, g).includes(cellOf(g, camp.x, camp.z)), 'the explored cells survive a reconnect');
  // The enemy never heard of any of it.
  assert.ok(!got[1].some((q) => q.t === 'disc' && q.loc?.includes(locKey('camp', camp.id))));
});

test('filter: news of an undiscovered camp, nest, field or seam never reaches the team; news of a remembered one waits', () => {
  const { m, p, got, put } = duel();
  const camp = m.camps.list().find((c) => !m.vision.knows(0, 'camp', c.id));
  m.broadcast({ t: 'camp', id: camp.id, n: 3, a: 2, b: 0, r: null });
  assert.ok(!got[0].some((g) => g.t === 'camp'), 'undiscovered: dropped');
  const nest = m.map.nests.find((n) => !m.vision.knows(0, 'nest', n.id));
  m.broadcast({ t: 'nest', id: nest.id, alive: false, regrowAt: 5 });
  assert.ok(!got[0].some((g) => g.t === 'nest'));
  const fld = m.map.fields.find((f) => !m.vision.knows(0, 'field', f.n));
  m.broadcast({ t: 'fld', k: 'flip', f: fld.n, o: 1, from: -1, n: 2 });
  m.broadcast({ t: 'fld', k: 'open', f: [fld.n], left: 30, w: 'x' });
  assert.ok(!got[0].some((g) => g.t === 'fld'));
  const i = m.gathering.seams.findIndex((s) => !m.vision.knows(0, 'seam', s.id));
  m.broadcast({ t: 'ore', k: 'stock', s: [[i, 5]] });
  assert.ok(!got[0].some((g) => g.t === 'ore' && g.s?.some((r) => r[0] === i)));
  // Snapshots never carry field windows of fields the team has not found.
  run(m, 1);
  for (const sn of got[0].filter((g) => g.t === 'snap')) for (const r of sn.sys?.fields?.w ?? []) assert.ok(m.vision.knows(0, 'field', r[0]));
  // Found, then out of vision: the news is deferred until the place is seen again.
  put(p[0], { x: camp.x + 10, z: camp.z });
  run(m, 0.6);
  put(p[0], { x: -camp.x, z: -camp.z });
  run(m, 0.6);
  got[0].length = 0;
  m.broadcast({ t: 'camp', id: camp.id, n: 3, a: 1, b: 0, r: null });
  assert.ok(!got[0].some((g) => g.t === 'camp'), 'deferred');
  put(p[0], { x: camp.x + 10, z: camp.z });
  run(m, 0.6);
  assert.ok(got[0].some((g) => g.t === 'camp' && g.id === camp.id && g.a === 1), 'told when seen');
});

test('the commander team sees only the base area too; the stronghold is a discovery', () => {
  const { m, p, got, put } = duel();
  const strong = m.teams[1].stronghold;
  assert.ok(!m.welcome(p[0]).structures.some((s) => s.id === strong.id));
  assert.equal(intelOf(m, 0).enemyBase(), null);
  assert.ok(intelOf(m, 0).searchPoint(), 'the team has a place to search');
  put(p[0], { x: strong.x + 70, z: strong.z });
  run(m, 0.6);
  assert.ok(got[0].some((g) => g.t === 'sadd' && g.s.id === strong.id));
  assert.equal(intelOf(m, 0).enemyBase()?.id, strong.id);
  assert.equal(intelOf(m, 0).searchPoint(), null);
});

test('bots and the AI commander plan only against discovered locations', () => {
  const m = new Match({ seed: 5, soldiers: 4 });
  run(m, 2);
  const s0 = nestSites(m, 0), all = nestSites(m);
  assert.ok(s0.length < all.length, 'the team-0 view of nests is smaller than the map');
  for (const n of s0) assert.ok(m.vision.knows(0, 'nest', n.id));
  const ai = m.teams[0].ai;
  if (ai) assert.equal(ai.pickTarget(), null, 'no discovered enemy structure: no wave target');
  // Run a while: the bots explore and the discovered set only grows.
  const before = m.vision.discovered(0).length;
  run(m, 120);
  assert.ok(m.vision.discovered(0).length >= before);
  assert.ok(m.vision.stats.disc.found >= before);
});

test('solo fog: the sandbox default has the fog on; one flag turns it off and then everything is known', () => {
  assert.equal(VISION.sandbox, true);
  const solo = new Match({ seed: 5, soldiers: 2, settings: { sandbox: true } });
  assert.equal(solo.vision.on, true);
  assert.equal(solo.vision.discoverOn, true);
  const off = new Match({ seed: 5, soldiers: 2, settings: { sandbox: true, vision: false } });
  assert.equal(off.vision.discoverOn, false);
  assert.equal(off.vision.knows(0, 'camp', off.camps.list()[0].id), true);
  const got = [];
  const c = solo.addClient((x) => got.push(x));
  solo.message(c, { t: 'join', name: 'Solo', team: 0, role: 'soldier' });
  const w = got.find((x) => x.t === 'welcome');
  assert.ok(w.sys.vision.disc, 'the in-page match filters its welcome too');
  assert.ok(w.sys.camps === undefined || w.sys.camps.camps.length < solo.camps.list().length);
});
