// Headless AI-vs-AI match: every seat is a bot, both commanders are AI. Prints a status line
// per minute and a summary, and exits non-zero if the simulation throws or (with --expect-end)
// the match has no winner. Use it to check balance and catch regressions after changing rules.
// Gear lines (also with --quiet) show crates spawned and looted, items picked up, abilities used,
// each team's average bot gear rating and the AI commanders' modules. Alien lines show, per team, aliens killed
// (raiders among them), nests cleared, the team alien level and perk cards, the AI commander's hunting parties and
// raid defences, personal perk levels, build signatures (top two tags), keystones, build diversity, bot rerolls and personal XP by source, and the Tyrant's kill time; the actions line counts the
// actions bots used, by id; the melee line counts melee spawns, swings and hits, lunges, staggers; the lanes line names the hub and counts gate walls standing, climbs refused, Breach Ram carriers, ram and launcher structure damage and Breaching Blows (§8.7); the outposts line counts soldier kills within 25 m of an abandoned outpost; the camps line counts Brood camp kills, camps cleared, loot dropped by tier and the damage the camp bosses reflected (N.5); the bot camps line counts camp hunts, mobs pulled, camps cleared by parties, camp kills by bots, reflect flees and bot deaths right after a reflected hit, and the kiting line disengages and ranged stalls (N.5b / N.2b); the lure and nests lines count Lures (by site), lured kills, splash alerts, drops, quiet camp kills, camp assists, bot nest hunts, gated nest calls and nest loot (N.5c), and the kill range line nest and camp kills by soldiers by the killer's distance to the creature (<40, 40-80, >80 m) and the retaliations (A.5); the stamina line counts sprints started, sprints that ran dry and clamped reports (N.7); the recall line counts Recall Beacons bought, used, arrived, cancelled and refused (N.9); the vision line counts Scout Beacons bought, planted, found by the enemy, destroyed and expired, and what the fog filter kept from the team-0 spectator (B.1); the ai vision line counts the AI commander's wave targets taken from memory, its scouting trips, flank scouts, the bots' beacon plans and plantings by spot quality, enemy beacons killed by bots and aims or engages refused on unseen enemies (B.3); the comms line counts team commands issued (by kind and sender role; direct commands, bot calls), conflicts (replaced, ignored, refused) and field commanders (N.10a), and the bot comms line call-outs, order lines and acks sent, commands obeyed and declined, and the AI commander's commands (N.10b), and the marks line focus marks placed (by role, by bots, by the AI commander, from focus commands), how they ended, marked targets killed, bot obedience rolls and the auto-focus switches (N.10d); the field AI line counts the AI commander's field decisions per team: window ops (attack, defend, predicted before the announcement and right), waves committed (on time when 2+ soldiers stood at the field as it opened), field guards, strikes, surges and marks at fields, pad builds and the pad builds it held back, and the bots that left a window to heal and came back to it (P3.6); the pace line gives the match length and soldier kills per minute (B.3); the vault line shows, per team, when the AI commander's Vault was finished, how many it placed (on field pads) and lost, what it holds, items banked, withdrawn and spilled, and the bots' vault jobs (P4.3); the aim line gives shots and hits of guns, swings and how many landed, and the damage dealt.
// The roles lines (N.1d) show, per profession role, the bots, their kills / deaths / damage and the role's key actions
// (taunts, heals, resurrects, buffs, bursts, pet summons and mode commands), and the bots' trips to the stronghold services.
//
//   node tools/sim.mjs [--seed 7] [--minutes 45] [--soldiers 5] [--skill 0.5] [--quiet] [--expect-end]
//                      [--profile]   (per-phase p95/max and the slowest ticks' phase breakdown)
//                      [--record DIR]   (saves the match as DIR/seed-N.replay.gz, to watch on the Replays page, and its figures as DIR/seed-N.json, for tools/balance.mjs)
//                      [--map passes|braid]   (the lane layout)
//                      [--budget N] [--sandbox] [--fields 0|3|5] [--no-workers]   (match settings: gear budget, sandbox mode, Control Fields off / forced size, no hired workers)

import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS } from '../shared/game/data.js';
import { SYSTEMS } from '../shared/game/systems/index.js';
import { loadoutRating } from '../shared/game/items.js';
import { pperkSummary } from './pperk-summary.mjs';
import { roleOf } from '../shared/game/bot-roles.js';
import { isMelee } from '../shared/game/melee-data.js';
import { botStats } from '../shared/game/bot-camps.js';
import { Bot } from '../shared/game/bots.js';
import { vaultBotStats } from '../shared/game/bot-vault.js';
import { CAMPS } from '../shared/game/camps-data.js';
import { saveRecording } from './record.mjs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : def; };
const flag = (name) => args.includes(`--${name}`);
const seed = opt('seed', 7), minutes = opt('minutes', 45), soldiers = opt('soldiers', 5), skill = opt('skill', 0.5);
const quiet = flag('quiet'), profile = flag('profile');
const settings = { gearBudget: opt('budget', 0), sandbox: flag('sandbox'), workers: !flag('no-workers'), draft: true, map: args.includes('--map') ? args[args.indexOf('--map') + 1] : 'passes' }; // draft: the end-of-match draft runs after the result (P5.3)
if (flag('no-extras')) settings.extras = false; // §17.20 off: everybody carries guns, no profession extras
if (args.includes('--fields')) settings.fields = opt('fields', 1) === 0 ? false : opt('fields', 1) === 3 || opt('fields', 1) === 5 ? opt('fields', 1) : true; // P3.1: --fields 0 = no Control Fields, 3 or 5 = that many

