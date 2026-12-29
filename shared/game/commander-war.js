// The AI commander's war room (DESIGN §17.21): queues production by WAR.plan, commands its Warband, calls assaults at its outposts and
// uses Deep Scan and Blackout. Called by CommanderAI (commander.js): warThink on its own timer, warSaving before it builds, musterRally and
// musterGo from gatherWave. Like the rest of the AI it knows only what its team sees or remembers (ai-vision.js intelOf).
// ai.stats.war feeds tools/sim.mjs: { jobs, saves, orders, musters, scans, blackouts }.

import { STRUCTURES, POWERS } from './data.js';
import { REQUISITION } from './perks-data.js';
import { intelOf } from './ai-vision.js';
import { WAR } from './commander-war-data.js';
import { RESEARCH, jobDef } from './production-data.js';
import { MUSTER } from './assault-data.js';
import { FEINT, FEINT_AI } from './feint-data.js';
import { BS } from './warband-data.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toward = (from, to, d) => { const l = flat(from, to) || 1; return { x: from.x + (to.x - from.x) / l * d, z: from.z + (to.z - from.z) / l * d }; };

export const warStats = (ai) => (ai.stats.war ??= { jobs: 0, saves: 0, orders: 0, musters: 0, scans: 0, blackouts: 0 });

// ---------------------------------------------------------------- production

/** The first job of the plan that is due and could be queued but for the flux: { sid, job, cost }, or null. */
export function nextJob(ai) {
  const m = ai.m, pr = m.production, team = ai.team;
  if (!pr || !ai.base) return null;
  const units = m.warband?.of(team) ?? [], under = pr.teamJobs(team), lossWait = m.time - (ai.unitLostAt ?? -1e9) < WAR.unitLossDelay;
  for (const q of WAR.plan) {
    if (ai.step < q.step || m.time < (q.time ?? 0)) continue;
    let job = q.job, sites;
    if (job === 'doctrine') job = `tech.${WAR.doctrines[((m.seed >>> 3) + team) % WAR.doctrines.length]}`;
    if (job.startsWith('train.')) {
      const kind = job.slice(6);
      if (lossWait || units.filter((u) => u.type === kind).length + under.filter((j) => j.id === job).length >= q.n) continue;
      sites = ai.own('works');
    } else if (job === 'mk2') {
      sites = ai.own(q.type);
      if (sites.filter(pr.mark2).length + under.filter((j) => j.id === 'mk2' && m.structures.get(j.sid)?.type === q.type).length >= q.n) continue;
      sites = sites.filter((s) => !pr.mark2(s)).sort((a, b) => (q.type === 'beacon' ? flat(b, ai.base) - flat(a, ai.base) : flat(a, ai.base) - flat(b, ai.base)));
    } else {
      const r = RESEARCH[job.slice(5)];
      if (pr.busy(team, job.slice(5))) continue;
      sites = ai.own(r.at);
    }
    const s = sites.find((x) => !pr.jobs(x.id).length && !pr.check(team, x.id, job, { price: false }));
    if (s) return { sid: s.id, job, cost: jobDef(job, s.type).cost, save: q.save };
  }
  return null;
}

/** Holds the build order back while it saves for a due job, for WAR.saveMax s at most. */
export function warSaving(ai) {
  const m = ai.m, now = m.time;
  if (!ai.warJob || ai.homeAlarm) return false;
  if (now < (ai.saveRestUntil ?? 0)) return false;
  if (ai.savingSince === undefined || ai.savingSince === null) { ai.savingSince = now; warStats(ai).saves++; }
  if (now - ai.savingSince <= (ai.warJob.save ?? WAR.saveMax)) return true;
  ai.savingSince = null; ai.saveRestUntil = now + WAR.saveRest;
  return false;
}

function produce(ai) {
  const m = ai.m, q = ai.warJob = nextJob(ai);
  if (!q) { ai.savingSince = null; return; }
  if (m.teams[ai.team].flux < q.cost + WAR.reserve) return;
  if (m.production.queue(ai.team, q.sid, q.job).ok) { warStats(ai).jobs++; ai.warJob = null; ai.savingSince = null; }
}

// ---------------------------------------------------------------- the band

