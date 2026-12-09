// The N.6d rebalance (DESIGN §17.7 item 5): passive income per economy mode, the richer gathered start, repairs that cost flux, a Nano
// Mender on a site counting as a builder, unfinished sites claiming no territory, every team having gather volunteers, rich camp seams
// with escorts, the AI commander's ore plan, the Terran gathering perk, the match options, and an AI-only check that gathering pays a
// real share of the flux on both sides.

import test from 'node:test';
import assert from 'node:assert/strict';
import { Match } from '../shared/game/match.js';
import { MATCH, STRUCTURES } from '../shared/game/data.js';
import { inTerritory } from '../shared/game/rules.js';
import { INCOME, BOT_ORE, MATCH_OPTIONS, ECONOMY_MODES, GATHER_ID } from '../shared/game/economy-data.js';
import { CONSTRUCTION as C, CONSTRUCTION_MODES } from '../shared/game/construction-data.js';
import { BOT_WORKERS, WS } from '../shared/game/workers-data.js';
import { BOT_GATHER } from '../shared/game/bots-roles-data.js';
import { volunteers, gatherRoll, gatherWeight, escortWeight, thinkGather } from '../shared/game/bot-gather.js';
import { SYNERGIES } from '../shared/game/synergies-data.js';
import { standPoint } from '../shared/game/construction.js';
import gathering from '../shared/game/systems/gathering.js';
import workers from '../shared/game/systems/workers.js';
import construction from '../shared/game/systems/construction.js';
import { loadConfig } from '../server/config.js';

const tick = (m, n = 1) => { for (let i = 0; i < n && !m.over; i++) m.tick(0.05); };
const secs = (m, s) => tick(m, Math.ceil(s * 20) + 1);
const put = (m, q, x, z) => { q.pos.x = x; q.pos.z = z; q.pos.y = m.terrain.heightAt(x, z) + 0.2; if (q.vel) q.vel.x = q.vel.z = 0; };

function commanderMatch({ seed = 5, settings = {} } = {}) {
  const m = new Match({ seed, soldiers: 0, settings: { opening: false, ...settings }, systems: [gathering, workers, construction] });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', name: 'Boss', team: 0, role: 'commander' });
  return m;
}

test('data: classic keeps the old income, gathered lowers it as the design asks, and both modes are menu options', () => {
  assert.equal(INCOME.classic.stronghold, MATCH.strongholdIncome);
  assert.equal(INCOME.classic.extractor, MATCH.extractorIncome);
  assert.equal(INCOME.classic.startFlux, MATCH.startFlux);
  assert.ok(INCOME.gathered.stronghold >= 1 && INCOME.gathered.stronghold <= 1.4, 'stronghold about 1.2/s');
  assert.ok(INCOME.gathered.extractor >= 0.8 && INCOME.gathered.extractor <= 1.2, 'extractor about 1.0/s');
  assert.deepEqual(MATCH_OPTIONS.economy.options.map(([v]) => v).sort(), [...ECONOMY_MODES].sort());
  assert.deepEqual(MATCH_OPTIONS.construction.options.map(([v]) => v).sort(), [...CONSTRUCTION_MODES].sort());
});

test('passive income per mode: the teamIncome hook scales stronghold and extractor income; the gathered start is richer', () => {
  const g = new Match({ seed: 4, soldiers: 0, settings: { construction: 'auto' } });
  const c = new Match({ seed: 4, soldiers: 0, settings: { economy: 'classic' } });
  for (const m of [g, c]) for (const team of [0, 1]) m.message(m.addClient(() => {}), { t: 'join', name: `Boss${team}`, team, role: 'commander' }); // no AI spending
  const sg = g.teams[0].stronghold, sc = c.teams[0].stronghold;
  assert.ok(Math.abs(g.reduce('teamIncome', MATCH.strongholdIncome, 0, sg) - INCOME.gathered.stronghold) < 1e-9);
  assert.ok(Math.abs(c.reduce('teamIncome', MATCH.strongholdIncome, 0, sc) - INCOME.classic.stronghold) < 1e-9);
  const ex = { type: 'extractor', team: 0 };
  assert.ok(Math.abs(g.reduce('teamIncome', MATCH.extractorIncome, 0, ex) - INCOME.gathered.extractor) < 1e-9);
  assert.equal(g.teams[0].flux, INCOME.gathered.startFlux, 'no pre-built base in auto mode: the whole start');
  assert.equal(c.teams[0].flux, INCOME.classic.startFlux);
  // Over 10 s the stronghold alone pays 12 (gathered) against 20 (classic); the stats book the passive share.
  const f0 = g.teams[0].flux, f1 = c.teams[0].flux;
  const before = g.gathering.stats.income[0].passive;
  secs(g, 10); secs(c, 10);
  const dg = g.teams[0].flux - f0, dc = c.teams[0].flux - f1;
  assert.ok(Math.abs(dg - 10 * INCOME.gathered.stronghold) < 1, `gathered +${dg.toFixed(1)}`);
  assert.ok(Math.abs(dc - 10 * INCOME.classic.stronghold) < 1, `classic +${dc.toFixed(1)}`);
  assert.ok(g.gathering.stats.income[0].passive - before > 10);
});

