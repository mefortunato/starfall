// Track Q.4: the race looks are data-consistent, and the seeded pick is stable and varied.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Q_RACE_LOOK, Q_ARMOUR_STYLES, Q_HELMS, Q_ARMS, Q_ACCENT, pickLook, hashSeed } from '../client/src/q-race-data.js';
import { Q_ARMOUR, Q_RACE_SHAPE, Q_BODIES, Q_HAIR, Q_FACTIONS } from '../client/src/q-character-data.js';
import { RACE_IDS, RACES } from '../shared/races.js';

test('every race has a look, a body shape and an armour style that exist', () => {
  const ids = new Set(Q_ARMOUR.map((p) => p.id));
  for (const id of RACE_IDS) {
    const R = Q_RACE_LOOK[id];
    assert.ok(R, id);
    assert.ok(Q_ARMOUR_STYLES[R.style], `${id} style`);
    assert.ok(Q_ARMS[R.style], `${id} arms`);
    assert.ok(Q_RACE_SHAPE[id], `${id} shape`);
    for (const [h] of R.helm) assert.ok(Q_HELMS[h], `${id} helm ${h}`);
    for (const [sk] of R.skins) assert.ok(['light', 'dark'].includes(sk));
    for (const g of ['male', 'female']) for (const [h] of R.hair[g]) assert.ok(Q_HAIR[h], `${id} hair ${h}`);
    assert.ok(R.hairTints.length >= 3);
  }
  for (const [name, S] of Object.entries(Q_ARMOUR_STYLES)) {
    for (const id of S.skip) assert.ok(ids.has(id), `${name} skips ${id}`);
    for (const id of Object.keys(S.over)) assert.ok(ids.has(id), `${name} overrides ${id}`);
  }
  for (const f of Object.keys(Q_FACTIONS)) assert.ok(Q_ACCENT[f]);
  for (const b of Object.values(Q_BODIES)) assert.ok(b.glb && b.skin.light && b.skin.dark);
});

test('the races read differently: bulk, height of limbs, plates', () => {
  const S = Q_RACE_SHAPE;
  assert.ok(S.graven.w > S.terran.w && S.graven.clav > S.terran.clav && S.graven.neck < S.terran.neck, 'Graven is wide with a short thick neck');
  assert.ok(S.lumen.w < S.terran.w && S.lumen.neck > S.terran.neck && S.lumen.arms > S.terran.arms, 'Lumen is slender with a long neck and arms');
  assert.ok(S.kestrel.legs > S.terran.legs && S.kestrel.legs > S.lumen.legs && S.kestrel.foot > 1, 'Kestrel has the longest legs');
  const plate = (id) => Q_ARMOUR_STYLES[Q_RACE_LOOK[id].style];
  // Q.4b: Graven plates were cut by about 30% (1.16 -> 0.82): still the biggest of the plated races' bulk (3 layers, spikes, thick chest), but the
    // pauldrons no longer dominate. The Graven body is scaled up by its height, so 0.82 of its bone radius is still wider than a Terran's plate.
    const gp = plate('graven').over.pauldronL.size;
    assert.ok(gp >= 0.78 && gp <= 0.87 && plate('graven').over.pauldronL.layers >= 3);
    assert.ok(gp > plate('lumen').over.pauldronL.size && plate('lumen').over.pauldronL.size < 1 && plate('kestrel').over.pauldronL.size < plate('lumen').over.pauldronL.size);
    for (const f of plate('graven').add.filter((a) => a.kind === 'gauntlet')) assert.ok(f.size <= 0.85);
    for (const f of plate('kestrel').add.filter((a) => a.kind === 'fin')) assert.ok(f.len <= 0.32 && f.to < 0.9);;
  assert.ok(plate('kestrel').skip.length > plate('terran').skip.length, 'Kestrel wears fewer plates');
  assert.ok(Q_HELMS[Q_RACE_LOOK.kestrel.helm[0][0]].crest === 'fin', 'the Kestrel helm has a crest');
});

test('body scales stay sane: the hitbox is by race.height, so only proportions change', () => {
  for (const id of RACE_IDS) {
    for (const [k, v] of Object.entries(Q_RACE_SHAPE[id])) assert.ok(v > 0.7 && v < 1.4, `${id}.${k} ${v}`);
    assert.ok(RACES[id].height > 1.5 && RACES[id].radius > 0.3);
  }
});

test('pickLook is deterministic per player id and varies between ids', () => {
  for (const id of RACE_IDS) {
    const a = pickLook(id, 42), b = pickLook(id, 42);
    assert.deepEqual(a, b);
    assert.equal(a.race, id);
    assert.equal(a.style, Q_RACE_LOOK[id].style);
    const seen = new Set();
    for (let i = 0; i < 60; i++) { const l = pickLook(id, i); seen.add(`${l.body}|${l.skin}|${l.hair}|${l.helm}|${l.hairTint}`); assert.equal(l.open, Q_HELMS[l.helm].open); }
    assert.ok(seen.size >= (id === 'graven' ? 4 : 10), `${id} variety ${seen.size}`);
  }
  assert.notEqual(hashSeed('a'), hashSeed('b'));
  assert.equal(hashSeed(7), hashSeed('7'));
});

test('both bodies and open and closed helms occur for every race, in about the stated shares', () => {
  for (const id of RACE_IDS) {
    let female = 0, open = 0; const N = 400;
    for (let i = 0; i < N; i++) { const l = pickLook(id, `bot${i}`); if (l.body === 'female') female++; if (l.open) open++; }
    assert.ok(Math.abs(female / N - Q_RACE_LOOK[id].female) < 0.1, `${id} female ${female / N}`);
    assert.ok(open > 0, `${id} has open helms`);
  }
});

test('picker choices force the body and helm of your own soldier', () => {
  for (const id of RACE_IDS) for (let i = 0; i < 20; i++) {
    assert.equal(pickLook(id, i, { body: 'female' }).body, 'female');
    assert.equal(pickLook(id, i, { body: 'male' }).body, 'male');
    assert.equal(pickLook(id, i, { helm: 'open' }).open, true);
    assert.equal(pickLook(id, i, { helm: 'closed' }).open, false, `${id} closed helm exists`);
    assert.equal(pickLook(id, i, { body: 'auto', helm: 'auto' }).helm, pickLook(id, i).helm);
  }
});
