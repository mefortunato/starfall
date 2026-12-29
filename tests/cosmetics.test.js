// Cosmetics earned by feats (DESIGN §11.4): the unlock rules, the store, the settle transaction, the API's refusal of what is
// not earned, that a client cannot claim cosmetics online, and that they change nothing in the match.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import WebSocket from 'ws';
import { COSMETICS, COSMETIC_SLOTS } from '../shared/game/cosmetics-data.js';
import { cleanCosmetics, cosmeticById, cosmeticProgress, needText, unlockedIds } from '../shared/game/cosmetics.js';
import { FEATS, FAMILIES } from '../shared/game/feats-data.js';
import { Match } from '../shared/game/match.js';
import { openStorage } from '../server/storage/index.js';
import { createOutcomes } from '../server/outcome.js';
import { readCosmetics, equipCosmetics, equippedCosmetics } from '../server/cosmetics.js';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createLogger } from '../server/log.js';
import { GLYPHS, FINISH_LOOK } from '../client/src/cosmetics-look-data.js';
import { createWardrobe } from '../client/src/cosmetics-logic.js';

const account = async (db, id) => db.run('INSERT INTO accounts (id, username, username_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?)', [id, id, id, 'x', 1]);
const resultFor = (done) => ({ winner: null, brought: [], banked: [], picks: [], players: [], abandoned: false, feats: { persist: true, players: [{ pid: 1, bot: false, awards: [], done }] } });

test('the data is consistent: ids, needs that can be met, a look for every emblem and finish', () => {
  assert.equal(new Set(COSMETICS.map((c) => c.id)).size, COSMETICS.length);
  for (const c of COSMETICS) {
    assert.ok(COSMETIC_SLOTS.includes(c.slot), c.id);
    if (c.need.family) assert.ok(FAMILIES.includes(c.need.family), c.id);
    if (c.need.feat) assert.ok(FEATS.some((f) => f.id === c.need.feat), c.id);
    assert.ok(needText(c).length > 5, c.id);
    if (c.slot === 'emblem') assert.ok(GLYPHS[c.id], `${c.id} has a glyph`);
    if (c.slot === 'finish') assert.ok(FINISH_LOOK[c.id], `${c.id} has a finish`);
  }
});

test('feat totals unlock cosmetics', () => {
  assert.deepEqual(unlockedIds({}), []);
  assert.deepEqual(unlockedIds({ 'assault.kills': 2, 'assault.streak': 1 }), ['emblem.assault', 'marking.stripe']);
  assert.deepEqual(cosmeticProgress(cosmeticById('emblem.assault'), { 'assault.kills': 9 }), { value: 3, goal: 3 });
  assert.ok(unlockedIds({ 'hunter.tyrant': 1 }).includes('marking.claws'));
});

test('cleanCosmetics keeps only known ids in their own slot', () => {
  assert.deepEqual(cleanCosmetics({ emblem: 'emblem.field', marking: 'finish.copper', finish: 'nope', speed: 9 }), { emblem: 'emblem.field' });
  for (const bad of [null, 'x', [], {}, { emblem: 7 }]) assert.equal(cleanCosmetics(bad), null);
});

test('a finished match adds its feats once; only earned cosmetics can be worn', async () => {
  const db = await openStorage({ url: ':memory:' });
  await account(db, 'acc1');
  const o = createOutcomes({ db }), told = [], seats = new Map([[1, { account: 'acc1' }]]);
  assert.deepEqual(await equipCosmetics(db, 'acc1', { marking: 'marking.stripe' }), { error: 'locked' });
  assert.deepEqual(await equipCosmetics(db, 'acc1', { marking: 'emblem.field' }), { error: 'unknown' });
  const done = ['assault.kills', 'assault.streak', 'support.heal'];
  await o.settle({ matchId: 'm1', result: resultFor(done), seats, notify: (p, m) => told.push(m) });
  await o.settle({ matchId: 'm1', result: resultFor(done), seats });
  assert.deepEqual((await readCosmetics(db, 'acc1')).totals, { 'assault.kills': 1, 'assault.streak': 1, 'support.heal': 1 });
  assert.deepEqual(told.find((m) => m.t === 'feats').unlocked, ['marking.stripe']);
  assert.deepEqual(await equipCosmetics(db, 'acc1', { marking: 'marking.stripe' }), { equipped: { marking: 'marking.stripe' } });
  assert.deepEqual(await equippedCosmetics(db, 'acc1'), { marking: 'marking.stripe' });
  assert.deepEqual(await equipCosmetics(db, 'acc1', { marking: null }), { equipped: {} });
  await db.close();
});

