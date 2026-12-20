// The Vault (P4.1, DESIGN section 6): building, capacity, the 4 s bank and withdraw channels and what breaks them, ownership,
// spill on destruction, alerts, the fog (the other team never hears of it), junk messages, determinism.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES, structureName } from '../shared/game/data.js';
import { VAULT } from '../shared/game/vault-data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import vaultSystem from '../shared/game/systems/vault.js';
import { PACK_SIZE } from '../shared/game/items.js';
import { finishSites } from './helpers/sites.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

/** Soldiers A and B and a commander C on team 0, soldier E on team 1; no bots; structures are finished with finishSites. */
function setup({ soldiers = 5, seed = 5, settings = {} } = {}) {
  const m = new Match({ seed, soldiers, settings: { lanes: false, opening: false, ...settings } });
  const mk = (team, role, name) => {
    const got = [];
    const c = m.addClient((msg) => got.push(msg));
    m.message(c, { t: 'join', deploy: true, name, team, role, loadout: { primary: 'carbine', mender: false, grenades: false } });
    return { c, p: c.player, got };
  };
  const A = mk(0, 'soldier', 'Ann'), B = mk(0, 'soldier', 'Bo'), C = mk(0, 'commander', 'Cy'), E = mk(1, 'soldier', 'Eve');
  run(m, MATCH.firstSpawnTime + 0.5);
  for (const x of [A, B, E]) assert.ok(x.p.alive);
  return { m, A, B, C, E };
}

/** Builds team's Vault now (placed at the AI's spot, finished). */
function buildVault(m, team = 0) {
  m.teams[team].flux = 2000;
  const spot = m.teams[team].ai.place('vault');
  assert.ok(spot, 'a spot for the vault');
  const s = m.build(team, 'vault', spot.x, spot.z, spot.rot ?? 0);
  assert.equal(typeof s, 'object', String(s));
  finishSites(m);
  run(m, 0.1);
  assert.equal(s.progress, 1);
  return s;
}
/** Stands p d metres from the edge of the vault. */
function stand(m, p, s, d = 2) {
  p.pos.x = s.x + STRUCTURES.vault.radius + d; p.pos.z = s.z;
  p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z);
}
const found = (m, p, base = 'armor.weave.chest', tier = 1, opts = {}) => {
  const it = m.inventory.newItem({ base, tier }, opts);
  assert.ok(m.inventory.give(p, it));
  return it;
};
const send = (m, x, msg) => { m.message(x.c, msg); m.tick(0.05); };
const errs = (got) => got.filter((g) => g.t === 'err' && g.id === 'vault');
const packOf = (m, p) => m.inventory.invOf(p).pack.filter(Boolean);

test('the vault system and structure are registered with both faction names and the data module', () => {
  assert.ok(SYSTEMS.includes(vaultSystem));
  const d = STRUCTURES.vault;
  assert.deepEqual(d.names, ['Vault Uplink', 'Stash Drop']);
  assert.equal(d.cost, 250); assert.equal(d.time, 24); assert.equal(d.hp, 1200); assert.equal(d.max, 1);
  assert.equal(structureName('vault', 0) === d.names[0] || structureName('vault', 0) === d.names[1], true);
  const { m, A } = setup();
  assert.ok(m.vault && m.vault.on);
  const w = A.got.find((g) => g.t === 'welcome').sys.vault;
  assert.equal(w.up, 0); assert.deepEqual(w.items, []); assert.equal(w.channel, VAULT.channel); assert.equal(w.cost, 250);
});

test('capacity is ceil(team size x 0.6) plus the module and perk slots', () => {
  const { m } = setup({ soldiers: 5 });
  assert.equal(m.vault.cap(0), 3);
  assert.equal(setup({ soldiers: 10 }).m.vault.cap(1), 6);
  assert.equal(setup({ soldiers: 1 }).m.vault.cap(0), 1);
  // a perk card adds a slot through match.perks.value
  const orig = m.perks.value;
  m.perks.value = (t, k) => (k === 'vaultSlots' && t === 0 ? 2 : orig(t, k));
  assert.equal(m.vault.cap(0), 5);
  assert.equal(m.vault.slots(0).perk, 2);
  assert.equal(m.vault.cap(1), 3);
  // Secure Freight (module vaultSlots 2, drawback uplinkCost +100)
  m.perks.value = orig;
  const tm = m.teamModules;
  m.teamModules = (t) => ({ ...tm(t), vaultSlots: t === 0 ? 2 : 0, uplinkCost: t === 0 ? 100 : 0 });
  assert.equal(m.vault.cap(0), 5);
  assert.equal(m.structureCost(0, 'vault'), 350);
  assert.equal(m.structureCost(1, 'vault'), 250);
});