/** Orders unit u unless it was told the same lately. */
function send(ai, u, o) {
  const key = `${o.k}${o.id ?? `${Math.round(o.x / 8)},${Math.round(o.z / 8)}`}`, now = ai.m.time;
  const log = (ai.unitLog ??= new WeakMap()), last = log.get(u);
  if (last?.key === key && (now - last.at < WAR.repath || u.order)) return;
  if (o.x !== undefined && flat(u.pos, o) < 6) return;
  if (ai.m.warband.order(ai.team, [u.id], o).n) { log.set(u, { key, at: now }); warStats(ai).orders++; }
}

function command(ai) {
  const m = ai.m, team = ai.team, wb = m.warband, units = wb?.of(team) ?? [];
  if (wb && (ai.unitLost ?? 0) < wb.stats.byTeam[team].lost) { ai.unitLost = wb.stats.byTeam[team].lost; ai.unitLostAt = m.time; }
  if (!units.length) return;
  const intel = intelOf(m, team), base = ai.base, foe = intel.farBase(), known = intel.structures().filter((s) => s.type !== 'wall');
  const guard = toward(base, foe, WAR.homeGuard);
  const pushing = ai.assault && ai.wave?.phase === 'push', rally = ai.assault && ai.wave?.phase === 'gather' ? ai.wave.rally : null;
  const crawlers = units.filter((u) => u.type === 'crawler');
  const targetFor = (u) => known.slice().sort((a, b) => flat(a, u.pos) - (STRUCTURES[a.type].turret ? 30 : 0) - flat(b, u.pos) + (STRUCTURES[b.type].turret ? 30 : 0))[0] ?? null;

  for (const u of units) {
    const hurt = u.hp / u.maxHp;
    if (u.type !== 'crawler' && (hurt < WAR.hurt || (u.goHome && hurt < WAR.healed))) {
      const haven = ai.own('beacon').filter(m.production.mark2)[0] ?? base; // a Forward Base heals; at home it at least gets away
      u.goHome = hurt < WAR.healed && haven !== base;
      send(ai, u, { k: 'move', ...toward(haven, foe, STRUCTURES[haven.type].radius + 6) });
      continue;
    }
    u.goHome = false;
    if (ai.homeAlarm) { send(ai, u, { k: 'advance', ...toward(base, foe, 25) }); continue; }
    if (u.type === 'crawler') {
      const t = pushing || ai.wave?.phase === 'push' ? targetFor(u) : null;
      if (t && m.structures.has(t.id)) send(ai, u, { k: 'attack', id: `s${t.id}` });
      else if (rally) send(ai, u, { k: 'advance', x: rally.x, z: rally.z });
      else send(ai, u, { k: 'advance', ...guard });
    } else if (u.type === 'warden') {
      if (rally) { send(ai, u, { k: 'advance', x: rally.x, z: rally.z }); continue; }
      if (pushing) { send(ai, u, crawlers.length ? { k: 'escort', id: crawlers[0].id } : { k: 'advance', x: foe.x, z: foe.z }); continue; }
      const star = (m.workers?.of(team) ?? []).find((w) => ai.starCrew?.has(w.id));
      if (star && !units.some((o) => o !== u && o.order?.k === 'escort' && ai.starCrew.has(o.order.id))) { send(ai, u, { k: 'escort', id: star.id }); continue; }
      const far = (m.workers?.of(team) ?? []).filter((w) => flat(w.pos, base) > WAR.haulerFar)
        .sort((a, b) => flat(b.pos, base) - flat(a.pos, base) || a.num - b.num)[0];
      if (u.order?.k === 'escort' && far && flat(m.combat.resolve(u.order.id)?.pos ?? base, base) > WAR.haulerFar * 0.6) continue; // keep the one it guards
      send(ai, u, far ? { k: 'escort', id: far.id } : { k: 'advance', ...guard });
    } else {
      const danger = [...m.players.values()].filter((p) => p.alive && p.team !== team && p.role === 'soldier' && flat(p.pos, u.pos) < WAR.shy && intel.sees(p))[0];
      if (danger) { send(ai, u, { k: 'move', ...toward(u.pos, base, WAR.shyStep) }); continue; }
      const guns = known.filter((s) => STRUCTURES[s.type].turret || s.type === 'stronghold');
      const prey = (m.workers?.of(1 - team) ?? []).filter((w) => intel.sees(w) && flat(w.pos, u.pos) < WAR.hunt && !guns.some((s) => flat(s, w.pos) < WAR.huntGuard)).sort((a, b) => flat(a.pos, u.pos) - flat(b.pos, u.pos))[0];
      const shell = crawlers.find((c) => c.state === BS.WAITING && c.order?.k === 'attack'), at = shell && m.combat.resolve(shell.order.id)?.pos;
      if (prey) send(ai, u, { k: 'attack', id: prey.id });
      else if (at) send(ai, u, { k: 'move', ...toward(at, u.pos, WAR.scoutStand * 0.85) });
      else if (intel.searchPoint()) send(ai, u, { k: 'move', ...intel.searchPoint() });
      else {
        // Makes the round of the enemy's outlying structures, the one not seen for longest first.
        const look = known.filter((s) => s.type === 'extractor' || s.type === 'depot' || s.type === 'beacon').sort((a, b) => a.at - b.at)[0];
        if (look && !u.order) send(ai, u, { k: 'move', ...toward(look, base, WAR.scoutStand) });
      }
    }
  }
}