test('repairs cost flux: a worker restores hp for CONSTRUCTION.repair.fluxPerHp each; a broke team repairs nothing', () => {
  const m = commanderMatch();
  m.teams[0].flux = 5000;
  const spot = m.teams[0].ai.place('sentry');
  const s = m.addStructure(0, 'sentry', spot.x, spot.z, spot.rot, 1, null);
  s.hp = s.maxHp * 0.5;
  const w = m.workers.hire(0).worker;
  const p = standPoint(s, s.x + 8, s.z, 1.5);
  put(m, w, p.x, p.z);
  m.workers.order(0, [w.num], { k: 'repair', sid: s.id });
  for (let i = 0; i < 20 * 20 && w.state !== WS.REPAIR; i++) m.tick(0.05);
  assert.equal(w.state, WS.REPAIR);
  const hp0 = s.hp, f0 = m.teams[0].flux, in0 = m.gathering.stats.income[0].passive;
  secs(m, 5);
  const hp = s.hp - hp0, spent = f0 - m.teams[0].flux + (m.gathering.stats.income[0].passive - in0); // the stronghold's income is added meanwhile
  assert.ok(hp > 0, 'repaired');
  assert.ok(spent > 0 && Math.abs(spent - hp * C.repair.fluxPerHp) < 0.05, `spent ${spent.toFixed(2)} for ${hp.toFixed(0)} hp`);
  assert.ok(m.construction.stats.repairFlux > 0);
  m.teams[0].flux = -100; // in debt: the stronghold's trickle cannot pay for anything in 3 s
  const hp1 = s.hp;
  secs(m, 3);
  assert.ok(s.hp - hp1 < 1, 'no flux, no repair');
});

test('a Nano Mender on a site makes its holder a builder (the builder rules), not free progress', () => {
  const m = new Match({ seed: 5, soldiers: 0, settings: { opening: false } });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Medic', team: 0, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  secs(m, MATCH.firstSpawnTime + 0.5);
  const p = c.player;
  m.teams[0].flux = 5000;
  const spot = m.teams[0].ai.place('sentry');
  const s = m.build(0, 'sentry', spot.x, spot.z, spot.rot);
  assert.ok(s.site);
  put(m, p, s.x + 4, s.z);
  assert.equal(m.construction.assist(s, p), true, 'a site takes the assist');
  const p0 = s.progress;
  tick(m, 10); // 0.5 s inside the window
  const per = (s.progress - p0) / 0.5;
  assert.ok(Math.abs(per - C.rate.mender / s.buildTime) < 0.25 * C.rate.mender / s.buildTime, `progress ${per.toFixed(4)}/s at the mender rate`);
  secs(m, C.mender.window + 0.5);
  const p1 = s.progress;
  secs(m, 2);
  assert.equal(s.progress, p1, 'the window ends: no builder, no progress');
  // An enemy's mender or a finished structure: not a site, no assist.
  const done = m.addStructure(0, 'wall', s.x + 20, s.z, 0, 1, null);
  assert.equal(m.construction.assist(done, p), false);
  assert.equal(m.construction.assist(s, { id: 999, team: 1 }), false);
});