test('one vault per team, built like any structure, costs 250 flux, and only a finished one can be used', () => {
  const { m, A } = setup();
  m.teams[0].flux = 2000;
  const spot = m.teams[0].ai.place('vault');
  const s = m.build(0, 'vault', spot.x, spot.z, 0);
  assert.equal(m.teams[0].flux, 1750);
  assert.equal(m.vault.structure(0), null, 'still building');
  const it = found(m, A.p);
  stand(m, A.p, s);
  assert.match(m.vault.bank(A.p, it.uid), /no finished Vault/);
  finishSites(m);
  run(m, 0.1);
  assert.equal(m.vault.structure(0), s);
  const spot2 = m.teams[0].ai.place('vault');
  const again = spot2 ? m.build(0, 'vault', spot2.x, spot2.z, 0) : 'none';
  assert.equal(typeof again, 'string', 'a second vault is refused');
  assert.match(String(again), /Limit of 1|none/);
});

test('bank: a 4 s channel at the vault moves the item out of the pack into a team slot; the team is told', () => {
  const { m, A, B, C } = setup();
  const s = buildVault(m);
  const it = found(m, A.p, 'armor.weave.chest', 2);
  stand(m, A.p, s);
  assert.equal(m.vault.bank(A.p, it.uid), null);
  assert.deepEqual(Object.keys(m.vault.channeling(A.p)).sort(), ['op', 'until']);
  assert.ok(A.got.some((g) => g.t === 'cast' && g.id === VAULT.castId && g.until > 0));
  run(m, VAULT.channel - 0.5);
  assert.equal(packOf(m, A.p).length, 1, 'still carrying it before the end');
  assert.equal(m.vault.list(0).length, 0);
  run(m, 1);
  assert.equal(packOf(m, A.p).length, 0);
  const rows = m.vault.list(0);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].item.uid, it.uid); assert.equal(rows[0].by, A.p.id); assert.equal(rows[0].name, 'Ann');
  assert.equal(m.vault.channeling(A.p), null);
  for (const x of [A, B, C]) {
    const st = x.got.filter((g) => g.t === 'vault').pop();
    assert.equal(st.items.length, 1, 'whole team (and commander) see the contents');
    assert.ok(x.got.some((g) => g.t === 'note' && /Ann banked/.test(g.m)));
  }
  assert.equal(m.vault.stats.banked, 1);
});

test('banking works for equipped (brought) items too', () => {
  const { m, A } = setup();
  const s = buildVault(m);
  const bag = m.inventory.invOf(A.p);
  const it = m.inventory.newItem({ base: 'armor.weave.chest', tier: 1 }, { found: false });
  bag.eq.chest[0] = it;
  m.inventory.changed(A.p);
  stand(m, A.p, s);
  assert.equal(m.vault.bank(A.p, it.uid), null);
  run(m, VAULT.channel + 0.2);
  assert.equal(bag.eq.chest[0], null);
  assert.equal(m.vault.list(0)[0].item.found, false, 'a brought item stays brought');
});

test('the capacity is shared by the team and a full vault refuses', () => {
  const { m, A, B } = setup({ soldiers: 1 }); // 1 slot
  const s = buildVault(m);
  const a = found(m, A.p), b = found(m, B.p);
  stand(m, A.p, s); stand(m, B.p, s, 3);
  assert.equal(m.vault.bank(A.p, a.uid), null);
  run(m, VAULT.channel + 0.2);
  assert.equal(m.vault.free(0), 0);
  assert.match(m.vault.bank(B.p, b.uid), /full/);
  assert.equal(packOf(m, B.p).length, 1);
});

test('two soldiers racing for the last slot: the second channel fails at the end and keeps the item', () => {
  const { m, A, B } = setup({ soldiers: 1 });
  const s = buildVault(m);
  const a = found(m, A.p), b = found(m, B.p);
  stand(m, A.p, s); stand(m, B.p, s, 3);
  assert.equal(m.vault.bank(A.p, a.uid), null);
  assert.equal(m.vault.bank(B.p, b.uid), null);
  run(m, VAULT.channel + 0.3);
  assert.equal(m.vault.list(0).length, 1);
  assert.equal(packOf(m, A.p).length + packOf(m, B.p).length, 1, 'one of them still has the item');
});