// ---------------------------------------------------------------- starfalls

/** Sends a few Haulers to the nearest fall as it comes down, like a person would; the rest go on building and gathering. */
function harvest(ai) {
  const m = ai.m, sf = m.starfall, wk = m.workers, team = ai.team, C = WAR.starfall;
  if (!sf?.on || !wk?.on) return;
  const crew = (ai.starCrew ??= new Map()); // worker id -> rock id, or 'wait' while it walks to the spot
  const reach = (p) => m.gathering.nearestDropOff(team, p.x, p.z)?.d ?? Infinity;
  const risky = (p) => [...m.players.values()].some((q) => q.alive && q.team !== team && q.role === 'soldier' && flat(q.pos, p) < C.threat && intelOf(m, team).sees(q));
  const rock = sf.rocks().filter((r) => r.stock >= 20 && (r.side === null || r.side === team) && reach(r) < C.maxDist && !risky(r)).sort((a, b) => reach(a) - reach(b))[0];
  const spot = !rock && sf.next && sf.next.at - m.time < C.lead ? (sf.next.middle ? sf.next.spots.slice().sort((a, b) => reach(a) - reach(b))[0] : sf.next.spots[team]) : null;
  for (const [id, at] of crew) {
    const w = wk.byId(id);
    if (!w) { crew.delete(id); continue; }
    if (rock && at !== rock.id) { wk.order(team, [id], { k: 'gather', seam: rock.id }); crew.set(id, rock.id); } else if (!rock && !spot) { wk.order(team, [id], { k: 'auto' }); crew.delete(id); }
  }
  const goal = rock ?? (spot && reach(spot) < C.maxDist ? spot : null);
  if (!goal || ai.homeAlarm) return;
  const free = wk.of(team).filter((w) => !crew.has(w.id)).sort((a, b) => flat(a.pos, goal) - flat(b.pos, goal));
  while (crew.size < C.haulers && free.length > C.keep) {
    const w = free.shift();
    wk.order(team, [w.id], rock ? { k: 'gather', seam: rock.id } : { k: 'goto', x: spot.x, z: spot.z });
    crew.set(w.id, rock ? rock.id : 'wait');
    warStats(ai).harvests = (warStats(ai).harvests ?? 0) + 1;
  }
}

// ---------------------------------------------------------------- assaults and powers

/** The outpost the next assault gathers at: the one nearest the goal that is not under its guns, or null. */
export function musterRally(ai, to) {
  const A = ai.m.assault;
  if (!A || ai.m.time < A.readyAt(ai.team)) return null;
  const s = A.anchors(ai.team).filter((x) => flat(x, to) > WAR.muster.minGoal).sort((a, b) => flat(a, to) - flat(b, to))[0];
  if (!s) return null;
  ai.musterAt = s.id;
  const p = toward(s, to, STRUCTURES[s.type].radius + 5);
  return ai.m.terrain.walkable(p.x, p.z, 1) ? p : { x: s.x, z: s.z };
}
/** The wave goes in: so does the assault. */
export function musterGo(ai) { if (ai.m.assault?.of(ai.team)?.phase === 'gather') ai.m.assault.go(ai.team, true); }

