// P4.3: the AI and the Vault. The AI commander builds one Vault per team once its core economy stands (beside the stronghold, in
// territory, from the seed), saves up for it, rebuilds it after a loss; bots bank their most valuable spare finds through the real
// 4 s channel (equipped finds too late in the match), never in a fight or while the Vault is under attack, and withdraw their own
// banked items when those would improve their gear. A headless AI-only match builds a Vault and banks an item.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { AI_VAULT, BOT_VAULT, VAULT } from '../shared/game/vault-data.js';
import { commanderVault, vaultDue, vaultSaving, vaultSpot, vaultStats } from '../shared/game/commander-vault.js';
import { bankPick, withdrawPick, thinkVault, vaultGoal, vaultBotStats, securing } from '../shared/game/bot-vault.js';
import { inTerritory } from '../shared/game/rules.js';
import { finishSites } from './helpers/sites.js';

const run = (m, seconds) => { for (let i = 0; i < seconds * 20 && !m.over; i++) m.tick(0.05); };

function match({ seed = 7 } = {}) {
  const m = new Match({ seed, soldiers: 5, skill: 0.5, settings: { gearBudget: 0, opening: false } });
  run(m, MATCH.firstSpawnTime + 2);
  return m;
}

/** Makes the AI commander of team t consider a vault due now (the build order and the clock far enough, rich). */
function due(m, t = 0, flux = 5000) {
  const ai = m.teams[t].ai;
  finishSites(m); // the AI commander waits on its open construction sites, and on workers to build them
  if (!m.workers.count(t)) { m.teams[t].flux = 5000; m.workers.hire(t); }
  ai.step = Math.max(ai.step, AI_VAULT.afterStep);
  m.time = Math.max(m.time, AI_VAULT.minTime);
  m.teams[t].flux = flux;
  return ai;
}

/** Builds team t's vault at the AI's spot and finishes it. */
function vaultUp(m, t = 0) {
  const ai = due(m, t);
  commanderVault(ai);
  const s = ai.own('vault')[0];
  assert.ok(s, 'the AI placed a vault');
  finishSites(m);
  run(m, 0.1);
  assert.ok(m.vault.usable(t), 'the vault is finished');
  return s;
}

const soldierBots = (m, t = 0) => [...m.players.values()].filter((p) => p.bot && p.team === t && p.role === 'soldier' && p.alive);
const give = (m, p, base, tier) => { const it = m.inventory.newItem({ base, tier }); assert.ok(m.inventory.give(p, it)); return it; };
/** Equips p's best gear (at its stronghold, where equipping is allowed). */
function equipBest(m, p) {
  const h = m.teams[p.team].stronghold;
  p.pos.x = h.x + STRUCTURES[h.type].radius + 2; p.pos.z = h.z;
  p.bot.sortGear();
}
/** Puts p near the vault, out of any fight. */
function beside(m, p, s, d = 12) {
  p.pos.x = s.x + d; p.pos.z = s.z; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z) + 0.1;
  p.bot.clearTarget?.(); p.bot.threats = 0; p.bot.hurtBy = null; p.bot.vaultAt = -1e9;
  for (const k of ['trip', 'build', 'loot', 'guard', 'camp', 'cmd', 'gather']) p.bot[k] = null;
  if (p.bot.hunt?.party) p.bot.hunt = null;
}

test('the AI commander waits for its core economy, then places one vault beside the stronghold in its territory', () => {
  const m = match();
  const ai = m.teams[0].ai;
  ai.step = 0; m.teams[0].flux = 5000;
  commanderVault(ai);
  assert.equal(ai.own('vault').length, 0, 'not before the build order step');
  assert.equal(vaultDue(ai), false);
  due(m, 0);
  assert.equal(vaultDue(ai), true);
  commanderVault(ai);
  const [s] = ai.own('vault');
  assert.ok(s);
  const base = ai.base, d = Math.hypot(s.x - base.x, s.z - base.z);
  assert.ok(d >= AI_VAULT.ring.dists[0] - 1 && d <= AI_VAULT.ring.dists.at(-1) + 1, `distance ${d}`);
  assert.ok(inTerritory([...m.structures.values()].filter((x) => x !== s), 0, s.x, s.z), 'inside the territory');
  // It does not face the enemy head on (beside or behind the stronghold).
  const toEnemy = ai.facing, toVault = Math.atan2(s.x - base.x, s.z - base.z);
  assert.ok(Math.abs(Math.atan2(Math.sin(toVault - toEnemy), Math.cos(toVault - toEnemy))) > 1, 'out of the line of attack');
  commanderVault(ai);
  assert.equal(ai.own('vault').length, 1, 'one per team');
  assert.equal(vaultStats(ai).placed, 1);
  finishSites(m);
  run(m, AI_VAULT.think + 1);
  assert.equal(vaultStats(ai).built.length, 1, 'its finishing is noted');
});