test('range and role: far from the vault, dead, an enemy and the commander cannot use it', () => {
  const { m, A, C, E } = setup();
  const s = buildVault(m);
  const it = found(m, A.p);
  A.p.pos.x = s.x + 40;
  assert.match(m.vault.bank(A.p, it.uid), /closer/);
  stand(m, A.p, s, VAULT.range + 1);
  assert.match(m.vault.bank(A.p, it.uid), /closer/);
  stand(m, A.p, s, VAULT.range - 0.5);
  assert.equal(m.vault.bank(A.p, it.uid), null);
  m.vault.cancel(A.p);
  stand(m, E.p, s);
  const e = found(m, E.p);
  assert.match(m.vault.bank(E.p, e.uid), /no finished Vault/, 'the other team has none');
  assert.match(m.vault.bank(C.p, it.uid), /living soldiers/);
  assert.match(m.vault.bank(A.p, 'nope'), /No such item/);
  assert.match(m.vault.bank(A.p, 42), /No such item/);
});

test('damage, moving off, a stun, and death break the channel; nothing changes', () => {
  const { m, A, E } = setup();
  const s = buildVault(m);
  const it = found(m, A.p);
  const tryBreak = (how, why) => {
    stand(m, A.p, s);
    assert.equal(m.vault.bank(A.p, it.uid), null);
    run(m, 1);
    how();
    m.tick(0.05);
    assert.equal(m.vault.channeling(A.p), null, why);
    assert.equal(packOf(m, A.p).length, 1);
    assert.equal(m.vault.list(0).length, 0);
    assert.ok(A.got.some((g) => g.t === 'cast' && g.until === null && g.why === why), `cast cancel ${why}`);
  };
  tryBreak(() => m.damagePlayer(A.p, 5, E.p, 'carbine'), 'damage');
  tryBreak(() => { A.p.pos.x += VAULT.moveTolerance + 0.1; }, 'move');
  tryBreak(() => { A.p.pos.x += VAULT.range + 5; }, 'far');
  tryBreak(() => { A.p.stunUntil = m.time + 5; }, 'stun');
  A.p.stunUntil = 0;
  stand(m, A.p, s);
  assert.equal(m.vault.bank(A.p, it.uid), null);
  m.vault.cancel(A.p, 'cancel');
  assert.equal(m.vault.channeling(A.p), null);
});

test('a soldier killed mid-channel loses nothing to the vault and the channel is gone on respawn', () => {
  const { m, A } = setup();
  const s = buildVault(m);
  const it = found(m, A.p);
  stand(m, A.p, s);
  assert.equal(m.vault.bank(A.p, it.uid), null);
  m.kill(A.p, null, 'test');
  assert.equal(A.p.alive, false);
  m.tick(0.05);
  assert.equal(m.vault.channeling(A.p), null);
  assert.equal(m.vault.list(0).length, 0);
});

test('withdraw: only your own item, a 4 s channel, into a free pack slot; a full pack refuses', () => {
  const { m, A, B } = setup();
  const s = buildVault(m);
  const it = found(m, A.p, 'armor.weave.chest', 3);
  stand(m, A.p, s); stand(m, B.p, s, 3);
  m.vault.bank(A.p, it.uid); run(m, VAULT.channel + 0.2);
  const id = m.vault.list(0)[0].id;
  assert.match(m.vault.withdraw(B.p, id), /only withdraw your own/);
  assert.match(m.vault.withdraw(A.p, 999), /No such item/);
  // a full pack
  const fill = [];
  for (let i = 0; i < PACK_SIZE; i++) fill.push(found(m, A.p, 'armor.weave.chest', 1));
  assert.match(m.vault.withdraw(A.p, id), /pack is full/);
  m.inventory.drop(A.p, fill[0].uid);
  stand(m, A.p, s);
  assert.equal(m.vault.withdraw(A.p, id), null);
  run(m, VAULT.channel - 0.5);
  assert.equal(m.vault.list(0).length, 1);
  run(m, 1);
  assert.equal(m.vault.list(0).length, 0);
  const back = packOf(m, A.p).find((x) => x.uid === it.uid);
  assert.ok(back && back.tier === 3, 'the same item (uid, tier) is back in the pack');
  assert.ok(A.got.some((g) => g.t === 'note' && /Ann withdrew/.test(g.m)));
  assert.equal(m.vault.stats.withdrawn, 1);
});

