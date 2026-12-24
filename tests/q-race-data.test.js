// Track Q.4: the race looks are data-consistent, and the seeded pick is stable and varied.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Q_RACE_LOOK, Q_HELMS, Q_ACCENT, pickLook, hashSeed } from '../client/src/q-race-data.js';
import { Q_HAIR } from '../client/src/q-character-data.js';
import { SOLDIER_LOOKS, PAINT } from '../client/src/soldier-data.js';
import { RACE_IDS } from '../shared/races.js';

test('every race has a look whose skins, hair and helms exist', () => {
  for (const id of RACE_IDS) {
    const R = Q_RACE_LOOK[id], S = SOLDIER_LOOKS[id];
    assert.ok(R && S, id);
    for (const [h] of R.helm) assert.ok(Q_HELMS[h], `${id} helm ${h}`);
    for (const g of ['male', 'female']) {
      for (const [sk] of R.skins) assert.ok(S[g].skins[sk], `${id} ${g} skin ${sk}`);
      for (const [h] of R.hair[g]) assert.ok(Q_HAIR.includes(h), `${id} hair ${h}`);
    }
    assert.ok(R.hairTints.length >= 3);
  }
  for (const f of Object.keys(PAINT)) assert.ok(Q_ACCENT[f], f);
});

test('pickLook is deterministic per player id and varies between ids', () => {
  for (const id of RACE_IDS) {
    const a = pickLook(id, 42), b = pickLook(id, 42);
    assert.deepEqual(a, b);
    assert.equal(a.race, id);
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

test('preloading covers every head texture a soldier can be given, and each file exists', async () => {
  const { headTextures } = await import('../client/src/q-character.js');
  const { SOLDIER_LOOKS } = await import('../client/src/soldier-data.js');
  const { existsSync } = await import('node:fs');
  const list = new Set(headTextures());
  for (const t of list) assert.ok(existsSync(new URL(`../client/public/models/soldier/${t}.webp`, import.meta.url)), t);
  for (const race of Object.keys(SOLDIER_LOOKS)) for (let i = 0; i < 60; i++) {
    const L = pickLook(race, `seed${i}`);
    assert.ok(list.has(`skin-${SOLDIER_LOOKS[race][L.body].skins[L.skin]}`));
    assert.ok(!L.hair || L.hair === 'none' || list.has(`hair-${L.hair}`), L.hair);
  }
});