function assaults(ai) {
  const m = ai.m, A = m.assault, team = ai.team, w = ai.wave, cur = A?.of(team);
  if (!A || !ai.assault || !w) return;
  if (cur?.phase === 'push' && w.phase === 'gather') { w.phase = 'push'; w.since = m.time; }
  if (cur || w.phase !== 'gather' || !ai.musterAt) return;
  const mates = [...ai.assault.members].map((id) => m.players.get(id)).filter((p) => p?.alive);
  const there = mates.filter((p) => flat(p.pos, w.rally) < WAR.muster.near).length;
  if (there < Math.max(2, mates.length * WAR.muster.share) || m.teams[team].flux < MUSTER.cost + WAR.muster.reserve) return;
  if (A.call(team, ai.musterAt, { orders: false }).ok) warStats(ai).musters++;
  ai.musterAt = null;
}

function powers(ai) {
  const m = ai.m, team = ai.team, T = m.teams[team], can = (k) => (T.cooldowns[k] || 0) <= m.time && T.flux >= m.powerCost(team, k) && !m.reduce('powerCheck', null, team, k);
  const blind = (m.warband?.of(team) ?? []).find((u) => u.type === 'crawler' && u.state === BS.WAITING && u.order?.k === 'attack');
  if (blind && can('scan') && m.time - (ai.scanAt ?? -1e9) > WAR.scanEvery) {
    const at = m.combat.resolve(blind.order.id)?.pos;
    if (at && m.usePower(team, 'scan', at.x, at.z) === true) { ai.scanAt = m.time; warStats(ai).scans++; }
  }
  if (can('supply') && T.flux >= m.powerCost(team, 'supply') + REQUISITION.ai.reserve) supplyDrop(ai);
  if (ai.wave?.phase !== 'push' || !can('blackout')) return;
  const mates = [...m.players.values()].filter((p) => p.alive && p.team === team && p.role === 'soldier');
  const turrets = intelOf(m, team).structures().filter((s) => STRUCTURES[s.type].turret && mates.filter((p) => flat(p.pos, s) < WAR.blackout.near).length >= 2);
  let best = null, bn = WAR.blackout.turrets - 1;
  for (const s of turrets) { const n = turrets.filter((o) => flat(o, s) < POWERS.blackout.radius).length; if (n > bn) { bn = n; best = s; } }
  if (best && m.usePower(team, 'blackout', best.x, best.z) === true) warStats(ai).blackouts++;
}

/** Requisition: a Supply Drop in the middle of a group of its soldiers that has no enemy near. */
function supplyDrop(ai) {
  const m = ai.m, team = ai.team, S = REQUISITION.ai;
  const men = [...m.players.values()].filter((p) => p.alive && p.role === 'soldier');
  const mates = men.filter((p) => p.team === team), foes = men.filter((p) => p.team !== team && (!m.vision || m.vision.canSee(team, p)));
  for (const p of mates) {
    const group = mates.filter((q) => flat(q.pos, p.pos) < S.group);
    if (group.length < S.mates || foes.some((q) => flat(q.pos, p.pos) < S.safe)) continue;
    m.usePower(team, 'supply', p.pos.x, p.pos.z);
    return;
  }
}

/** Feints (§17.27): a second set of horns just after its own assault went in, or while its own base is under attack, to pull people off it. */
function feints(ai) {
  const m = ai.m, F = m.feint, team = ai.team;
  if (!F || m.time < FEINT_AI.after || m.teams[team].flux < FEINT.cost + FEINT_AI.reserve || F.check(team)) return;
  const push = m.assault?.of(team);
  if (!(push?.phase === 'push' && m.time - (push.until - MUSTER.push) >= FEINT_AI.divert) && !ai.homeAlarm) return;
  if (F.call(team).ok) warStats(ai).feints = (warStats(ai).feints ?? 0) + 1;
}

export function warThink(ai) {
  if (!ai.base || ai.m.over || !ai.m.production) return;
  produce(ai);
  harvest(ai);
  command(ai);
  assaults(ai);
  powers(ai);
  feints(ai);
}