test('the vault spot comes from the seed: two matches place it at the same spot', () => {
  const a = match({ seed: 11 }), b = match({ seed: 11 });
  due(a); due(b);
  assert.deepEqual(vaultSpot(a.teams[0].ai), vaultSpot(b.teams[0].ai));
  assert.ok(vaultSpot(a.teams[1].ai), 'team 1 too');
});

test('the AI saves up for a due vault (the build order holds back), places it when affordable and rebuilds it after a loss', () => {
  const m = match();
  const ai = due(m, 0, 10);
  commanderVault(ai);
  assert.equal(ai.own('vault').length, 0, 'not affordable');
  assert.equal(vaultSaving(ai), true, 'saving up');
  const step = ai.step;
  ai.think = 0; ai.update(0.01);
  assert.equal(ai.step, step, 'the build order waited');
  m.time += AI_VAULT.saveFor + 1;
  assert.equal(vaultSaving(ai), false, 'not for ever');
  m.teams[0].flux = 5000;
  commanderVault(ai);
  const [s] = ai.own('vault');
  assert.ok(s);
  finishSites(m);
  run(m, 0.1);
  m.destroyStructure(s, null);
  commanderVault(ai);
  assert.equal(vaultStats(ai).lost, 1);
  assert.equal(ai.own('vault').length, 0, 'waits after the loss');
  m.time += AI_VAULT.rebuildDelay + 1;
  m.teams[0].flux = 5000;
  commanderVault(ai);
  assert.equal(ai.own('vault').length, 1, 'rebuilt');
  assert.equal(vaultStats(ai).placed, 2);
});

test('a vault finished as a construction site is usable (the site flag stays on finished structures)', () => {
  const m = match();
  const ai = due(m);
  const spot = vaultSpot(ai);
  const s = m.build(0, 'vault', spot.x, spot.z, spot.rot);
  assert.ok(s?.site, 'placed as a site');
  assert.equal(m.vault.structure(0), null, 'not before it is finished');
  s.progress = 1; s.hp = s.maxHp;
  assert.equal(m.vault.structure(0), s);
});

test('bots pick their most valuable spare find to bank; equipped finds only late; their share of the slots', () => {
  const m = match();
  vaultUp(m);
  const [p] = soldierBots(m);
  assert.equal(bankPick(p.bot), null, 'nothing found yet');
  // Three found armours: it wears the best (T3) and has T2 and T1 spares.
  const t1 = give(m, p, 'implant.optic', 1), t2 = give(m, p, 'implant.optic', 2), t3 = give(m, p, 'implant.optic', 3);
  equipBest(m, p);
  assert.equal(bankPick(p.bot)?.uid, t2.uid, 'the best spare');
  assert.notEqual(bankPick(p.bot)?.uid, t3.uid, 'not what it wears yet');
  m.time = BOT_VAULT.secureAfter;
  assert.ok(securing(m));
  assert.equal(bankPick(p.bot)?.uid, t3.uid, 'late in the match it secures what it wears');
  // Its share of a 3-slot vault in a team of 5: 1 item at a time.
  m.time = AI_VAULT.minTime;
  const B = { list: m.vault.list };
  m.vault.list = (team) => (team === 0 ? [{ id: 1, item: t1, by: p.id, name: p.name }] : []);
  assert.equal(bankPick(p.bot), null, 'already holds its share');
  m.vault.list = B.list;
});

