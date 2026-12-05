// Headless AI-vs-AI match: every seat is a bot, both commanders are AI. Prints a status line
// per minute and a summary, and exits non-zero if the simulation throws or (with --expect-end)
// the match has no winner. Use it to check balance and catch regressions after changing rules.
// Gear lines (also with --quiet) show crates spawned and looted, items picked up, abilities used,
// each team's average bot gear rating and the AI commanders' modules.
//
//   node tools/sim.mjs [--seed 7] [--minutes 35] [--soldiers 5] [--skill 0.5] [--quiet] [--expect-end]
//                      [--budget N] [--sandbox]   (match settings: gear budget, sandbox mode)

import { Match } from '../shared/game/match.js';
import { loadoutRating } from '../shared/game/items.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? Number(args[i + 1]) : def; };
const flag = (name) => args.includes(`--${name}`);
const seed = opt('seed', 7), minutes = opt('minutes', 35), soldiers = opt('soldiers', 5), skill = opt('skill', 0.5);
const quiet = flag('quiet');
const settings = { gearBudget: opt('budget', 0), sandbox: flag('sandbox') };

const m = new Match({ seed, soldiers, skill, settings, log: quiet ? () => {} : (s) => console.log(`  [match] ${s}`) });
const counts = {};
const client = m.addClient((msg) => { counts[msg.t] = (counts[msg.t] || 0) + 1; });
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

const t0 = performance.now();
let lastLog = 0, slowest = 0, slow = 0, lastCrate = 0;
for (let i = 0; i < minutes * 60 * 20 && !m.over; i++) {
  const a = performance.now();
  m.tick(0.05);
  const ms = performance.now() - a;
  if (inv) for (const c of inv.crates.values()) if (c.id > lastCrate) { lastCrate = c.id; inc(gear.spawned, c.kind); }
  slowest = Math.max(slowest, ms);
  if (ms > 30) slow++;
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
  }
}
const wall = Math.round(performance.now() - t0);
console.log(m.over ? `RESULT winner=team${m.over.winner} time=${Math.round(m.over.time)}s` : `RESULT no winner after ${minutes} min`);
console.log(gearLine());
console.log(modulesLine());
console.log(`perf: ${wall} ms wall, slowest tick ${slowest.toFixed(1)} ms, ticks over 30 ms: ${slow}`);
if (!quiet) {
  console.log('messages to the spectator:', counts);
  for (const p of m.players.values()) {
    const items = inv ? inv.equipped(p) : [];
    console.log(`  ${p.name} team${p.team} ${p.bot?.style || p.role}: k${p.kills} d${p.deaths} a${p.assists} dmg${Math.round(p.damage)} `
      + `gear ${loadoutRating(items)} [${items.map((it) => `${it.base.split('.')[1]}:T${it.tier}`).join(' ')}]`);
  }
}
if (flag('expect-end') && !m.over) process.exit(1);
