// Q.4b: the look a player chose reaches everyone; the match validates it; bots keep the seeded pick.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { LOOK_BODIES, LOOK_HELMS, cleanLook } from '../shared/game/look-data.js';
import { Q_RACE_LOOK, Q_HELMS, pickLook, joinLook, lookPrefs } from '../client/src/q-race-data.js';
import { RACE_IDS } from '../shared/races.js';

const fakeClient = (m) => { const sent = []; const c = m.addClient((x) => sent.push(x)); c.sent = sent; return c; };
const joinWith = (look, race = 'graven') => {
  const m = new Match({ seed: 7, soldiers: 2 });
  const c = fakeClient(m);
  m.message(c, { t: 'join', name: 'Tess', race, team: 0, role: 'soldier', look });
  return { m, c, p: c.player };
};

test('the allowed helms are exactly the ones the client draws, per race', () => {
  assert.deepEqual(Object.keys(LOOK_HELMS).sort(), [...RACE_IDS].sort());
  for (const id of RACE_IDS) {
    assert.deepEqual([...LOOK_HELMS[id]].sort(), Q_RACE_LOOK[id].helm.map(([v]) => v).sort(), id);
    for (const h of LOOK_HELMS[id]) assert.ok(Q_HELMS[h], h);
    assert.ok(LOOK_HELMS[id].some((h) => Q_HELMS[h].open) && LOOK_HELMS[id].some((h) => !Q_HELMS[h].open), `${id} has an open and a closed helm`);
  }
  assert.deepEqual(LOOK_BODIES, ['m', 'f']);
});

test('cleanLook keeps only allowed values and never trusts the input', () => {
  assert.deepEqual(cleanLook('graven', { body: 'f', helm: 'bruteOpen' }), { body: 'f', helm: 'bruteOpen' });
  assert.deepEqual(cleanLook('graven', { body: 'f', helm: 'scout' }), { body: 'f' }, 'a helm of another race is dropped');
  assert.deepEqual(cleanLook('kestrel', { helm: 'scoutOpen', extra: 1 }), { helm: 'scoutOpen' });
  for (const bad of [undefined, null, 5, 'm', [], { body: 'x' }, { body: 1, helm: {} }, { helm: '__proto__' }, { helm: 'constructor' }, {}]) assert.equal(cleanLook('terran', bad), null, JSON.stringify(bad));
  assert.equal(cleanLook('nonsense', { helm: 'open' }), null);
  assert.equal(cleanLook('nonsense', { body: 'm' })?.body, 'm');
});

test('join stores the validated look, sends it in welcome and to everyone in pj', () => {
  const m = new Match({ seed: 7, soldiers: 2 });
  const other = fakeClient(m);
  m.message(other, { t: 'join', name: 'Ola', race: 'terran', team: 1, role: 'soldier' });
  const c = fakeClient(m);
  m.message(c, { t: 'join', name: 'Tess', race: 'graven', team: 0, role: 'soldier', look: { body: 'f', helm: 'bruteOpen', junk: 1 } });
  assert.deepEqual(c.player.look, { body: 'f', helm: 'bruteOpen' });
  const welcome = c.sent.find((x) => x.t === 'welcome');
  assert.deepEqual(welcome.players.find((x) => x.id === c.player.id).look, { body: 'f', helm: 'bruteOpen' });
  const pj = other.sent.find((x) => x.t === 'pj' && x.p.id === c.player.id);
  assert.deepEqual(pj.p.look, { body: 'f', helm: 'bruteOpen' });
  assert.equal(other.player.look, null);
  assert.ok(!('look' in welcome.players.find((x) => x.id === other.player.id)), 'no look field when none was chosen');
});

test('a missing or invalid look falls back to the seeded pick (no field)', () => {
  for (const look of [undefined, { helm: 'nope' }, 'x']) {
    const { p, c } = joinWith(look);
    assert.equal(p.look, null);
    assert.ok(!('look' in c.sent.find((x) => x.t === 'welcome').players.find((x) => x.id === p.id)));
  }
});

test('bots keep the seeded pick', () => {
  const m = new Match({ seed: 7, soldiers: 4 });
  const c = fakeClient(m);
  m.message(c, { t: 'join', name: 'Tess', race: 'terran', team: 0, role: 'soldier', look: { body: 'f' } });
  const bots = [...m.players.values()].filter((p) => p.bot);
  assert.ok(bots.length);
  for (const b of bots) assert.equal(b.look, null);
  const welcome = c.sent.find((x) => x.t === 'welcome');
  for (const e of welcome.players.filter((x) => x.bot)) assert.ok(!('look' in e));
});

test('the client turns picker choices into a join look and back into a pick', () => {
  assert.equal(joinLook('graven', { body: 'auto', helm: 'auto' }), undefined);
  for (const id of RACE_IDS) {
    for (const helm of ['open', 'closed']) {
      for (const body of ['male', 'female']) {
        const look = joinLook(id, { body, helm });
        assert.deepEqual(cleanLook(id, look), look, `${id} ${body} ${helm} passes validation`);
        const l = pickLook(id, 'seed', lookPrefs(look));
        assert.equal(l.body, body);
        assert.equal(l.open, helm === 'open');
        assert.equal(l.helm, look.helm);
      }
    }
  }
  assert.equal(lookPrefs(null), null);
  assert.equal(pickLook('lumen', 5, { helmId: 'nodeClosed' }).helm, 'nodeClosed');
  assert.equal(pickLook('lumen', 5, { helmId: 'scout' }).helm, pickLook('lumen', 5).helm, 'a helm of another race is ignored');
});

test('a rejoin message keeps the look (lobby remembers the join)', async () => {
  const { readFileSync } = await import('node:fs');
  assert.match(readFileSync(new URL('../server/lobby.js', import.meta.url), 'utf8'), /conn\.join = \{[^}]*look: msg\.look/);
});