// Alien instrumentation: a probe system that watches alien kills (nests cleared, raiders, the Tyrant).
const alien = { kills: [0, 0], raiders: [0, 0], nests: [{}, {}], tyrant: null, nestAlive: new Map() };
const outpostFights = { kills: 0, total: 0, per: {} };
const meleeSpawns = [0, 0]; // soldiers that spawned with their unit's weapon in hand, per team (N.2a)
const extraRanks = {}, seenRank = new Map(); let gunShots = 0; // §17.20
const units = [[0, 0, 0], [0, 0, 0]], unitKills = [0, 0, 0], firstUnit = [null, null, null]; // deploys per team and tier, kills of soldiers per tier (§17.19)
const ram = { spawns: [0, 0], dmg: [0, 0], launcher: [0, 0] }; // §8.7: Breach Ram carriers and structure damage by the ram and the Siege Launcher, per team
const campBots = { bossKills: 0, mobKills: 0, reflectDeaths: 0, reflectHits: 0 };
// A.5: nest and camp kills by soldiers, by the killer's distance to the creature (range bands, m) and by its distance to home.
const BANDS = [40, 80];
const bandOf = (d) => (d < BANDS[0] ? 0 : d < BANDS[1] ? 1 : 2);
const rangeKills = { nest: [0, 0, 0], camp: [0, 0, 0], beyondLeash: 0, retalKills: 0 }; // N.5b: camp kills by bots, bot deaths soon after a reflected hit
const dealt = { all: 0, soldiers: 0 }; // damage by soldiers
const probe = (match) => ({
  id: 'sim-probe',
  modifyPlayerDamage(dmg, v, attacker, weapon) {
    if (weapon === 'reflect' && v.bot) { v.simReflectAt = match.time; campBots.reflectHits++; }
    if (attacker?.arsenal && attacker !== v && attacker.team !== v.team && dmg > 0) { dealt.all += dmg; dealt.soldiers += dmg; }
    return dmg;
  },
  modifyEntityDamage(dmg, e, attacker) { if (attacker?.arsenal && dmg > 0) dealt.all += dmg; return dmg; },
  modifyStructureDamage(dmg, s, attacker) {
    if (attacker?.arsenal && attacker.team !== s.team && dmg > 0) {
      dealt.all += dmg;
      if (attacker.arsenal.cur === 'ram') ram.dmg[attacker.team] += dmg; else if (attacker.arsenal.cur === 'launcher') ram.launcher[attacker.team] += dmg;
    }
    return dmg;
  },
  onAttack(a, id, result, info) { if (a?.arsenal && WEAPONS[info?.weapon]?.mag) gunShots++; },
  onSpawn(p) { units[p.team][p.unit - 1]++; firstUnit[p.unit - 1] ??= m.time; if (p.arsenal && isMelee(p.arsenal.items[0])) meleeSpawns[p.team]++; if (p.arsenal?.items.includes('ram')) ram.spawns[p.team]++; },
  onKill(victim, killer) {
    if (killer?.unit && killer.team !== victim.team) unitKills[killer.unit - 1]++;
    if (victim.bot && match.time - (victim.simReflectAt ?? -99) < 8) campBots.reflectDeaths++;
    outpostFights.total++;
    const o = victim.pos && match.outposts?.near(victim.pos.x, victim.pos.z, 7); // within 25 m of an outpost's centre
    if (o) { outpostFights.kills++; outpostFights.per[o.id] = (outpostFights.per[o.id] || 0) + 1; }
  },
  onAlienKilled(a, killer, team) {
    if ((a.camp || a.nest) && killer?.pos) {
      rangeKills[a.camp ? 'camp' : 'nest'][bandOf(Math.hypot(killer.pos.x - a.pos.x, killer.pos.z - a.pos.z))]++;
      if (a.retalBy === killer) rangeKills.retalKills++;
      const home = a.camp ? match.camps.byId(a.camp) : match.aliens.nestOf(a);
      const leash = a.camp ? (a.campRole === 'boss' ? CAMPS.leash.boss : CAMPS.leash.mob) : (a.def.leash || 75);
      if (home && Math.hypot(killer.pos.x - home.x, killer.pos.z - home.z) > leash) rangeKills.beyondLeash++;
    }
    if (a.camp && killer?.bot) { if (a.campRole === 'boss') campBots.bossKills++; else campBots.mobKills++; }
    if (team !== 0 && team !== 1) return;
    alien.kills[team]++;
    if (!a.nest && !a.parent && a.type !== 'tyrant') alien.raiders[team]++;
    if (a.type === 'tyrant') alien.tyrant = { team, time: match.time };
    if (a.nest && alien.nestAlive.get(a.nest) !== false && match.aliens.nests().find((n) => n.id === a.nest)?.alive === false) {
      alien.nestAlive.set(a.nest, false);
      const kind = match.aliens.nests().find((n) => n.id === a.nest).kind;
      alien.nests[team][kind] = (alien.nests[team][kind] || 0) + 1;
    }
  },
  tick() {
    if (match.extras && match.tickCount % 20 === 0) for (const p of match.players.values()) { const n = match.extras.rank(p); for (let k = (seenRank.get(p) ?? 0) + 1; k <= n; k++) (extraRanks[k] ??= []).push(match.time); seenRank.set(p, n); }
    if (match.tickCount % 20 || !match.aliens) return;
    for (const n of match.aliens.nests()) if (n.alive) alien.nestAlive.set(n.id, true);
  },
});
const m = new Match({ seed, soldiers, skill, settings, systems: [...SYSTEMS, probe], log: quiet ? () => {} : (s) => console.log(`  [match] ${s}`) });

const recordTo = args.includes('--record') ? args[args.indexOf('--record') + 1] : null;
const recording = recordTo ? saveRecording(m, recordTo, `seed-${seed}`, { skill }) : null;

// --profile: per-phase timing. Wraps the match phases on the instance; each tick's phase times are kept so the report can
// show per-phase p95 / max and the phase breakdown of the slowest ticks.
const phase = {}; // name -> ms this tick
const phaseAll = {}; // name -> [ms per tick]
if (profile) {
  const timed = (obj, key, name) => {
    const f = obj[key];
    obj[key] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { phase[name] = (phase[name] || 0) + performance.now() - t; } };
  };
  for (const k of ['flushNav', 'updateStructures', 'updateProjectiles', 'updateStrikes', 'snapshot', 'unstick']) timed(m, k, k);
  timed(m.combat, 'tick', 'combat.tick');
  for (const t of m.teams) timed(t.ai, 'update', 'ai.update');
  timed(Bot.prototype, 'update', 'bot.update');
  const hook = m.hook;
  m.hook = function (name, ...a) {
    if (name !== 'tick') return hook.call(this, name, ...a);
    for (const s of this.systems) if (s.tick) { const t = performance.now(); s.tick(...a); phase[`sys.${s.id}`] = (phase[`sys.${s.id}`] || 0) + performance.now() - t; }
  };
}
const counts = {};
const client = m.addClient((msg) => {
  counts[msg.t] = (counts[msg.t] || 0) + 1;
  if (msg.t === 'alert' && /raid/i.test(msg.m)) counts.raid = (counts.raid || 0) + 1;
});
client.player = { team: 0, id: -1 }; // a spectator: receives team-0 messages and snapshots

// Gear instrumentation: wrap the inventory and abilities calls the bots make.
const gear = { spawned: {}, looted: {}, picked: [0, 0], used: {} };
const inc = (o, k) => { o[k] = (o[k] || 0) + 1; };
const inv = m.inventory, ab = m.abilities;
if (inv) {
  const { pickup } = inv;
  inv.pickup = (p, id, uid) => {
    const c = inv.crates.get(Number(id));
    const r = pickup(p, id, uid);
    if (r === null) { gear.picked[p.team]++; inc(gear.looted, c.kind); }
    return r;
  };
}
if (ab && inv) {
  const { use } = ab;
  ab.use = (p, kind, d) => {
    const item = kind === 'program' ? inv.programOf(p) : inv.utilityOf(p);
    const r = use(p, kind, d);
    if (r === null && item) inc(gear.used, item.base.split('.')[1]);
    return r;
  };
}
const fmt = (o) => Object.entries(o).sort().map(([k, v]) => `${k}×${v}`).join(' ') || '-';
const avgRating = (team) => {
  const bots = [...m.players.values()].filter((p) => p.team === team && p.bot);
  return bots.length && inv ? (bots.reduce((s, p) => s + loadoutRating(inv.equipped(p)), 0) / bots.length).toFixed(1) : '0';
};
const gearLine = () => `  gear: crates ${fmt(gear.spawned)} | looted ${fmt(gear.looted)} | picked up t0 ${gear.picked[0]} t1 ${gear.picked[1]} `
  + `| avg bot rating t0 ${avgRating(0)} t1 ${avgRating(1)}\n  abilities: ${fmt(gear.used)}`;
const modulesLine = () => m.teams.map((t) => {
  const mods = t.ai?.modules?.() || [];
  return `  AI modules team ${t.id}: ${mods.map((it) => `${it.base.split('.')[1]}:T${it.tier}`).join(' ') || '-'} (rating ${loadoutRating(mods)})`;
}).join('\n');

