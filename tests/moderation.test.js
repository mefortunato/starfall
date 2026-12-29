// Reports, kicks and invite links: server/moderation.js through the lobby (fake connections), and the client's pure half.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { createLobby } from '../server/lobby.js';
import { MODERATION } from '../shared/moderation-data.js';
import { muteList, inviteUrl, parseInvite } from '../client/src/social-logic.js';

const reportsOf = () => { const all = []; return { all, append: (r) => all.push(r) }; };
function setup() {
  const reports = reportsOf();
  const lobby = createLobby({ cfg: loadConfig({}, { soldiers: 4, restartDelay: 0, spectateAddressLock: false }), reports });
  lobby.ensureMain();
  return { lobby, reports };
}
let nextAddr = 1;
const conn = (addr = `10.0.1.${nextAddr++}`, account = null) => {
  const c = { addr, account, join: null, entry: null, client: null, msgs: [] };
  c.send = (m) => c.msgs.push(m);
  c.last = (t, k) => [...c.msgs].reverse().find((m) => m.t === t && (!k || m.k === k));
  return c;
};
const seat = (lobby, name, c = conn()) => { lobby.route(c, { t: 'join', name, race: 'terran', role: 'soldier' }); return c; };
const people = (lobby, c) => { lobby.route(c, { t: 'social', op: 'people' }); return c.last('social', 'people'); };
const sidOf = (lobby, c, name) => people(lobby, c).people.find((p) => p.name === name).sid;
const kick = (lobby, c, sid) => lobby.route(c, { t: 'social', op: 'kick', sid });
const humans = (lobby) => [...lobby.main.match.players.values()].filter((p) => !p.bot).map((p) => p.name).sort();

test('a report is saved with the reason, names and the reported person\'s chat, and no address', () => {
  const { lobby, reports } = setup();
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Bad', conn('203.0.113.9', { id: 7, username: 'badacct' }));
  lobby.route(b, { t: 'chat', m: 'something rude' });
  const sid = sidOf(lobby, a, 'Bad');
  lobby.route(a, { t: 'social', op: 'report', sid, reason: 'chat', note: ' twice ' });
  assert.equal(a.last('social', 'result').ok, true);
  const [r] = reports.all;
  assert.equal(r.reason, 'chat');
  assert.equal(r.note, 'twice');
  assert.equal(r.reporter.name, 'Ann');
  assert.deepEqual([r.reported.name, r.reported.account], ['Bad', 'badacct']);
  assert.deepEqual(r.chat.map((c) => c.m), ['something rude']);
  assert.ok(!JSON.stringify(r).includes('203.0.113.9'));

  lobby.route(a, { t: 'social', op: 'report', sid, reason: 'chat' });
  assert.equal(a.last('social', 'result').ok, false, 'once per person per match');
  lobby.route(a, { t: 'social', op: 'report', sid: sidOf(lobby, a, 'Ann'), reason: 'chat' });
  assert.equal(a.last('social', 'result').ok, false, 'not yourself');
  lobby.route(a, { t: 'social', op: 'report', sid: 999, reason: 'chat' });
  assert.equal(a.last('social', 'result').ok, false);
  assert.equal(reports.all.length, 1);
});

test('someone who already left can still be reported', () => {
  const { lobby, reports } = setup();
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Runner');
  lobby.route(b, { t: 'chat', m: 'bye' });
  const sid = sidOf(lobby, a, 'Runner');
  lobby.leave(b);
  lobby.route(a, { t: 'social', op: 'report', sid, reason: 'other' });
  assert.equal(reports.all[0].chat[0].m, 'bye');
});

test('a vote removes a person only with more than half of the others, and they cannot come back', () => {
  const { lobby } = setup();
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Bea'), c = seat(lobby, 'Cy'), x = seat(lobby, 'Bad');
  const sid = sidOf(lobby, a, 'Bad');
  kick(lobby, a, sid);
  kick(lobby, a, sid);
  assert.equal(x.entry, lobby.main, 'one person voting twice is one vote');
  assert.deepEqual(people(lobby, b).people.find((p) => p.sid === sid), { sid, name: 'Bad', team: x.client.player.team, spec: false, host: false, votes: 1, need: 2, voted: false });
  kick(lobby, b, sid);
  assert.equal(x.entry, null);
  assert.equal(x.last('lobby', 'left').why, 'kicked');
  assert.deepEqual(humans(lobby), ['Ann', 'Bea', 'Cy']);
  assert.ok(c.last('sys'), 'the others are told');

  const again = conn(x.addr);
  lobby.route(again, { t: 'join', name: 'Fresh name', race: 'terran', role: 'soldier' });
  assert.equal(again.entry, null);
  assert.equal(again.last('lobby', 'err').code, 'kicked');
  lobby.handle(again, { t: 'lobby', op: 'watch' });
  assert.equal(again.last('lobby', 'err').code, 'kicked', 'nor watch and heckle');
});

