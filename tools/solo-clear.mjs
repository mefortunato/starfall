// Solo clear rates (N.5c, DESIGN §17.11-17.12): one bot soldier, alone on the map, clears a Brood camp, a home nest or a
// flank nest of its own half, with and without the Lure, over seeded runs. A run succeeds when the site is cleared (camp:
// the Warden and its ring dead; nest: the Broodmother dead) before the soldier's first death and within the time limit.
//
//   node tools/solo-clear.mjs [--runs 20] [--seed 1] [--sites camp,home,flank] [--phase early|mid|both] [--lure on|off|both]
//                             [--minutes 8] [--skill 0.6] [--verbose]
//
// Phases: early = threat 1, starter gear (carbine + pistol, no items, personal level 1); mid = threat 3, a Tier 2-3 item
// loadout (seeded, BOT_GEAR rifleman slots) and personal level 5. Everything else on the map is parked: the other soldiers
// are dead with no respawn, the AI commanders do nothing, the threat is held at the phase's level (no raids).
// The table is the measurement for the Lure numbers in shared/game/camps-data.js (lure) and shared/game/nests.js.

import { Match } from '../shared/game/match.js';
import { MATCH, WEAPONS } from '../shared/game/data.js';
import { makeArsenal } from '../shared/game/arsenal.js';
import { mulberry32 } from '../shared/terrain.js';
import { generateGear } from '../shared/game/bot-gear.js';
import { startParty, partyOf, botStats } from '../shared/game/bot-camps.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const runs = Number(opt('runs', 20)), seed0 = Number(opt('seed', 1)), minutes = Number(opt('minutes', 8)), skill = Number(opt('skill', 0.6));
const sites = String(opt('sites', 'camp,home,flank')).split(',');
const phases = opt('phase', 'both') === 'both' ? ['early', 'mid'] : [opt('phase', 'early')];
const lures = opt('lure', 'both') === 'both' ? [true, false] : [opt('lure', 'on') === 'on'];
const verbose = args.includes('--verbose');
const trace = args.includes('--trace');
const PHASE = { early: { threat: 1, tiers: null, level: 1 }, mid: { threat: 3, tiers: [2, 3], level: 5 } };

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const step = (m) => { m.tick(0.05); };