test('an unfinished site claims no territory; once finished it does', () => {
  const m = commanderMatch();
  m.teams[0].flux = 5000;
  const spot = m.teams[0].ai.place('beacon');
  const s = m.build(0, 'beacon', spot.x, spot.z, spot.rot);
  assert.ok(s.site && s.progress < 1);
  const r = STRUCTURES.beacon.territory;
  const home = m.teams[0].stronghold;
  const dx = s.x - home.x, dz = s.z - home.z, l = Math.hypot(dx, dz);
  const far = { x: s.x + dx / l * (r - 2), z: s.z + dz / l * (r - 2) }; // beyond the stronghold's ground, inside the relay's
  const before = inTerritory(m.structures.values(), 0, far.x, far.z);
  s.progress = 1; s.hp = s.maxHp; m.completeStructure(s);
  const after = inTerritory(m.structures.values(), 0, far.x, far.z);
  if (Math.hypot(far.x - home.x, far.z - home.z) > STRUCTURES.stronghold.territory) assert.equal(before, false, 'the site claims nothing');
  assert.equal(after, true, 'the finished relay claims its ground');
});

test('every team has gather volunteers: at least BOT_GATHER.minVolunteers of its bots, picked by fixed rolls', () => {
  for (const seed of [3, 7, 11, 21]) {
    const m = new Match({ seed, soldiers: 5 });
    for (const t of [0, 1]) {
      const bots = [...m.players.values()].filter((q) => q.team === t && q.bot);
      const v = bots.filter((q) => volunteers(q.bot));
      assert.ok(v.length >= Math.min(BOT_GATHER.minVolunteers, bots.length), `seed ${seed} team ${t}: ${v.length} volunteers`);
      for (const q of bots) if (gatherRoll(q.id) < gatherWeight(q.bot)) assert.ok(volunteers(q.bot), 'a roll under the weight always volunteers');
    }
  }
});

test('a gatherer takes a rich camp seam only with an escort and only once the camp beside it is cleared', () => {
  const m = new Match({ seed: 7, soldiers: 5, settings: { workers: false } });
  for (let i = 0; i < 20 * 30 && [...m.players.values()].some((q) => q.bot && !q.alive); i++) m.tick(0.05);
  secs(m, Math.max(0, BOT_GATHER.minTime - m.time + 1));
  const bots = [...m.players.values()].filter((q) => q.team === 0 && q.bot);
  const leader = bots.find((q) => volunteers(q.bot));
  const camp = m.gathering.seams.find((s) => s.side === 0 && s.kind === 'camp');
  assert.ok(leader && camp);
  for (const s of m.gathering.seams) if (s !== camp) s.stock = 0; // nothing else to pick
  for (const q of bots) { put(m, q, camp.x + 30 + (q.id % 3) * 2, camp.z + 30); q.bot.gather = null; q.bot.trip = null; q.bot.guard = null; q.bot.hunt = null; q.bot.camp = null; q.bot.cmd = null; q.bot.threats = 0; q.bot.clearTarget?.(); }
  for (const a of m.aliens?.list?.() ?? []) if (Math.hypot(a.pos.x - camp.x, a.pos.z - camp.z) < 80) a.dormant = true; // nothing awake near
  m.teams[0].flux = 0;
  const near = (m.camps?.sites ?? []).filter((c) => Math.hypot(c.x - camp.x, c.z - camp.z) < BOT_GATHER.camp.campNear);
  const tryStart = () => { leader.bot.gather = null; leader.bot.gatherAt = -1e9; leader.bot.gatherCheckAt = -1e9; thinkGather(leader.bot); return leader.bot.gather; };
  if (near.length) {
    for (const c of near) c.state = 'alive';
    assert.equal(tryStart(), null, 'a live camp beside it: no job');
    for (const c of near) c.state = 'cleared';
  }
  const escorts = bots.filter((q) => q !== leader && escortWeight(q.bot) > 0);
  const job = tryStart();
  assert.ok(job, `a camp seam job (${escorts.length} bots with an escort weight)`);
  assert.equal(job.seam, camp);
  const crew = bots.filter((q) => q.bot.gather?.phase === 'escort');
  assert.ok(crew.length >= BOT_GATHER.camp.minEscorts && crew.length <= BOT_GATHER.camp.escorts, `${crew.length} escorts`);
  for (const q of crew) assert.equal(q.bot.gather.of, leader.id);
  // The leader's job ends: the escorts go back to their own business.
  leader.bot.gather = null;
  for (const q of crew) thinkGather(q.bot);
  assert.ok(crew.every((q) => !q.bot.gather), 'escorts leave with the gatherer');
});

