import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH } from '../shared/game/data.js';
import { markTarget, parseMarkRef } from '../shared/game/focus.js';
import { makeItem } from '../shared/game/items.js';
import { createLobby } from '../server/lobby.js';
import { loadConfig } from '../server/config.js';
import { openStorage } from '../server/storage/index.js';
import { addItems, listItems } from '../server/stash.js';
import { createOutcomes } from '../server/outcome.js';

const run = (m, seconds) => { for (let i = 0; i < Math.round(seconds * 20) && !m.over; i++) m.tick(0.05); };

test('fog/cloak: comms focus rejects unseen enemies and welcome strips enemy flux/tech', () => {
  const m = new Match({ seed: 1, soldiers: 0 });
  const got0 = [], got1 = [];
  const c0 = m.addClient((msg) => got0.push(msg));
  const c1 = m.addClient((msg) => got1.push(msg));
  m.message(c0, { t: 'join', deploy: true, name: 'P0', team: 0, role: 'soldier' });
  m.message(c1, { t: 'join', deploy: true, name: 'P1', team: 1, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);

  const w0 = got0.find((g) => g.t === 'welcome');
  const enemyTeamInWelcome = w0.teams.find((t) => t.team === 1);
  assert.equal(enemyTeamInWelcome.flux, 0);
  assert.deepEqual(enemyTeamInWelcome.tech, []);

  // P1 is across the map in fog -> team 0 focus cmd cannot resolve P1
  m.message(c0, { t: 'cmd', k: 'focus', id: c1.player.id, kind: 'player' });
  assert.equal(got0.some((g) => g.t === 'cmdinfo'), false);
  const ref = parseMarkRef(`p${c1.player.id}`);
  assert.ok(ref);
  assert.ok(markTarget(m, ref, 0));
});

test('brought item retains found=false on own pickup, and spent utility is not resurrected as forfeit', () => {
  const m = new Match({ seed: 2, soldiers: 0, settings: { draft: true, gearBudget: 100 } });
  const got = [];
  const c0 = m.addClient((msg) => got.push(msg));
  const c1 = m.addClient(() => {});
  const suid1 = 'itm_000000000000000000000001', suid2 = 'itm_000000000000000000000002';
  const bringArmor = { suid: suid1, base: 'armor.weave.chest', tier: 1, traits: [] };
  const bringUtil = { suid: suid2, base: 'utility.stim', tier: 1, traits: [] };
  m.message(c0, { t: 'join', deploy: true, name: 'P0', team: 0, role: 'soldier', bring: [bringArmor, bringUtil] });
  m.message(c1, { t: 'join', deploy: true, name: 'P1', team: 1, role: 'soldier' });
  run(m, MATCH.firstSpawnTime + 0.5);

  const p0 = c0.player;
  const inv0 = m.inventory.invOf(p0);
  const armorItem = inv0.eq.chest[0];
  assert.ok(armorItem, JSON.stringify({ got: got.filter((g) => g.t === 'err'), brought: m.draft.brought(p0), inv0 }));
  assert.equal(armorItem.found, false);

  // Drop own brought armor and pick it back up -> still found=false
  assert.equal(m.inventory.drop(p0, armorItem.uid), null);
  const crate = [...m.inventory.crates.values()][0];
  assert.equal(m.inventory.pickup(p0, crate.id, armorItem.uid), null);
  assert.equal(armorItem.found, false);

  // Spend all charges of brought utility, then disconnect -> must be 'spent', NOT 'forfeit'
  while (m.inventory.chargesOf(p0) > 0) m.inventory.useCharge(p0);
  m.removeClient(c0);
  m.finish(1, 'forfeit');
  m.draft.finishNow();
  const res = m.draft.result();
  const utilOutcome = res.brought.find((b) => b.suid === suid2);
  assert.equal(utilOutcome.fate, 'spent');
});

test('Match.onRole blocks commander-to-soldier when human soldier seats are full', () => {
  const m = new Match({ seed: 3, soldiers: 1 });
  const c0 = m.addClient(() => {});
  const c1 = m.addClient(() => {});
  m.message(c0, { t: 'join', deploy: true, name: 'S1', team: 0, role: 'soldier' });
  m.message(c1, { t: 'join', deploy: true, name: 'Cmd', team: 0, role: 'commander' });
  assert.equal(c1.player.role, 'commander');

  m.message(c1, { t: 'role', role: 'soldier' });
  assert.equal(c1.player.role, 'commander', 'must not exceed soldiers cap');
});

test('lobby refuses second seat for the same account in one match', async () => {
  const db = await openStorage({ url: ':memory:' });
  await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, 0)', ['acc1', 'alice', 'alice', 'x']);
  const acc = { id: 'acc1', username: 'alice' };
  const lobby = createLobby({ cfg: loadConfig({}, { budget: 'veteran' }) });
  lobby.setOutcomes(createOutcomes({ db }));

  const c1 = { account: acc, addr: '10.0.0.1', send: () => {} };
  const c2 = { account: acc, addr: '10.0.0.2', send: () => {} };
  assert.equal(lobby.route(c1, { t: 'join', deploy: true, name: 'A1', team: 0, role: 'soldier' }), true);
  assert.equal(lobby.route(c2, { t: 'join', deploy: true, name: 'A2', team: 1, role: 'soldier' }), false);
  await db.close();
});