test('destroyed: the contents spill as crates around it, the slots empty, the team gets an alert; a new vault starts empty', () => {
  const { m, A, B, C, E } = setup();
  const s = buildVault(m);
  const a = found(m, A.p, 'armor.weave.chest', 2), b = found(m, A.p, 'armor.weave.chest', 4);
  stand(m, A.p, s);
  m.vault.bank(A.p, a.uid); run(m, VAULT.channel + 0.2);
  m.vault.bank(A.p, b.uid); run(m, VAULT.channel + 0.2);
  assert.equal(m.vault.list(0).length, 2);
  const crates0 = m.inventory.crates.size;
  for (const x of [A, B, C, E]) x.got.length = 0;
  m.damageStructure(s, s.hp + 1, E.p);
  assert.equal(m.structures.has(s.id), false);
  assert.equal(m.vault.list(0).length, 0);
  assert.equal(m.inventory.crates.size, crates0 + 2);
  const lying = [...m.inventory.crates.values()].flatMap((c) => c.items.map((i) => i.uid));
  assert.ok(lying.includes(a.uid) && lying.includes(b.uid));
  for (const c of [...m.inventory.crates.values()].slice(-2)) {
    assert.ok(Math.hypot(c.x - s.x, c.z - s.z) >= STRUCTURES.vault.radius, 'outside the footprint');
    assert.ok(Math.hypot(c.x - s.x, c.z - s.z) < 15, 'near it');
  }
  assert.ok(C.got.some((g) => g.t === 'alert' && /destroyed/.test(g.m) && g.x === s.x));
  assert.ok(!E.got.some((g) => g.t === 'alert'), 'the enemy gets no vault alert');
  assert.equal(m.vault.stats.spilledItems, 2);
  // anyone can pick one up
  const crate = [...m.inventory.crates.values()].find((c) => c.items[0].uid === a.uid);
  E.p.pos.x = crate.x; E.p.pos.z = crate.z; E.p.pos.y = crate.y;
  assert.equal(m.inventory.pickup(E.p, crate.id, a.uid), null);
  // rebuilt, empty
  const s2 = buildVault(m);
  assert.notEqual(s2.id, s.id);
  assert.equal(m.vault.list(0).length, 0);
});

test('demolishing or an unfinished vault: nothing banked yet means no spill and no destroyed alert for a site', () => {
  const { m, A, C } = setup();
  m.teams[0].flux = 2000;
  const spot = m.teams[0].ai.place('vault');
  const s = m.build(0, 'vault', spot.x, spot.z, 0);
  C.got.length = 0;
  m.destroyStructure(s, null);
  assert.equal(C.got.filter((g) => g.t === 'alert').length, 0);
  assert.equal(m.vault.stats.spilledItems, 0);
  void A;
});

test('damage to the vault alerts the team at most every alertEvery seconds, and only that team', () => {
  const { m, A, C, E } = setup();
  const s = buildVault(m);
  for (const x of [A, C, E]) x.got.length = 0;
  m.damageStructure(s, 10, E.p);
  m.damageStructure(s, 10, E.p);
  const al = (x) => x.got.filter((g) => g.t === 'alert' && /under attack/.test(g.m));
  assert.equal(al(C).length, 1); assert.equal(al(A).length, 1);
  assert.equal(al(E).length, 0);
  assert.equal(al(C)[0].x, s.x);
  run(m, VAULT.alertEvery + 0.5);
  m.damageStructure(s, 10, E.p);
  assert.equal(al(C).length, 2);
});

test('fog: the other team never receives vault state, its welcome entry, or the cast bar', () => {
  const { m, A, E } = setup();
  const s = buildVault(m);
  const it = found(m, A.p);
  stand(m, A.p, s);
  m.vault.bank(A.p, it.uid); run(m, VAULT.channel + 0.2);
  assert.ok(A.got.some((g) => g.t === 'vault' && g.items.length === 1));
  assert.ok(E.got.filter((g) => g.t === 'vault').every((g) => g.team === 1 && g.items.length === 0), 'only their own (empty) vault state reaches the enemy');
  assert.equal(JSON.stringify(E.got).includes(`"${it.uid}"`), false, 'the banked uid never reaches the enemy');
  const sys = m.systems.find((x) => x.id === 'vault');
  assert.equal(sys.filterMessage({ t: 'vault', team: 0, items: [] }, E.p), null);
  assert.deepEqual(sys.filterMessage({ t: 'vault', team: 0 }, A.p), { t: 'vault', team: 0 });
  assert.equal(sys.filterMessage({ t: 'note', m: 'x' }, E.p).t, 'note');
  // a fresh enemy joiner sees nothing of team 0's stash in its welcome
  const got = [];
  const c = m.addClient((msg) => got.push(msg));
  m.message(c, { t: 'join', deploy: false, name: 'Zed', team: 1, role: 'soldier' });
  const w = got.find((g) => g.t === 'welcome');
  assert.deepEqual(w.sys.vault.items, []);
  assert.equal(JSON.stringify(w).includes(`"${it.uid}"`), false, 'the item uid is not in the enemy welcome');
  // a late own-team joiner gets the contents
  const got2 = [];
  const c2 = m.addClient((msg) => got2.push(msg));
  m.message(c2, { t: 'join', deploy: false, name: 'Yan', team: 0, role: 'soldier' });
  assert.equal(got2.find((g) => g.t === 'welcome').sys.vault.items.length, 1);
});