const alienLines = () => m.teams.map((t) => {
  const id = t.id, ai = t.ai?.stats ?? {};
  const cards = m.perks ? m.perks.owned(id).join(' ') || '-' : '-';
  const soldiersOf = [...m.players.values()].filter((p) => p.team === id && p.role === 'soldier');
  const lv = m.pperks ? soldiersOf.map((p) => m.pperks.level(p)) : [];
  const ps = m.pperks ? pperkSummary(m, soldiersOf) : null;
  return `  aliens team ${id}: killed ${alien.kills[id]} (raiders ${alien.raiders[id]}) | nests cleared ${fmt(alien.nests[id])} `
    + `| alien level ${m.perks?.level(id) ?? '-'} | cards ${cards}`
    + (m.tamer ? ` | tamed broods ${m.tamer.stats.broods[id]} | supply drops ${m.requisition.stats.drops[id]} | blitz instant relays ${m.blitz.stats.instant[id]} (AI placed ${m.blitz.stats.aiBuilt[id]})\n` : '\n')
    + `  AI team ${id}: hunting parties ${fmt(ai.parties || {})} | raid defences ${ai.raids || 0}\n`
    + `  pperks team ${id}: levels ${lv.join(' ') || '-'} (avg ${lv.length ? (lv.reduce((a, b) => a + b, 0) / lv.length).toFixed(1) : 0})`
    + (ps ? ` | builds ${ps.builds.join(' ')} | keystones ${fmt(ps.keystones)} | diversity ${ps.diversity}/${soldiersOf.length} | rerolls ${ps.rerolls}` : '')
    + (ps && id === 1 ? `\n  pperks xp by source (both teams): ${fmt(Object.fromEntries(Object.entries(m.pperks.xpStats).map(([k, v]) => [k, Math.round(v)])))}` : '');
}).join('\n') + `\n  tyrant: ${alien.tyrant ? `killed by team ${alien.tyrant.team} at ${Math.round(alien.tyrant.time)}s` : 'alive'} | raids ${counts.raid || 0} | threat ${m.threat ?? '-'}`;
const outpostLine = () => {
  const list = m.outposts?.list || [];
  const share = list.length * 25 * 25 / ((m.map.radius - 55) ** 2); // fraction of the playable disc within 25 m of an outpost
  return `  outposts: ${list.length} on the map | soldier kills within 25 m of one ${outpostFights.kills} of ${outpostFights.total} `
    + `(${outpostFights.total ? Math.round(100 * outpostFights.kills / outpostFights.total) : 0}%, ${Math.round(share * 100)}% of the ground) | by outpost ${fmt(outpostFights.per)}`;
};
const campsLine = () => {
  const c = m.camps?.stats;
  if (!c) return '  camps: none';
  const tiers = (o) => Object.entries(o).filter(([, n]) => n).map(([k, n]) => `T${k}×${n}`).join(' ') || '-';
  const list = m.camps.list();
  const clears = (c.clearsByTeam ?? [0, 0]).join(' / ');
  const items = (c.campItemsByTeam ?? [0, 0]).join(' / ');
  return `  camps: ${list.length} on the map (${list.filter((x) => x.state === 'cleared').length} cleared now) | mobs killed ${c.mobKills}, bosses ${c.bossKills}, camps cleared ${c.cleared} (t0/t1 ${clears}) `
    + `| camp items ${c.campItems ?? 0} (t0/t1 ${items}) | loot: mobs ${tiers(c.drops)}, bosses ${tiers(c.bossDrops)} | reflect dealt ${Math.round(c.reflected)} in ${c.reflectHits} hits (${c.reflectCapped} capped)`;
};
const botCampsLine = () => {
  const b = botStats(m), parties = m.teams.map((t) => t.ai?.stats?.camps ?? 0).join(' / ');
  return `  bot camps: hunts started ${b.campHunts} (AI commander parties ${parties}, behind farms ${b.farmSquads ?? 0}, self-formed ${b.campHuntsSelf}; ended: ${fmt(b.ends)}) | mobs pulled ${b.mobsPulled} `
    + `| camps cleared by hunting parties ${b.campsCleared} | camp kills by bots: mobs ${campBots.mobKills}, bosses ${campBots.bossKills} | camp crates looted ${b.campLoot} `
    + `| reflect: flees ${b.reflectFlees}, hits on bots ${campBots.reflectHits}, bot deaths within 8 s of one ${campBots.reflectDeaths}\n`
    + `  kiting: disengages ${b.kites} (${b.kiteCover} to cover)`;
};
const rangeLine = () => {
  const f = (b) => `<${BANDS[0]} m ${b[0]}, ${BANDS[0]}-${BANDS[1]} m ${b[1]}, >${BANDS[1]} m ${b[2]}`;
  const R = m.aliens?.retalStats ?? {};
  return `  kill range (A.5): nest kills ${f(rangeKills.nest)} | camp kills ${f(rangeKills.camp)} | killer beyond the leash ${rangeKills.beyondLeash} `
    + `| retaliations ${R.started ?? 0} (nest ${R.nest ?? 0}, camp ${R.camp ?? 0}), refreshed ${R.refreshed ?? 0}, creatures joined ${R.joined ?? 0}, kills by a creature's retaliation target ${rangeKills.retalKills}`
    + `\n  alien hits on deployed: walls ${m.aliens?.deployedStats?.wall ?? 0}, decoys ${m.aliens?.deployedStats?.decoy ?? 0}`;
};
const lureLine = () => {
  const L = m.lure?.stats;
  if (!L) return '  lure: none';
  const b = botStats(m), cs = m.aliens?.callStats ?? {}, cm = m.camps?.stats ?? {}, nr = m.nestRewards?.stats ?? {};
  return `  lure (N.5c): ${L.lures} lures (bots ${L.botLures}; camp ${L.byKind.camp}, home ${L.byKind.home}, flank ${L.byKind.flank}) | lured kills ${L.kills} (bots ${L.botKills}) `
    + `| alerts ${L.alerts}, drops ${L.drops}, bot refusals ${b.lureRefused} | quiet camp kills ${cm.quietKills ?? 0}, camp assists ${cm.assists ?? 0}, evaded hits ${cm.evaded ?? 0}\n`
    + `  nests (N.5c): bot nest hunts ${b.nestHunts}, nests cleared by them ${b.nestsCleared}, solo camp parties ${b.soloParties} | calls ${cs.calls ?? 0}, joined ${cs.joined ?? 0}, nest entries ${cs.entered ?? 0} `
    + `| nest kills ${JSON.stringify(nr.kills ?? {})}, nest crates ${nr.crates ?? 0}`;
};
const staminaLine = () => {
  const s = m.stamina?.stats;
  if (!s) return '  stamina: none';
  return `  stamina (N.7): ${s.sprints} sprints (bots ${s.botSprints}) | bots stopped tired ${s.botTired}, ran dry ${s.exhausted} | ${Math.round(s.sprintSeconds)} s sprinted | ${s.rejected} reports clamped`;
};
const deathDropLine = () => {
  const d = m.inventory?.deathDropStats;
  if (!d) return '  death drop: none';
  const f = (n) => (Math.round(n * 100) / 100);
  return `  death drop (D.1): ${d.deaths} deaths, ${d.drops} items dropped (${f(d.drops / Math.max(1, d.deaths))} per death) | mean rating dropped ${f(d.ratingSum / Math.max(1, d.drops))} | picked up by others ${d.byOthers}, by the victim ${d.byVictim} (${Math.round(100 * d.byOthers / Math.max(1, d.drops))}% of drops taken by others)`;
};
const servicesLine = () => `  services: ${m.healTicks || 0} stronghold auto-heal soldier-ticks (soldiers regaining hp near their own stronghold)`;
const lockerLine = () => {
  const L = m.locker?.stats;
  if (!L) return '  locker: none';
  const t = L.teams.map((x) => `${x.put}/${x.taken}`).join(' | ');
  return `  locker (N.5d): ${L.put} put, ${L.taken} taken, ${L.reserved} reserved, ${L.expired} expired | per team put/taken ${t} | in lockers now ${m.locker.list(0).length} + ${m.locker.list(1).length}`;
};
const professionsLine = () => {
  const per = [0, 1].map((t) => fmt(m.professions?.counts(t) ?? {}));
  const acts = Object.entries(m.professions?.used ?? {}).reduce((n, [, v]) => n + v, 0);
  return `  professions: team 0 ${per[0]} | team 1 ${per[1]} | signature actions used ${acts} (${fmt(m.professions?.used ?? {})})`;
};
const rolesLines = () => {
  const used = m.professions?.used ?? {};
  const n = (...ids) => ids.reduce((a, id) => a + (used[id] || 0), 0);
  const per = {};
  const rs = { trips: 0, visits: 0, swaps: 0, refits: 0, petCommands: 0 };
  for (const p of m.players.values()) {
    if (!p.bot) continue;
    const r = roleOf(p) ?? '-';
    const o = per[r] ??= { bots: 0, k: 0, d: 0, dmg: 0 };
    o.bots++; o.k += p.kills; o.d += p.deaths; o.dmg += p.damage;
    for (const k of Object.keys(rs)) rs[k] += p.bot.roleStats?.[k] ?? 0;
  }
  const key = {
    tank: `taunts ${n('prof.aegis.provoke')} stances ${n('prof.aegis.stance')} second winds ${n('prof.aegis.secondwind')}`,
    healer: `heals ${n('prof.lifewright.mend')} HoTs ${n('prof.lifewright.renewal')} resurrects ${n('prof.lifewright.resurrect')}`,
    support: `chants ${n('prof.herald.chant')} exposes ${n('prof.herald.expose')} fleetfoots ${n('prof.herald.fleet')}`,
    damage: `frenzies ${n('prof.ravager.frenzy')} rends ${n('prof.ravager.execute')} steady ${n('prof.deadeye.steady')} pinpoints ${n('prof.deadeye.pinpoint')}`,
    pet: `pet summons ${n('prof.beastcaller.summon', 'prof.dronewright.deploy')} (pets ${m.pets?.stats.summoned ?? 0} summoned, ${m.pets?.stats.killed ?? 0} killed) mode commands ${rs.petCommands}`,
  };
  const rows = Object.keys(key).map((r) => {
    const o = per[r] ?? { bots: 0, k: 0, d: 0, dmg: 0 };
    return `  role ${r}: ${o.bots} bots k${o.k} d${o.d} dmg${Math.round(o.dmg)} | ${key[r]}`;
  });
  rows.push(`  services trips: ${rs.trips} started, ${rs.visits} visits, ${rs.swaps} loadout swaps, ${rs.refits} gear refits`);
  return rows.join('\n');
};
const meleeLine = () => {
  const c = m.combat?.stats ?? {}, me = m.melee?.stats ?? {};
  return `  melee/ranged: melee soldiers spawned t0 ${meleeSpawns[0]} t1 ${meleeSpawns[1]} | melee swings ${c.meleeSwings ?? 0} (hits ${c.meleeHits ?? 0}) `
    + `| lunges ${me.dashes ?? 0}, staggers ${me.staggers ?? 0} (stuns ${me.stuns ?? 0})`;
};
const laneLine = () => {
  if (!m.map.lanes) return '  lanes: open map';
  const gateWalls = [0, 1].map((t) => [...m.structures.values()].filter((s) => s.team === t && s.type === 'wall'
    && m.lanes.gates(t).some((g) => Math.hypot(s.x - g.x, s.z - g.z) < 40)).length);
  return `  lanes (DESIGN 8.7): ${m.map.lanes.name}, gate walls standing t0 ${gateWalls[0]} t1 ${gateWalls[1]}, climbs refused ${m.lanes.stats.refused} `
    + `| Breach Ram carriers spawned t0 ${ram.spawns[0]} t1 ${ram.spawns[1]}, ram structure damage t0 ${Math.round(ram.dmg[0])} t1 ${Math.round(ram.dmg[1])} `
    + `(launcher t0 ${Math.round(ram.launcher[0])} t1 ${Math.round(ram.launcher[1])}), breaching blows ${m.melee?.stats.breaches ?? 0}`
    + (m.map.lanes.layout === 'braid' ? ` | at enemy rear gates t0 ${m.lanes.stats.postern[0]} t1 ${m.lanes.stats.postern[1]}, back road waves ${[0, 1].map((t) => m.teams[t].ai?.stats.backRoads ?? 0).join(' / ')}` : '');
};
// P4.3: each team's Vault (built when, placed / lost by the AI commander, items in it now) and the bots' banking.
const vaultLine = () => {
  const v = m.vault?.stats;
  if (!v) return '  vault: none';
  const b = vaultBotStats(m);
  const team = (t) => {
    const a = m.teams[t].ai?.stats?.vault ?? { placed: 0, pads: 0, lost: 0, built: [] }, x = v.byTeam[t];
    const built = a.built.map((s) => `${(s / 60).toFixed(1)} min`).join(', ') || 'never';
    return `team ${t} built ${built} (placed ${a.placed}, on pads ${a.pads}, lost ${a.lost}), ${m.vault.usable(t) ? 'up' : 'down'}, holds ${m.vault.list(t).length}/${m.vault.cap(t)}, banked ${x.banked}, withdrawn ${x.withdrawn}, spilled ${x.spilledItems}`;
  };
  return `  vault (P4.3): ${team(0)} | ${team(1)} | destroyed ${v.destroyed} | bot jobs ${b.jobs} (banks ${b.banks}, withdraws ${b.withdraws}, refused ${b.refused}, gave up ${b.gaveUp}, called off ${b.calledOff}), channels broken ${v.cancelled} (${fmt(v.why)})`;
};
const actionsLine = () => {
  const used = {};
  for (const p of m.players.values()) for (const [id, n] of Object.entries(p.bot?.used ?? {})) used[id] = (used[id] || 0) + n;
  return `  actions: ${fmt(used)}`;
};