test('two players cannot vote each other out, and one household is one vote', () => {
  const { lobby } = setup();
  const a = seat(lobby, 'Ann'), b = seat(lobby, 'Bea');
  kick(lobby, a, sidOf(lobby, a, 'Bea'));
  assert.equal(b.entry, lobby.main);
  assert.equal(a.last('social', 'result').ok, false);
  seat(lobby, 'Tab2', conn(a.addr));
  kick(lobby, a, sidOf(lobby, a, 'Bea'));
  assert.equal(b.entry, lobby.main, 'a second tab is not a second voter');
});

test('the creator of a match removes at once and cannot be voted out; spectators can be removed too', () => {
  const { lobby } = setup();
  const host = conn();
  lobby.handle(host, { t: 'lobby', op: 'create', name: 'Mine', settings: {} });
  seat(lobby, 'Host', host);
  const id = host.entry.id;
  const [b, c, d] = ['Bea', 'Cy', 'Dee'].map((n) => { const x = conn(); lobby.handle(x, { t: 'lobby', op: 'join', id }); return seat(lobby, n, x); });
  const hostSid = sidOf(lobby, b, 'Host');
  kick(lobby, b, hostSid);
  kick(lobby, c, hostSid);
  kick(lobby, d, hostSid);
  assert.equal(host.entry?.id, id);
  assert.equal(b.last('social', 'result').ok, false);

  const spec = conn();
  lobby.handle(spec, { t: 'lobby', op: 'watch', id, name: 'Heckler' });
  assert.equal(people(lobby, host).host, true);
  kick(lobby, host, sidOf(lobby, host, 'Heckler'));
  assert.equal(spec.entry, null);
  kick(lobby, host, sidOf(lobby, host, 'Bea'));
  assert.equal(b.entry, null);
});

test('messages are rate limited and ignored outside a match', () => {
  const { lobby } = setup();
  const out = conn();
  lobby.route(out, { t: 'social', op: 'people' });
  assert.equal(out.msgs.length, 0);
  const a = seat(lobby, 'Ann');
  for (let i = 0; i < MODERATION.burst + 3; i++) lobby.route(a, { t: 'social', op: 'people' });
  assert.equal(a.last('social', 'result').ok, false);
});

test('mute list and invite links', () => {
  const data = new Map();
  const store = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  assert.equal(muteList(store).toggle('Bad'), true);
  assert.equal(muteList(store).has(' bad '), true, 'kept, and not fooled by case');
  assert.equal(muteList(store).toggle('BAD'), false);

  assert.equal(inviteUrl('https://x.example', 'main', 1), 'https://x.example/?join=main&team=1');
  assert.deepEqual(parseInvite('?join=a1b2c3&team=0'), { id: 'a1b2c3', team: 0 });
  assert.deepEqual(parseInvite('?join=main'), { id: 'main', team: null });
  assert.equal(parseInvite('?join=../../x'), null);
  assert.equal(parseInvite('?solo'), null);
});

test('a removed player gets no "left" on their career, someone who walks out does', () => {
  const { lobby } = setup();
  const rows = [];
  lobby.setCareer({ record: (e, seat, p, outcome) => rows.push([p?.name, outcome]), idle: async () => {} });
  const host = conn();
  lobby.handle(host, { t: 'lobby', op: 'create', name: 'Mine', settings: {} });
  seat(lobby, 'Host', host);
  const [b, c] = ['Bea', 'Cy'].map((n) => { const x = conn(); lobby.handle(x, { t: 'lobby', op: 'join', id: host.entry.id }); return seat(lobby, n, x); });
  kick(lobby, host, sidOf(lobby, host, 'Bea'));
  assert.equal(b.entry, null);
  lobby.leave(c);
  assert.deepEqual(rows, [['Cy', 'left']]);
});