test('a bot near the vault banks through the real 4 s channel, standing still', () => {
  const m = match();
  const s = vaultUp(m);
  const [p] = soldierBots(m);
  give(m, p, 'implant.optic', 3); const spare = give(m, p, 'implant.optic', 2);
  equipBest(m, p);
  beside(m, p, s);
  thinkVault(p.bot);
  assert.equal(p.bot.vault?.op, 'bank');
  assert.equal(p.bot.vault.ref, spare.uid);
  assert.ok(vaultGoal(p.bot)?.vault, 'it walks to the vault');
  let started = null;
  for (let i = 0; i < 20 * 20 && !m.vault.list(0).length; i++) {
    m.tick(0.05);
    if (!started && m.vault.channeling(p)) started = m.time;
  }
  assert.ok(started, 'it channelled');
  const row = m.vault.list(0).find((e) => e.item.uid === spare.uid);
  assert.ok(row, 'banked');
  assert.equal(row.by, p.id);
  assert.ok(m.time - started >= VAULT.channel - 0.1, 'the full channel');
  run(m, 1);
  assert.equal(vaultBotStats(m).banks, 1);
  assert.equal(p.bot.vault, null);
});

test('never while the vault is under attack: no job, and an open channel is called off', () => {
  const m = match();
  const s = vaultUp(m);
  const [p] = soldierBots(m);
  give(m, p, 'implant.optic', 3); give(m, p, 'implant.optic', 2);
  equipBest(m, p);
  beside(m, p, s);
  s.lastHit = m.time;
  thinkVault(p.bot);
  assert.equal(p.bot.vault, null, 'no job while it is hit');
  s.lastHit = m.time - BOT_VAULT.attacked - 1;
  thinkVault(p.bot);
  assert.ok(p.bot.vault);
  for (let i = 0; i < 20 * 20 && !m.vault.channeling(p); i++) m.tick(0.05);
  assert.ok(m.vault.channeling(p));
  s.lastHit = m.time;
  thinkVault(p.bot);
  assert.equal(m.vault.channeling(p), null, 'called off');
  assert.equal(p.bot.vault, null);
  assert.equal(m.vault.list(0).length, 0);
  // Hurt lately: no job either.
  s.lastHit = -1e9; p.bot.vaultAt = -1e9; p.bot.hurtBy = { id: 'p999', at: m.time };
  thinkVault(p.bot);
  assert.equal(p.bot.vault, null);
});

test('bots withdraw their own banked items when those improve their gear, not someone else\'s and not late', () => {
  const m = match();
  const s = vaultUp(m);
  const [p, q] = soldierBots(m);
  // q banks a good armour through the system; p banks one too.
  for (const [who, tier] of [[q, 3], [p, 3]]) {
    const it = give(m, who, 'armor.weave.chest', tier);
    who.pos.x = s.x + STRUCTURES.vault.radius + 2; who.pos.z = s.z;
    assert.equal(m.vault.bank(who, it.uid), null);
    const until = m.time + VAULT.channel + 0.5;
    while (m.time < until) { who.pos.x = s.x + STRUCTURES.vault.radius + 2; who.pos.z = s.z; m.tick(0.05); }
  }
  // (the bots may have walked off; what counts is the vault)
  assert.equal(m.vault.list(0).length, 2);
  const mineE = m.vault.list(0).find((e) => e.by === p.id);
  assert.equal(withdrawPick(p.bot)?.id, mineE.id, 'its own, which beats what it wears');
  m.time = BOT_VAULT.secureAfter;
  assert.equal(withdrawPick(p.bot), null, 'late: keeps it banked');
});

test('a headless AI-only match builds a vault and banks an item within a normal match length', () => {
  const m = new Match({ seed: 3, soldiers: 5, skill: 0.5, settings: { gearBudget: 0 } });
  const limit = 26 * 60 * 20;
  for (let i = 0; i < limit && !m.over && !(m.vault.stats.banked > 0); i++) m.tick(0.05);
  const built = m.teams.map((t) => vaultStats(t.ai).built.length);
  assert.ok(built[0] + built[1] >= 1, `vaults built ${built}`);
  assert.ok(m.vault.stats.banked >= 1, `banked ${m.vault.stats.banked} by ${Math.round(m.time)} s`);
  assert.ok(vaultBotStats(m).jobs >= 1);
});