test('cosmetics are roster paint only: they reach everyone, bots have none, and the match plays out the same', () => {
  const run = (cosmetics) => {
    const m = new Match({ seed: 11, soldiers: 3 }), sent = [], c = m.addClient((x) => sent.push(x));
    m.message(c, { t: 'join', name: 'Tess', race: 'lumen', team: 0, role: 'soldier', cosmetics });
    for (let i = 0; i < 1200; i++) m.tick(0.05);
    return { m, c, sent };
  };
  const plain = run(undefined), worn = run({ emblem: 'emblem.assault', finish: 'finish.copper', junk: 1 });
  assert.deepEqual(worn.c.player.cosmetics, { emblem: 'emblem.assault', finish: 'finish.copper' });
  assert.deepEqual(worn.sent.find((x) => x.t === 'welcome').players.find((p) => p.id === worn.c.player.id).cosmetics, worn.c.player.cosmetics);
  assert.ok([...worn.m.players.values()].filter((p) => p.bot).every((p) => p.cosmetics === null));
  const state = (r) => JSON.stringify([...r.m.players.values()].map((p) => [p.pos, p.hp, p.maxHp, p.kills, p.deaths, p.stats]));
  assert.equal(state(worn), state(plain));
});

test('online: the account\'s cosmetics are worn, a client\'s claim is ignored', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'starfall-cos-'));
  const cfg = loadConfig({ STARFALL_DB_URL: 'file:' + path.join(tmp, 'db.sqlite') }, { port: 0, soldiers: 2, feedbackDir: tmp });
  const app = await createApp(cfg, { prod: true, staticDir: path.join(tmp, 'none'), log: createLogger({ write: () => {} }), quiet: true });
  const port = await app.start(), http = `http://127.0.0.1:${port}`;
  const post = async (p, body, token) => fetch(http + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
  const me = (msg) => new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), timer = setTimeout(() => reject(new Error('no welcome')), 5000);
    ws.on('open', () => ws.send(JSON.stringify(msg)));
    ws.on('message', (d) => { const m = JSON.parse(d); if (m.t === 'welcome') { clearTimeout(timer); ws.close(); resolve(m.players.find((p) => p.id === m.you)); } });
    ws.on('error', reject);
  });
  try {
    const { token, account: acct } = await (await post('/api/register', { username: 'wearer', password: 'correct horse battery' })).json();
    assert.equal((await post('/api/cosmetics', { emblem: 'emblem.field' }, token)).status, 409);
    for (let i = 0; i < 3; i++) await app.db.run('INSERT INTO feat_totals (account, feat, count) VALUES (?, ?, 1) ON CONFLICT (account, feat) DO UPDATE SET count = count + 1', [acct.id, 'field.captures']);
    assert.equal((await post('/api/cosmetics', { emblem: 'emblem.field' }, token)).status, 200);
    const join = { t: 'join', name: 'w', race: 'terran', role: 'soldier', cosmetics: { finish: 'finish.palesteel' } };
    assert.deepEqual((await me({ ...join, token })).cosmetics, { emblem: 'emblem.field' });
    assert.equal((await me(join)).cosmetics, undefined, 'a guest wears nothing');
  } finally { await app.stop(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('the wardrobe loads the signed-in account\'s choice and sends nothing for a guest', async () => {
  let token = null;
  const acct = { state: () => ({ username: token && 'w' }), token: () => token, post: async () => ({ ok: true, json: { equipped: {} } }) };
  const w = createWardrobe(acct, { fetchFn: async () => ({ ok: true, json: async () => ({ totals: {}, equipped: { marking: 'marking.stripe' } }) }) });
  await w.refresh();
  assert.equal(w.worn(), undefined);
  token = 't';
  await w.refresh();
  assert.deepEqual(w.worn(), { marking: 'marking.stripe' });
});
