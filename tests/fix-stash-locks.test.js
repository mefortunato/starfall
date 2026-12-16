import test from 'node:test';
import assert from 'node:assert/strict';
import { openStorage } from '../server/storage/index.js';
import { addItems, listItems } from '../server/stash.js';
import { createOutcomes } from '../server/outcome.js';
import { createLobby } from '../server/lobby.js';
import { loadConfig } from '../server/config.js';

async function setup() {
  const db = await openStorage({ url: ':memory:' });
  await db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, 0)', ['acc1', 'alice', 'alice', 'x']);
  const acc = { id: 'acc1', username: 'alice' };
  await addItems(db, acc.id, [{ base: 'armor.weave.chest', tier: 1, traits: [] }]);
  const suid = (await listItems(db, acc.id))[0].uid;
  const outcomes = createOutcomes({ db });
  const lobby = createLobby({ cfg: loadConfig({}, { emptyCloseSeconds: 1, endedCloseSeconds: 1, restartDelay: 1, budget: 'veteran' }) });
  lobby.setOutcomes(outcomes);
  return { db, acc, suid, outcomes, lobby };
}

test('prepareBring rejects join after match.over without leaking gear locks', async () => {
  const { db, acc, suid, outcomes, lobby } = await setup();
  try {
    const conn = { account: acc, addr: '127.0.0.1', send: () => {} };
    const e = lobby.ensureMain();
    e.match.over = { winner: 0, time: 100 };
    const r = await lobby.prepareBring(conn, { t: 'join', bring: [suid] });
    assert.equal(r.ok, false);
    assert.equal(outcomes.locked(suid), false);
  } finally {
    await db.close();
  }
});

test('restartMain repopulates e.seats for continuing players and releases stale locks', async () => {
  const { db, acc, suid, outcomes, lobby } = await setup();
  try {
    const msgs = [];
    const conn = { account: acc, addr: '127.0.0.1', send: (m) => msgs.push(m) };
    const bring = await lobby.prepareBring(conn, { t: 'join', deploy: true, name: 'Alice', team: 0, role: 'soldier', bring: [suid] });
    assert.equal(bring.ok, true, JSON.stringify(msgs));
    assert.equal(outcomes.locked(suid), true);
    lobby.route(conn, { t: 'join', deploy: true, name: 'Alice', team: 0, role: 'soldier' }, bring.items);

    const e = lobby.main;
    assert.equal(e.seats.size, 1);

    // End match 1 and advance sweep past restartDelay
    e.match.over = { winner: 0, time: 100 };
    e.endedAt = 1000;
    lobby.sweep(5000);

    // Match 2 started: old locks released and continuing player is in e.seats
    assert.equal(outcomes.locked(suid), false);
    assert.equal(e.seats.size, 1);
    const seat = [...e.seats.values()][0];
    assert.equal(seat.account, acc.id);
    assert.deepEqual(seat.bring, []);
  } finally {
    await db.close();
  }
});

test('leaving main empty mid-match settles and releases brought gear locks after emptyCloseSeconds', async () => {
  const { db, acc, suid, outcomes, lobby } = await setup();
  try {
    const conn = { account: acc, addr: '127.0.0.1', send: () => {} };
    const bring = await lobby.prepareBring(conn, { t: 'join', deploy: true, name: 'Alice', team: 0, role: 'soldier', bring: [suid] });
    assert.equal(bring.ok, true);
    lobby.route(conn, { t: 'join', deploy: true, name: 'Alice', team: 0, role: 'soldier' }, bring.items);
    assert.equal(outcomes.locked(suid), true);

    lobby.drop(conn);
    const e = lobby.main;
    assert.equal(e.conns.size, 0);
    lobby.sweep(e.emptySince + 2000);
    await lobby.idle();

    assert.equal(outcomes.locked(suid), false);
    // Abandoned loss consumed the brought item
    assert.equal((await listItems(db, acc.id)).length, 0);
  } finally {
    await db.close();
  }
});