test('the AI commander plans its ore: more workers while poor and per depot, capped; gatherers leave a contested seam', () => {
  const m = new Match({ seed: 5, soldiers: 0 });
  const ai = m.teams[0].ai;
  m.teams[0].flux = 5000;
  const rich = ai.workerTarget();
  assert.equal(rich, BOT_WORKERS.targetSites);
  m.teams[0].flux = 0;
  assert.equal(ai.workerTarget(), BOT_WORKERS.targetSites + BOT_ORE.extraPoor);
  assert.ok(ai.workerTarget() <= BOT_ORE.maxWorkers);
  // A worker on a gather order whose seam an enemy soldier stands at is moved.
  m.teams[0].flux = 5000;
  const w = m.workers.hire(0).worker;
  const seam = m.gathering.seams.find((s) => s.side === 0 && s.kind === 'safe');
  m.workers.order(0, [w.num], { k: 'gather', seam: seam.id });
  const c = m.addClient(() => {});
  m.message(c, { t: 'join', deploy: true, name: 'Raider', team: 1, role: 'soldier', loadout: { primary: 'carbine', mender: false, grenades: false } });
  secs(m, MATCH.firstSpawnTime + 0.5);
  put(m, c.player, seam.x + 5, seam.z);
  ai.moveGatherers();
  assert.ok(!w.order || w.order.seam !== seam.id, 'moved off the contested seam');
  assert.ok((ai.stats.oreMoves ?? 0) >= 1);
});

test('the Terran gathering perk (the N.8 synergy table): Gather Ore casts faster for every Terran pairing', () => {
  for (const [k, e] of Object.entries(SYNERGIES)) {
    const cast = e.tweaks?.action?.[GATHER_ID]?.cast;
    if (k.startsWith('terran.')) assert.ok(cast > 0 && cast < 4, `${k}: ${cast}`);
    else assert.equal(cast, undefined, `${k} has no gathering perk`);
  }
  const m = new Match({ seed: 5, soldiers: 0, settings: { workers: false } });
  const join = (race) => { const c = m.addClient(() => {}); m.message(c, { t: 'join', deploy: true, name: race, race, team: 0, role: 'soldier', profession: 'herald', loadout: { primary: 'carbine', mender: false, grenades: false } }); return c.player; };
  const t = join('terran'), g = join('graven');
  assert.equal(m.reduce('actionParam', 4, t, GATHER_ID, 'cast'), SYNERGIES['terran.herald'].tweaks.action[GATHER_ID].cast);
  assert.equal(m.reduce('actionParam', 4, g, GATHER_ID, 'cast'), 4);
});

test('server config: ECONOMY and CONSTRUCTION environment variables, validated', () => {
  assert.equal(loadConfig({}).economy, 'gathered');
  assert.equal(loadConfig({}).construction, 'sites');
  assert.equal(loadConfig({ ECONOMY: 'classic', CONSTRUCTION: 'AUTO' }).economy, 'classic');
  assert.equal(loadConfig({ ECONOMY: 'classic', CONSTRUCTION: 'AUTO' }).construction, 'auto');
  assert.equal(loadConfig({ ECONOMY: 'gold' }).economy, 'gathered');
});

test('AI-only balance (seed 3, 10 min): both teams earn a real share from gathering, workers on both sides deliver comparably', () => {
  const m = new Match({ seed: 3, soldiers: 5 });
  secs(m, 600);
  const g = m.gathering.stats, w = m.workers.stats.byTeam;
  for (const t of [0, 1]) {
    const i = g.income[t], gathered = i.soldier + i.worker;
    assert.ok(gathered > 0.25 * (gathered + i.passive), `team ${t}: gathered ${gathered} vs passive ${Math.round(i.passive)}`);
    assert.ok(i.worker > 0 && i.soldier > 0, `team ${t}: workers and soldiers both deliver`);
  }
  const lo = Math.min(w[0].delivered, w[1].delivered), hi = Math.max(w[0].delivered, w[1].delivered);
  assert.ok(lo >= 0.6 * hi, `worker deliveries ${w[0].delivered} / ${w[1].delivered}`);
  assert.ok(!m.over, 'no match ends in 10 minutes');
});