/** One run: returns { ok, time, deaths, lures, why }. */
function runOne(seed, site, phase, lure) {
  const P = PHASE[phase];
  const m = new Match({ seed, soldiers: 4, settings: {} });
  for (let i = 0; i < (MATCH.firstSpawnTime + 1) * 20; i++) step(m);
  for (const t of m.teams) { t.ai.update = () => {}; t.order = null; }
  const hold = () => { m.threat = P.threat; };
  hold();
  const all = [...m.players.values()].filter((q) => q.role === 'soldier');
  const p = all.find((q) => q.team === 0 && q.bot);
  for (const q of all) if (q !== p) { q.alive = false; q.respawnAt = 1e9; }
  if (!p.alive) m.spawn(p);
  p.prof = null;
  const b = p.bot;
  b.role = 'attack'; b.skill = skill; b.hunt = null; b.trip = null; b.lureOff = !lure;
  // Gear: the phase's items, then the starter weapons.
  if (P.tiers && m.inventory) {
    const rng = mulberry32((seed * 7919 + 13) >>> 0);
    for (const d of generateGear(rng, { style: 'rifleman', budget: 1e9 })) {
      d.tier = P.tiers[0] + Math.floor(rng() * (P.tiers[1] - P.tiers[0] + 1));
      let it = null;
      try { it = m.inventory.newItem(d, { found: true }); } catch { continue; } // a base with no such tier: skip it
      m.inventory.give(p, it, { equip: true });
    }
  }
  if (P.level > 1 && m.pperks?.addXp) { let guard = 0; while (m.pperks.level(p) < P.level && guard++ < 100) m.pperks.addXp(p, 50); }
  m.refreshStats(p);
  p.hp = p.maxHp;
  if (args.includes('--gear')) { const S = m.statsOf(p); console.log(`   gear ${phase} seed ${seed}: maxHp ${p.maxHp} level ${m.pperks?.level?.(p)} items ${m.inventory ? JSON.stringify(m.inventory.invOf(p).equip?.filter?.(Boolean).map((i) => i.base + ':' + i.tier) ?? []) : '-'} stats ${JSON.stringify(S)}`); }
  p.arsenal = makeArsenal({ primary: 'carbine' }, m.statsOf(p));
  for (const w of p.arsenal.items) p.arsenal.ammo[w] = WEAPONS[w].count ?? WEAPONS[w].mag ?? Infinity;
  p.arsenal.cur = 'carbine';

  const base = m.teams[0].stronghold;
  let target, done, resend = () => {};
  if (site === 'camp') {
    // Refill every camp at the phase's threat, then the team-0 camp nearest the base.
    for (const c of m.camps.sites) { for (const a of [...c.mobs, c.boss]) if (a?.alive) m.aliens.despawn(a); c.state = 'cleared'; c.respawnAt = m.time; }
    for (let i = 0; i < 8; i++) step(m);
    const camp = m.camps.list().filter((c) => c.side === 0 && c.state === 'alive').sort((x, y) => flat(x, base) - flat(y, base))[0];
    const raw = m.camps.sites.find((c) => c.id === camp.id);
    target = camp;
    startParty(m, 0, camp, [p.id], 'ai');
    done = () => raw.state === 'cleared';
    // A party that ends (the soldier went home hurt) is sent again once it is fit: one life, but not one attempt.
    resend = () => { if (!partyOf(m, 0) && p.alive && p.hp >= p.maxHp * 0.9) startParty(m, 0, m.camps.byId(camp.id), [p.id], 'ai'); };
  } else {
    const nest = m.map.nests.filter((n) => n.kind === site && n.side === 0).sort((x, y) => flat(x, base) - flat(y, base))[0];
    const n = m.aliens.nestById(nest.id);
    if (P.threat !== 1) { for (const a of [...n.members]) m.aliens.despawn(a); n.regrowAt = m.time; for (let i = 0; i < 4; i++) step(m); }
    target = nest;
    m.teams[0].ai.party = { nest: nest.id, kind: nest.kind, x: nest.x, z: nest.z, members: new Set([p.id]), since: m.time };
    b.huntT = 0;
    done = () => !n.alive;
  }
  // Start 110 m out from the site on the base's side.
  const dx = base.x - target.x, dz = base.z - target.z, l = Math.hypot(dx, dz) || 1;
  p.pos.x = target.x + dx / l * 110; p.pos.z = target.z + dz / l * 110; p.pos.y = m.terrain.heightAt(p.pos.x, p.pos.z) + 0.2;
  const st = botStats(m);
  const lures0 = st.lures;
  let deaths = 0;
  const origKill = m.hook.bind(m);
  m.hook = (name, ...a) => { if (name === 'onKill' && a[0] === p) deaths++; return origKill(name, ...a); };
  const ticks = minutes * 60 * 20;
  for (let i = 0; i < ticks; i++) {
    hold();
    step(m);
    if (trace && i % (args.includes("--fine") ? 5 : 40) === 0) {
      const plan = b.campPlan, tv = b.tid ? m.combat.resolve(b.tid) : null;
      const near = m.aliens.list().filter((a) => flat(a.pos, p.pos) < 60).map((a) => `${a.type[0]}${a.campRole === 'boss' ? 'B' : ''}${a.lure ? 'L' : ''}${a.ai.tp === p ? '*' : ''}:${flat(a.pos, p.pos).toFixed(0)}/${Math.round(a.hp)}`).join(' ');
      if (tv && args.includes('--los')) {
        const from = [p.pos.x, p.pos.y + 1.6, p.pos.z], to = [tv.pos.x, tv.pos.y + 0.6, tv.pos.z];
        const len = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]), d = [(to[0] - from[0]) / len, (to[1] - from[1]) / len, (to[2] - from[2]) / len];
        const c = m.colliders.raycast(...from, ...d, len - 0.3, null);
        console.log('   terrain', m.terrainHit(from, d, len - 0.3), 'collider', c ? JSON.stringify(Object.keys(c)) + (c.id ?? c.owner ?? '') + ' t=' + c.t?.toFixed(1) : null, 'p', p.pos.x.toFixed(1), p.pos.z.toFixed(1), 'ty', tv.pos.y.toFixed(1));
      }
      console.log(`t ${m.time.toFixed(0)} hp ${Math.round(p.hp)} ${plan?.phase ?? '-'} tgt ${b.tid ?? '-'}${tv ? '@' + flat(tv.pos, p.pos).toFixed(0) : ''} stand ${plan?.stand ? flat(plan.stand, p.pos).toFixed(0) : '-'} ca ${b.tid ? m.combat.canAttack(p, b.tid, 45) : '-'} y${p.pos.y.toFixed(1)} @${p.pos.x.toFixed(0)},${p.pos.z.toFixed(0)} kite ${b.campKite ? 1 : 0} v${Math.hypot(p.vel.x, p.vel.z).toFixed(1)} spr${b.sprint ? 1 : 0} cur ${p.arsenal.cur}:${p.arsenal.ammo[p.arsenal.cur]}${p.arsenal.reloading ? 'R' : ''} eng ${m.combat.engagedOf(p) ?? '-'} | ${near}`);
    }
    if (i % 20 === 0) resend();
    if (done()) { if (verbose) console.log('   camps', JSON.stringify({ a: m.camps.stats.assists, e: m.camps.stats.evaded, q: m.camps.stats.quietKills })); return { ok: true, time: m.time, deaths, lures: st.lures - lures0 }; }
    if (deaths > 0 || !p.alive) return { ok: false, why: 'died', time: m.time, deaths: 1, lures: st.lures - lures0 };
  }
  return { ok: false, why: 'time', time: m.time, deaths, lures: st.lures - lures0 };
}

const rows = [];
for (const phase of phases) {
  for (const site of sites) {
    for (const lure of lures) {
      let ok = 0, died = 0, slow = 0, t = 0, nl = 0;
      for (let r = 0; r < runs; r++) {
        const seed = seed0 + r;
        const res = runOne(seed, site, phase, lure);
        if (res.ok) { ok++; t += res.time; } else if (res.why === 'died') died++; else slow++;
        nl += res.lures;
        if (verbose) console.log(`  ${phase} ${site} lure=${lure ? 'on' : 'off'} seed ${seed}: ${res.ok ? 'cleared' : res.why} at ${res.time.toFixed(0)} s, lures ${res.lures}`);
      }
      rows.push({ phase, site, lure: lure ? 'on' : 'off', rate: ok / runs, ok, runs, died, slow, avgClear: ok ? t / ok : null, lures: nl / runs });
      const r = rows[rows.length - 1];
      console.log(`${phase.padEnd(5)} ${site.padEnd(5)} lure ${r.lure.padEnd(3)}: ${(r.rate * 100).toFixed(0).padStart(3)}% cleared (${ok}/${runs}; died ${died}, out of time ${slow})${r.avgClear ? `, mean clear ${r.avgClear.toFixed(0)} s` : ''}, lures/run ${r.lures.toFixed(1)}`);
    }
  }
}