const t0 = performance.now();
let lastLog = 0, slowest = 0, slow = 0, lastCrate = 0;
const tickMs = [], spikes = [];
const discAt = [];   // U.4: discovered locations and explored share of each team at every full minute
let discMin = 0;
for (let i = 0; i < minutes * 60 * 20 && !m.over; i++) {
  const a = performance.now();
  m.tick(0.05);
  const ms = performance.now() - a;
  if (inv) for (const c of inv.crates.values()) if (c.id > lastCrate) { lastCrate = c.id; inc(gear.spawned, c.kind); }
  slowest = Math.max(slowest, ms);
  tickMs.push(ms);
  if (profile) { for (const k of new Set([...Object.keys(phase), ...Object.keys(phaseAll)])) (phaseAll[k] ??= new Float32Array(minutes * 1200 + 1))[i] = phase[k] || 0; if (ms > (spikes[spikes.length - 1]?.[0] ?? 0) || spikes.length < 12) { spikes.push([ms, i, { ...phase }]); spikes.sort((x, y) => y[0] - x[0]); spikes.length = Math.min(spikes.length, 12); } for (const k in phase) delete phase[k]; }
  if (ms > 30) slow++;
  if (m.vision?.discoverOn && m.time >= (discMin + 1) * 60) { discMin++; discAt.push([0, 1].map((t) => `${m.vision.discovered(t).length}/${Math.round(m.vision.exploredShare(t) * 100)}%`)); }
  if (!quiet && m.time - lastLog >= 60) {
    lastLog = m.time;
    console.log(`t=${Math.round(m.time)}s`);
    for (const t of m.teams) {
      const ss = [...m.structures.values()].filter((s) => s.team === t.id);
      const tally = {};
      for (const s of ss) tally[s.type] = (tally[s.type] || 0) + 1;
      console.log(`  team ${t.id}: flux ${Math.floor(t.flux)} stronghold ${Math.round(t.stronghold.hp)} kills ${t.kills} `
        + `order ${t.order?.kind || '-'} ${Object.entries(tally).map(([k, v]) => `${k}×${v}`).join(' ')}`);
    }
    console.log(gearLine());
    console.log(vaultLine());
    console.log(deathDropLine());
    console.log(alienLines());
  }
}
// P5.3: after the result the winners draft the pool (bots and the AI commander pick by value); the match clock stops, so tick it until the draft is done.
let draftTicks = 0;
while (m.over && m.draft?.on && !m.draft.done && draftTicks++ < 20 * 60 * 30) m.tick(0.05);
const wall = Math.round(performance.now() - t0);
if (recording) console.log(recording.close() ? `recorded ${recording.file}` : 'not recorded: the match did not end');
console.log(m.over ? `RESULT winner=team${m.over.winner} time=${Math.round(m.over.time)}s` : `RESULT no winner after ${minutes} min`);
console.log(gearLine());
console.log(modulesLine());
console.log(`  modules: Window Intel early field windows ${(m.fields?.stats.early ?? [0, 0]).join('/')} | Deep Scan lists sent ${(m.moduleStats?.scans ?? [0, 0]).join('/')} (nests ${(m.moduleStats?.nests ?? [0, 0]).join('/')}, most crates ${(m.moduleStats?.crates ?? [0, 0]).join('/')})`);
console.log(alienLines());
console.log(actionsLine());
console.log(professionsLine());
console.log(rolesLines());
console.log(meleeLine());
const gs = m.guard?.stats ?? {};
console.log(`  units: deployed t0 ${units[0].join('/')} t1 ${units[1].join('/')} (first at ${firstUnit.map((t) => (t === null ? '-' : `${Math.round(t)}s`)).join(' ')}) | soldier kills by tier ${unitKills.join('/')} | swings ${gs.swings} hit ${gs.hits} guarded ${gs.fresh} held ${gs.held} broken ${gs.broken} missed ${gs.missed} stopped ${gs.stopped} bites softened ${gs.bites}`);
if (m.extras) {   // DESIGN §17.20: ranks reached and how often each profession's moves were used
  const who = [...m.players.values()].filter((p) => p.role === 'soldier'), E = Object.entries(extraRanks);
  console.log(`  extras: professions t0 ${who.filter((p) => !p.team).map((p) => `${p.prof} ${m.extras.rank(p)}`).join(', ')} | t1 ${who.filter((p) => p.team).map((p) => `${p.prof} ${m.extras.rank(p)}`).join(', ')} | ranks opened ${E.map(([n, t]) => `${n}: ${t.length}x, median ${Math.round(t.sort((x, y) => x - y)[t.length >> 1] / 6) / 10} min`).join('; ')} | moves ${Object.entries(m.extras.used).map(([k, n]) => `${k.slice(6)} ${n}`).join(', ') || 'none'} | compelled ${m.extras.compelled()} | siege rockets ${m.pets?.stats?.rockets ?? 0} | gun shots ${gunShots}`);
}
console.log(laneLine());
console.log(outpostLine());
console.log(campsLine());
console.log(botCampsLine());
console.log(lureLine());
console.log(rangeLine());
console.log(servicesLine());
console.log(lockerLine());
console.log(vaultLine());
console.log(deathDropLine());
const draftLine = () => {
  const d = m.draft;
  if (!d?.on) return '  draft: off';
  const s = d.stats, r = d.result();
  const rated = (r?.picks ?? []).length;
  const fates = {};
  for (const b of r?.brought ?? []) fates[b.fate] = (fates[b.fate] || 0) + 1;
  return `  draft (P5.3): ${d.done ? 'done' : `STUCK in ${d.phase}`} in ${s.seconds} s | pool ${s.pool} (found ${s.poolFound}, brought ${s.poolBrought}) | drafters ${s.drafters} (${s.humans} people, ${s.bots} bots) `
    + `| contribution: ${s.contrib.captures} captures, ${s.contrib.defences} defences, ${s.contrib.aliens} alien kills, ${Math.round(s.contrib.healed)} hp healed, ${Math.round(s.contrib.repaired)} hp repaired, ${Math.round(s.contrib.dominance)} soldier dominance `
    + `| picks ${s.picks} (${s.auto} automatic, ${s.botPicks} by bots, ${rated} to keep) | brought items ${s.brought} (fates ${fmt(fates)}) | winner order ${m.draft.state().order.slice(0, 3).map((o) => `${o.name}:${o.score}`).join(' ') || '-'}`;
};
console.log(draftLine());
const featsLine = () => {
  const f = m.feats;
  if (!f) return '  feats: off';
  const r = f.result(), s = f.stats;
  const fams = {};
  for (const p of r.players) for (const a of p.awards) fams[a.family] = (fams[a.family] || 0) + 1;
  const top = Object.entries(s.byFeat).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, n]) => `${id}:${n}`).join(' ');
  return `  feats (P6.1): achieved ${s.done[0]} / ${s.done[1]} (team 0 / 1) | catalysts that would be awarded ${s.catalysts[0]} / ${s.catalysts[1]} (${s.wins[0] + s.wins[1]} for the win; ${s.withAny[0] + s.withAny[1]} of ${r.players.length} players earned some) | by family ${fmt(fams)} | top feats ${top || '-'}`;
};
console.log(featsLine());
const recallLine = () => {
  const s = m.recall?.stats;
  if (!s) return '  recall: none';
  return `  recall (N.9): ${s.bought} beacons bought (bots ${s.bot.bought}) | ${s.started} used (bots ${s.bot.started}), ${s.completed} arrived (bots ${s.bot.completed}), ${s.cancelled} cancelled, ${s.refused} refused | ${s.combatUses} started in combat`;
};
const commsLine = () => {
  const s = m.comms?.stats;
  if (!s) return '  comms: none';
  const kinds = Object.entries(s.byKind).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
  const b = m.botComms?.stats, f = m.focus?.stats;
  const fr = f ? Object.entries(f.byRole).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ') || 'none' : '';
  const roles = Object.entries(s.byRole).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(', ') || 'none';
  const lines = b ? Object.entries(b.byLine).map(([k, n]) => `${k} ${n}`).join(', ') || 'none' : '';
  return `  comms (N.10a/b): ${s.issued} commands issued (${kinds}; by ${roles}; ${s.direct} direct, ${s.calls} bot calls), conflicts resolved: ${s.replaced} replaced, ${s.ignored} ignored, ${s.refused} refused | field commanders ${s.appointed} appointed, ${s.revoked} revoked | permission ${m.teams.map((t) => m.comms.permOf(t.id)).join(' / ')}`
    + (b ? `\n  bot comms (N.10b): call-outs sent ${b.callouts}, order lines ${b.orderLines}, acks ${b.acks} (declines said ${b.declineLines}), dropped by rate ${b.dropped} | lines by type: ${lines} | bots heard ${b.heard}: obeyed ${b.obeyed}, declined ${b.declined}, joined a call ${b.joined} | bot calls ${b.botCalls}, field commander commands ${b.fieldCmds} | AI commander commands ${b.aiCommands} (clearcamp ${b.aiAssign.camp}, clearnest ${b.aiAssign.nest}), orders mirrored ${b.mirrored}` : '')
    + (f ? `\n  marks (N.10d): ${f.placed} placed (${f.squad} for one squad; ${m.squads?.stats.balanced ?? 0} bots moved to even the squads; ${fr}; ${f.botMarks} by bots, ${f.byRole.ai ?? 0} by the AI commander, ${f.fromCmd} from focus commands), ${f.refused} refused | ended: ${Object.entries(f.ended).map(([k, n]) => `${k} ${n}`).join(', ')} | marked targets killed ${f.markedKills} | bot obedience rolls ${f.rolls} (obeyed ${f.obeyed}), target picks raised ${f.preferred}` : '');
};
const gatherLine = () => {
  const s = m.gathering?.stats;
  if (!s) return '  gathering: none';
  const mins = Math.max(0.1, m.time / 60);
  const left = Math.round(m.gathering.seams.reduce((a, x) => a + x.stock, 0)), seamN = m.gathering.seams.length;
  const jobs = [...m.players.values()].reduce((a, q) => a + (q.bot?.roleStats?.gatherJobs ?? 0), 0);
  return `  gathering (N.6a): ${seamN} seams (${m.gathering.seams.filter((x) => x.kind === 'camp').length} rich), ${s.gathers} gathers (bots ${s.bot.gathers}, ${jobs} bot jobs), ore gathered ${s.gathered} (team 0 ${s.byTeam[0].gathered} / team 1 ${s.byTeam[1].gathered}) | `
    + `delivered ${s.delivered} in ${s.deliveries} trips (bots ${s.bot.delivered}; team 0 ${s.byTeam[0].delivered} / team 1 ${s.byTeam[1].delivered}; ${(s.delivered / mins).toFixed(0)} flux/min) | `
    + `lost on death ${s.lost} (bots ${s.bot.lost}), recovered ${s.recovered} (${s.stolen} stolen), expired ${s.expired}, interrupted ${s.interrupted} | stock left ${left}`;
};
const workersLine = () => {
  const s = m.workers?.stats;
  if (!s) return '  workers: none';
  if (!s.on) return '  workers (N.6b): off';
  const mins = Math.max(0.1, m.time / 60), b = s.byTeam;
  const hires = m.teams.map((t) => t.ai?.stats.hires ?? 0);
  return `  workers (N.6b): hired ${s.hired} (team 0 ${b[0].hired} / team 1 ${b[1].hired}; AI commanders ${hires[0]} / ${hires[1]}), killed ${s.killed} (${s.alienHits} Vey hits), fled ${s.fled}, alive ${m.workers.count(0)} / ${m.workers.count(1)} | `
    + `${s.gathers} gathers, ore ${s.gathered} (team 0 ${b[0].gathered} / team 1 ${b[1].gathered}) | delivered ${s.delivered} in ${s.deliveries} trips (team 0 ${b[0].delivered} / team 1 ${b[1].delivered}; ${(s.delivered / mins).toFixed(0)} flux/min) | lost on death ${s.lostOre}`;
};
console.log(staminaLine());
console.log(gatherLine());
if (m.soldierDepot) console.log(`  quartermaster: soldier depots ${m.soldierDepot.stats.placed} (bots ${m.soldierDepot.stats.bots}), ore packs bought ${m.gathering.stats.packs} (bots ${m.gathering.stats.bot.packs}), AI gather orders ${m.teams.map((t) => t.ai?.stats.gatherOrders ?? 0).join(' / ')}`);
console.log(workersLine());
// §17.21: production, the Warband, starfalls and assaults, per team.
const warLine = () => {
  const pr = m.production, wb = m.warband, sf = m.starfall?.stats, as = m.assault?.stats;
  if (!pr) return '  war room: none';
  const one = (t) => {
    const b = wb.stats.byTeam[t], ai = m.teams[t].ai?.stats.war ?? {}, sp = pr.stats.spent[t], sup = pr.supply(t);
    return `team ${t}: flux units ${sp.train} / research ${sp.research} / upgrades ${sp.upgrade} (${pr.stats.upgrades[t]}), tech ${pr.stats.research[t].map(([k, at]) => `${k}@${Math.round(at / 60)}`).join(' ') || 'none'}, `
      + `units ${b.trained} trained ${b.lost} lost, supply ${sup.used}/${sup.cap}, soldiers killed ${b.kills}, haulers killed ${b.workers}, structure damage ${Math.round(b.structDmg)}, AI orders ${ai.orders ?? 0}, `
      + `assaults ${as.called[t]} called ${as.pushed[t]} pushed (${as.pushed[t] ? (as.present[t] / as.pushed[t]).toFixed(1) : 0} present), scans ${as.scans[t]}, blackouts ${as.blackouts[t]}`;
  };
  return `  war room (§17.21): ${one(0)}\n    ${one(1)}\n    starfalls: ${sf.showers} showers, ${sf.rocks} rocks, ore mined ${Math.round(sf.mined)}, burnt out ${sf.expired}`;
};
console.log(warLine());
// §17.26 to §17.29: lodestones, feints, wiretaps and the Last Stand.
const gambitLine = () => {
  const L = m.lodestone?.stats, F = m.feint?.stats, W = m.wiretap?.stats, S = m.laststand?.stats;
  if (!L || !F || !W || !S) return '  gambits: none';
  const jobs = {};
  for (const p of m.players.values()) for (const [k, n] of Object.entries(p.bot?.roleStats.errands ?? {})) jobs[k] = (jobs[k] ?? 0) + n;
  const two = (a) => a.join('/');
  return `  gambits (§17.26-29): lodestones ${L.born} left, taken ${two(L.taken)}, thrown ${two(L.thrown)}, lost with their carrier ${two(L.lost)}, taken off the enemy ${two(L.returned)}, stars caught ${L.drags}, `
    + `enemy buildings struck ${two(L.hits)}, own ${two(L.own)} (strongholds ${L.strongholds}), landed on nothing ${L.misses}\n`
    + `    feints: runs recorded ${two(F.recorded)}, called ${two(F.called)}, echoes ${two(F.echoes)} (shot ${two(F.burst)}), seen through ${two(F.exposed)}, ran their course ${two(F.ran)}, warnings heeded ${two(m.teams.map((t) => t.ai?.stats.heeds ?? 0))}\n`
    + `    wiretaps: planted ${two(W.planted)}, found ${two(W.found)} (left in ${two(W.left)}), cut ${two(W.cut)}, run down ${W.expired}, lines heard ${two(W.lines)}, acted on ${two(W.heeded)}, false orders ${two(W.lies)}\n`
    + `    last stands: asked ${two(S.asked)}, gave up ${S.gave.map((g) => g.join('+') || 'nothing').join(' / ')}, damage kept off ${two(S.absorbed.map(Math.round))} | bot jobs ${Object.entries(jobs).map(([k, n]) => `${k} ${n}`).join(' ') || 'none'}`;
};
console.log(gambitLine());
const scentLine = () => {
  const C = m.scent?.stats, two = (a) => a.join('/');
  return C ? `  the brood's scent (§17.30): glands ${C.born.nest} from nests ${C.born.raid} from raids (${C.dried} dried out), taken ${two(C.taken)}, lost with their carrier ${two(C.lost)}, smeared ${two(C.smeared)}, noticed ${two(C.found)}, scrubbed ${two(C.scrubbed)}, `
    + `raids drawn ${two(C.raids)}, raids beaten ${two(C.beaten)}, assaults timed with one ${two(m.teams.map((t) => t.ai?.stats.rides ?? 0))}` : '  scent: none';
};
console.log(scentLine());
const constructionLine = () => {
  const s = m.construction?.stats;
  if (!s) return '  construction: none';
  const ai = m.teams.map((t) => t.ai?.stats ?? {});
  const bots = [...m.players.values()].reduce((a, p) => a + (p.bot?.roleStats.builds ?? 0), 0);
  return `  construction sites (N.6c): ${s.placed} placed (${s.opening} pre-built opening), ${s.finished} finished (${s.finishedByWorkers} by workers, ${s.finishedBySoldiers} by soldiers, ${s.finishedOther} other), ${s.cancelled} cancelled (${s.refunded} flux back) | `
    + `builder time ${s.workerSeconds.toFixed(0)} s workers / ${s.soldierSeconds.toFixed(0)} s soldiers (${bots} bot build casts), stalled ${s.stallSeconds.toFixed(0)} site-s, repaired ${s.repaired.toFixed(0)} hp (${s.repairedBySoldiers.toFixed(0)} by soldiers) | AI assigned ${ai[0].assigned ?? 0} / ${ai[1].assigned ?? 0}, open now ${m.construction.sites().length}`;
};
console.log(constructionLine());
// N.6d: where each team's flux came from, the depots and who delivered where, the bots on rich camp seams, repair costs.
const economyLine = () => {
  const g = m.gathering?.stats;
  if (!g) return '  economy: none';
  const r = (v) => Math.round(v);
  const fieldFlux = m.dominance?.stats?.flux ?? [0, 0];
  const inc = [0, 1].map((t) => {
    const i = g.income[t], kills = m.teams[t].kills * MATCH.killFlux, f = fieldFlux[t] ?? 0;
    const all = i.passive + i.soldier + i.worker + kills + f || 1;
    return `team ${t} passive ${r(i.passive)} (${r(i.passive / all * 100)}%) / soldiers ${r(i.soldier)} / workers ${r(i.worker)} (gathered ${r((i.soldier + i.worker) / all * 100)}%) / kills ~${r(kills)} / fields ${r(f)}`;
  });
  const depots = [0, 1].map((t) => [...m.structures.values()].filter((s) => s.team === t && s.type === 'depot' && s.progress >= 1).length);
  const ai = m.teams.map((t) => t.ai?.stats ?? {});
  const rs = { campSeamJobs: 0, escorts: 0 };
  for (const p of m.players.values()) for (const k of Object.keys(rs)) rs[k] += p.bot?.roleStats?.[k] ?? 0;
  const pt = g.points, cs = m.construction?.stats ?? {};
  return `  economy (N.6d): income ${inc.join(' | ')}\n`
    + `  depots (N.6d): AI placed ${ai[0].depots ?? 0} / ${ai[1].depots ?? 0}, standing ${depots.join(' / ')} | delivered at depots: soldiers ${pt.depot.soldier}, workers ${pt.depot.worker} (${pt.depot.n} trips) | at strongholds: soldiers ${pt.stronghold.soldier}, workers ${pt.stronghold.worker} (${pt.stronghold.n} trips) | `
    + `camp seams: ${rs.campSeamJobs} bot jobs, ${rs.escorts} escorts, ${r(g.byKind.camp ?? 0)} ore | AI worker target now ${m.teams.map((t) => t.ai?.workerTarget?.() ?? '-').join(' / ')}, gatherers moved ${ai[0].oreMoves ?? 0} / ${ai[1].oreMoves ?? 0} | repairs ${r(cs.repairFlux ?? 0)} flux for ${r(cs.repaired ?? 0)} hp, mender build ${r(cs.menderSeconds ?? 0)} s`;
};
console.log(economyLine());
console.log(recallLine());
const redeployLine = () => {
  const s = m.redeploy?.stats;
  if (!s) return '  redeploy: none';
  return `  redeploy (R.1): ${s.relaysBuilt} Field Relays finished | ${s.started} started (bots ${s.bot.started}), ${s.completed} arrived (bots ${s.bot.completed}; ${s.toRelay} to a relay, ${s.toStronghold} to the stronghold), ${s.cancelled} cancelled, ${s.refused} refused`;
};
console.log(redeployLine());
const visionLine = () => {
  const s = m.vision?.stats;
  if (!s) return '  vision: none';
  return `  vision (B.1): fog ${s.on ? 'on' : 'off'} | scout beacons bought ${s.bought} (bots ${s.bot.bought}), planted ${s.planted} (bots ${s.bot.planted}), refused ${s.refused} | `
    + `found by the enemy ${s.found}, lost again ${s.lost}, destroyed ${s.destroyed} (by soldiers ${s.killedBy.soldier}, other ${s.killedBy.other}), expired ${s.expired}, replaced ${s.replaced}, left ${s.left} | `
    + `spectator filter: structures revealed ${s.revealedStructures}, aliens revealed ${s.revealedAliens}, events dropped ${s.dropped}, deferred ${s.deferred} (told later ${s.flushed}), snapshots trimmed ${s.trimmed} (${s.rowsCut} rows cut)`;
};
console.log(visionLine());
if (m.report) console.log(`  report (§17.31): ${m.report.samples().length} graph points | awards ${m.report.awards().map((a) => `${a.id} ${a.name} ${a.v}`).join(', ') || 'none'} | deaths recapped ${m.report.stats.recaps}`);
if (m.vision?.discoverOn) {
  const all = m.vision.locations().length, st = m.vision.stats.disc;
  const at = (min) => (discAt[min - 1] ? `${min}m ${discAt[min - 1].map((v, t) => `t${t} ${v}`).join(' ')}` : null);
  console.log(`  discovery (U.4): ${all} locations; discovered / explored share per team at ${[1, 2, 3, 5, 10, 15, 20, 30].map(at).filter(Boolean).join(' | ')} | end: ${[0, 1].map((t) => `t${t} ${m.vision.discovered(t).length}`).join(' ')} | by kind ${JSON.stringify(st.byKind)} | disc events ${st.msgs} (${st.bytes} B)`);
}
const aiVisionLine = () => {
  const a = m.aiVision?.stats, s = m.vision?.stats;
  if (!a) return '  ai vision: none';
  return `  ai vision (B.3): commander targets ${a.memory.picks} (from memory, unseen ${a.memory.hits}) | scouting trips ${a.scouting.trips} (saw the target ${a.scouting.seen}, failed ${a.scouting.failed}) | flank scouts ${a.flankScouts} | `
    + `bot beacons: bought ${a.bought}, plans ${a.plans} (given up: time ${a.abandoned.time}, refused ${a.abandoned.refused}, channel broken ${a.abandoned.broken}), planted good ${a.placed.good} / fair ${a.placed.fair} / poor ${a.placed.poor} | enemy beacons killed by bots ${s?.bot.killed ?? 0}, hunt trips ${a.huntTrips} | `
    + `blind targets refused ${m.combat.stats.blind ?? 0}`;
};
console.log(aiVisionLine());
console.log(commsLine());
const fieldsLine = () => {
  const s = m.fields?.stats;
  if (!s || !s.fields) return '  fields: none';
  const fl = m.fields.list();
  const own = [0, 1].map((t) => m.fields.owned(t));
  const bz = s.botZoneSeconds.map((v) => Math.round(v)), pz = s.zoneSeconds.map((v) => Math.round(v));
  return `  fields (P3.1/P3.2): ${s.fields} fields (${fl.map((f) => `${f.name.split(' ')[0]} ${f.type}`).join(', ')}) | windows opened ${s.windows} (opening ${s.opening}, extended ${s.extended}, bars lost ${s.lostBars}), announced ${s.announced} | `
    + `flips ${s.flips[0]} / ${s.flips[1]} (first at ${s.firstFlipAt === null ? 'never' : `${(s.firstFlipAt / 60).toFixed(1)} min`}, flipped again in the same window ${s.reflips}), held at the end ${own[0]} / ${own[1]} (neutral ${s.fields - own[0] - own[1]}) | `
    + `zone seconds ${pz[0]} / ${pz[1]} (bots ${bz[0]} / ${bz[1]}), contested ${Math.round(s.contestedSeconds)} s | bots sent ${(s.botSent ?? [0, 0]).join(' / ')} | capture credits ${s.credits} (bots ${s.bySeat.bot}, people ${s.bySeat.person} paid)`;
};
console.log(fieldsLine());
const fieldOutpostsLine = () => {
  const o = m.fieldOutposts?.stats, d = m.dominance?.stats;
  if (!o || !m.fields?.stats?.fields) return '  field outposts: none';
  const f1 = (v) => Math.round(v);
  const types = Object.entries(o.byType).map(([k, v]) => `${k} ${v}`).join(', ') || 'none';
  return `  field outposts (P3.3): built ${o.built[0]} / ${o.built[1]} (${types}), first at ${o.firstAt === null ? 'never' : `${(o.firstAt / 60).toFixed(1)} min`}, collapsed ${o.collapsed[0]} / ${o.collapsed[1]} (credits ${o.credits}), `
    + `spawns at field relays ${o.relaySpawns.bot} bots / ${o.relaySpawns.person} people, Forward relays fast-built ${o.forwardRelays}, AI commander builds ${m.teams.map((t) => t.ai?.stats?.outposts ?? 0).join(' / ')}\n`
    + `  field bonuses (P3.4): flux gained ${f1(d.flux[0])} / ${f1(d.flux[1])}, peak held ${d.peakHeld.join(' / ')}, weighted field-seconds ${f1(d.weighted[0])} / ${f1(d.weighted[1])}, majority seconds ${f1(d.majoritySeconds[0])} / ${f1(d.majoritySeconds[1])}, `
    + `dominance ${f1(d.dominance[0])} / ${f1(d.dominance[1])}, caches ${d.caches[0]} / ${d.caches[1]} (salvage captures ${d.salvageCaches[0]} / ${d.salvageCaches[1]}), bounties ${d.bounties} (credits ${d.bountyCredits}, xp ${d.bountyXp}), `
    + `Bulwark blocked ${f1(d.bulwarkBlocked[0])} / ${f1(d.bulwarkBlocked[1])} dmg (halved ${f1(d.halvedSeconds[0])} / ${f1(d.halvedSeconds[1])} s, stripped ${f1(d.strippedSeconds[0])} / ${f1(d.strippedSeconds[1])} s), stronghold max hp ${m.teams.map((t) => Math.round(t.stronghold?.maxHp ?? 0)).join(' / ')}`;
};
console.log(fieldOutpostsLine());
const fieldAiLine = () => {
  if (!m.fields?.stats?.fields) return '  field AI: none';
  const one = (t) => {
    const f = m.teams[t].ai?.stats?.fields;
    if (!f) return 'no AI';
    const k = f.padSkips;
    return `ops ${f.ops} (attack ${f.attack}, defend ${f.defend}; predicted ${f.predicted}, right ${f.predictedRight}), waves committed ${f.commits} (on time ${f.onTime}, late ${f.late}, `
      + `${(f.commitSeconds / 60).toFixed(1)} min, parties called off ${f.called}), guards ${f.guards}, strikes ${f.strikes}, surges ${f.surges}, marks ${f.marks}, pad builds ${f.padBuilds} (skipped: live cap ${k.maxLive}, `
      + `per hold ${k.perHold}, after a loss ${k.rebuild}, under attack ${k.threat})`;
  };
  const h = m.fields.stats.botHealed ?? { left: [0, 0], back: [0, 0] };
  return `  field AI (P3.6): team 0 ${one(0)} || team 1 ${one(1)} || bots that left a window to heal ${h.left.join(' / ')}, came back to it ${h.back.join(' / ')}`;
};
console.log(fieldAiLine());
const aimLine = () => {
  const r = m.aim?.report();
  if (!r) return '  aim: none';
  const t = r.totals, pct = (a, b) => (b ? Math.round(100 * a / b) : 0), per = (n) => Math.round(n / (t.players || 1) / (m.time / 60));
  const refused = {};
  for (const p of m.players.values()) for (const [k, v] of Object.entries(p.bot?.aimS?.refused ?? {})) refused[k] = (refused[k] || 0) + v;
  return `  aim: shots ${t.shots}, hits ${t.hits} (${pct(t.hits, t.shots)}%), heads ${t.heads}, swings ${t.swings}, landed ${t.swingHits} (${pct(t.swingHits, t.swings)}%), rejected ${t.rejected} ${JSON.stringify(refused)}, flagged ${r.players.filter((q) => q.flagged).length} `
    + `| dealt ${Math.round(dealt.all)} (${per(dealt.all)} per soldier and minute, ${per(dealt.soldiers)} to soldiers) | hits on a Spotter's marks ${m.focus?.stats.spotted ?? 0}`;
};
console.log(aimLine());
const mins = m.time / 60;
console.log(`  pace: ${mins.toFixed(1)} min, soldier kills ${outpostFights.total} (${(outpostFights.total / mins).toFixed(1)}/min), kills by team ${m.teams.map((t) => t.kills).join(' / ')}`);
tickMs.sort((a, b) => a - b);
console.log(`perf: ${wall} ms wall, tick p95 ${(tickMs[Math.floor(tickMs.length * 0.95)] ?? 0).toFixed(1)} ms, slowest tick ${slowest.toFixed(1)} ms, ticks over 30 ms: ${slow}`);
if (profile) {
  const q = (a, f) => { const b = Float32Array.from(a).sort(); return b[Math.min(b.length - 1, Math.floor(b.length * f))] ?? 0; };
  console.log('profile: phase p50 / p95 / p99 / max (ms), total ms spent');
  for (const [k, a] of Object.entries(phaseAll).map(([k, v]) => [k, v.subarray(0, tickMs.length)]).sort((x, y) => q(y[1], 0.99) - q(x[1], 0.99))) {
    console.log(`  ${k.padEnd(28)} ${q(a, 0.5).toFixed(2).padStart(7)} ${q(a, 0.95).toFixed(2).padStart(7)} ${q(a, 0.99).toFixed(2).padStart(7)} ${a.reduce((x, y) => Math.max(x, y), 0).toFixed(1).padStart(7)} ${a.reduce((x, y) => x + y, 0).toFixed(0).padStart(7)}`);
  }
  console.log('  slowest ticks (tick#, ms, top phases):');
  for (const [ms, i, ph] of spikes) {
    console.log(`    #${i} ${ms.toFixed(1)} ms: ${Object.entries(ph).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}`);
  }
}
if (!quiet) {
  console.log('messages to the spectator:', counts);
  for (const p of m.players.values()) {
    const items = inv ? inv.equipped(p) : [];
    console.log(`  ${p.name} team${p.team} ${p.bot?.style || p.role}: k${p.kills} d${p.deaths} a${p.assists} dmg${Math.round(p.damage)} `
      + `gear ${loadoutRating(items)} [${items.map((it) => `${it.base.split('.')[1]}:T${it.tier}`).join(' ')}]`);
  }
}
if (flag('expect-end') && !m.over) process.exit(1);
if (flag('expect-end') && m.draft?.on && !m.draft.done) { console.error('the end-of-match draft never finished (P5.3)'); process.exit(1); }
if (flag('expect-end') && m.draft?.on && m.draft.stats.picks === 0 && m.draft.stats.pool > 0) { console.error('nobody drafted from a non-empty pool (P5.3 not exercised)'); process.exit(1); }
if (flag('expect-end') && !(m.aim?.report().totals.swingHits > 0)) { console.error('no bot ever hit anything'); process.exit(1); }
if (flag('expect-end') && m.recall && m.recall.stats.bot.completed === 0) { console.error('no bot ever recalled (N.9 Recall Beacon not exercised)'); process.exit(1); }
if (flag('expect-end') && m.gathering && m.gathering.stats.bot.delivered === 0) { console.error('no bot ever delivered ore (N.6a gathering not exercised)'); process.exit(1); }
if (flag('expect-end') && m.workers?.on && m.workers.stats.deliveries === 0) { console.error('no worker ever delivered ore (N.6b workers not exercised)'); process.exit(1); }
if (flag('expect-end') && m.construction && m.construction.stats.finishedByWorkers === 0) { console.error('no site was ever finished by a worker (N.6c construction sites not exercised)'); process.exit(1); }
if (flag('expect-end') && m.construction && m.gathering.stats.points.depot.n === 0) { console.error('no ore was ever delivered at a depot (N.6d depots not exercised)'); process.exit(1); }
if (flag('expect-end') && m.redeploy && m.redeploy.stats.bot.completed === 0) { console.error('no bot ever redeployed (R.1 not exercised)'); process.exit(1); }
if (flag('expect-end') && m.vision?.on && m.vision.stats.bot.planted === 0) { console.error('no bot ever planted a Scout Beacon (B.1 vision not exercised)'); process.exit(1); }
if (flag('expect-end') && m.fields?.stats.fields && m.fields.stats.flips[0] + m.fields.stats.flips[1] === 0) { console.error('no Control Field ever changed hands (P3.2 not exercised)'); process.exit(1); }
if (flag('expect-end') && m.vault?.on && m.teams.every((t) => !(t.ai?.stats?.vault?.built.length))) { console.error('no AI commander ever built a Vault (P4.3 not exercised)'); process.exit(1); }
if (flag('expect-end') && m.vault?.on && vaultBotStats(m).banks === 0) { console.error('no bot ever banked an item in the Vault (P4.3 not exercised)'); process.exit(1); }
if (flag('expect-end') && m.stamina && m.stamina.stats.botSprints === 0) { console.error('no bot ever sprinted (N.7 stamina not exercised)'); process.exit(1); }