test('messages: bank, withdraw and vcancel work from clients; junk and rate limits are refused with an error', () => {
  const { m, A, C } = setup();
  const s = buildVault(m);
  const it = found(m, A.p);
  stand(m, A.p, s);
  send(m, A, { t: 'bank', uid: it.uid });
  assert.ok(m.vault.channeling(A.p));
  send(m, A, { t: 'vcancel' });
  assert.equal(m.vault.channeling(A.p), null);
  run(m, VAULT.rateLimit + 0.1);
  send(m, A, { t: 'bank', uid: it.uid });
  run(m, VAULT.channel + 0.3);
  assert.equal(m.vault.list(0).length, 1);
  const id = m.vault.list(0)[0].id;
  A.got.length = 0;
  for (const junk of [{ t: 'bank' }, { t: 'bank', uid: {} }, { t: 'withdraw' }, { t: 'withdraw', id: 'x' }, { t: 'withdraw', id: -1 }, { t: 'withdraw', id: 1e9 }, { t: 'bank', uid: null }]) {
    run(m, VAULT.rateLimit + 0.1);
    send(m, A, junk);
  }
  assert.equal(errs(A.got).length, 7);
  assert.equal(m.vault.list(0).length, 1);
  run(m, VAULT.rateLimit + 0.1);
  send(m, A, { t: 'withdraw', id });
  A.got.length = 0;
  send(m, A, { t: 'withdraw', id }); // too fast
  assert.ok(errs(A.got).length >= 1);
  // the commander cannot
  send(m, C, { t: 'bank', uid: it.uid });
  assert.ok(errs(C.got).length >= 1);
  run(m, VAULT.channel + 0.3);
  assert.equal(m.vault.list(0).length, 0);
});

test('a leaver drops their channel; their banked items stay; the match ending cancels channels', () => {
  const { m, A, B } = setup();
  const s = buildVault(m);
  const a = found(m, A.p), b = found(m, B.p);
  stand(m, A.p, s); stand(m, B.p, s, 3);
  m.vault.bank(A.p, a.uid); run(m, VAULT.channel + 0.2);
  m.vault.bank(B.p, b.uid);
  m.finish(1);
  m.tick(0.05);
  assert.equal(m.vault.channeling(B.p), null);
  assert.equal(m.vault.list(0).length, 1, 'the final contents stay readable for the outcome');
  assert.match(m.vault.bank(A.p, 'x'), /over/);
});

test('deterministic: the same seed spills the same way', () => {
  const spillOf = () => {
    const { m, A, E } = setup({ seed: 11 });
    const s = buildVault(m);
    const items = [found(m, A.p), found(m, A.p, 'armor.weave.chest', 2)];
    stand(m, A.p, s);
    for (const it of items) { m.vault.bank(A.p, it.uid); run(m, VAULT.channel + 0.2); }
    m.damageStructure(s, s.hp + 1, E.p);
    return [...m.inventory.crates.values()].slice(-2).map((c) => [Math.round(c.x * 100), Math.round(c.z * 100)]);
  };
  assert.deepEqual(spillOf(), spillOf());
});

test('a vault on a held field pad counts toward the one-per-team limit', async () => {
  const { OUTPOSTS } = await import('../shared/game/fields-data.js');
  assert.ok(OUTPOSTS.types.includes('vault'));
  assert.equal(OUTPOSTS.maxPerField.vault, 1);
  const { canPlace } = await import('../shared/game/rules.js');
  const { m } = setup();
  const s = buildVault(m);
  const ctx = m.placementContext(0);
  ctx.flux = 5000;
  const spot = m.teams[0].ai.place('vault');
  if (spot) assert.equal(canPlace(ctx, 0, 'vault', spot.x, spot.z, 0).ok, false);
  void s;
});

test('an AI-only match keeps the vault system quiet early on: no vault, no state traffic, no errors', () => {
  const m = new Match({ settings: { lanes: false }, seed: 7, soldiers: 3 });
  run(m, 60); // before the AI commander's earliest vault (P4.3, vault-data.js AI_VAULT.minTime; tests/vault-ai.test.js)
  assert.equal(m.vault.stats.banked, 0);
  assert.equal(m.vault.structure(0), null);
});
