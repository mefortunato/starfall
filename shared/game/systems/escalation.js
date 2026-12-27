// Escalation (DESIGN §7.4): the Vey grow bolder on a timer. match.threat climbs 1 -> 8; from threat 5
// raids hit the leading team; at threat 7 the Hive Surge sets match.lateGame and structures take
// escalating damage, so every match ends. Replaces the old overtime system. Numbers: ../escalation-data.js.
//
// API: match.escalation = { level, next, surged, leader(), raid(), damageMul() }.
//   raidAt, nextTarget(), breached, breachAt, veyMul(). What draws a raid elsewhere: systems/scent.js.
// Wire: { t: 'breach' } when the Vey may first harm a stronghold; { t: 'threat', level, next } on each step; welcome.sys.escalation = { level, next, breachAt }.

import { ESCALATION as E, THREAT_NAMES, BREACH_TEXT } from '../escalation-data.js';
import { SCENT } from '../scent-data.js';
import { mulberry32 } from '../../terrain.js';

export default function escalation(match) {
  const rnd = mulberry32(match.seed ^ 0xe5ca1a7e);
  const step = E.stepSeconds[match.settings.pressure] ?? E.stepSeconds.normal;
  let level = 1;
  let next = step;
  let nextRaid = Infinity;
  let surgeAt = null;
  const breachAt = step * E.breach.steps;
  let breached = false;
  let planned = null; // the team the next raid hits, once settled (nextTarget)
  let lastRaided = null, streak = 0; // raid spreading: see ESCALATION.raidStreakMax
  match.threat = 1;

  const structCount = (t) => { let n = 0; for (const s of match.structures.values()) if (s.team === t) n++; return n; };

  /** The team ahead: more Control Fields (none yet), then higher alien level, then more structures. */
  function leader() {
    const fields = match.fields?.owned ? [match.fields.owned(0), match.fields.owned(1)] : [0, 0];
    if (fields[0] !== fields[1]) return fields[0] > fields[1] ? 0 : 1;
    const lv = [match.perks?.level?.(0) ?? 0, match.perks?.level?.(1) ?? 0];
    if (lv[0] !== lv[1]) return lv[0] > lv[1] ? 0 : 1;
    const n = [structCount(0), structCount(1)];
    if (n[0] !== n[1]) return n[0] > n[1] ? 0 : 1;
    return rnd() < 0.5 ? 0 : 1;
  }

  /** Where a raid marches: the team's most exposed (outermost) structure if clearly out, else its stronghold. */
  function target(team) {
    const sh = match.teams[team].stronghold;
    const home = sh && sh.hp > 0 ? sh : null;
    if (breached && home) return { x: home.x, z: home.z };
    const base = match.map.bases[team];
    let best = null, bd = -1;
    for (const s of match.structures.values()) {
      if (s.team !== team || s.hp <= 0 || s.progress < 1 || (!breached && s.type === 'stronghold')) continue;
      const d = (s.x - base.x) ** 2 + (s.z - base.z) ** 2;
      if (d > bd) { bd = d; best = s; }
    }
    const s = best && bd > E.exposedDist * E.exposedDist ? best : (breached && home) || best;
    return s ? { x: s.x, z: s.z } : { x: base.x, z: base.z };
  }

  /** After the Breach the Vey go for the side that holds fewer Control Fields: the fields are how you turn them on the enemy. */
  function weaker() {
    const n = [match.fields?.owned?.(0) ?? 0, match.fields?.owned?.(1) ?? 0];
    return n[0] === n[1] ? (lastRaided === null ? (rnd() < 0.5 ? 0 : 1) : 1 - lastRaided) : n[0] < n[1] ? 0 : 1;
  }
  /** Whom the next raid hits when no scent draws it (systems/scent.js): settled once, when it is asked for the first time. */
  function nextTarget() {
    if (planned === null) {
      planned = breached || nextRaid >= breachAt ? weaker() : leader();
      if (planned === lastRaided && streak >= E.raidStreakMax) planned = 1 - planned;
    }
    return planned;
  }
  /** A pack at the arena's edge, on the side its goal lies toward, jittered a little. by: the team whose scent it follows (it spares them). */
  function send(goal, scale, by) {
    const R = match.map.radius - E.raidMargin, ang = Math.atan2(goal.z, goal.x) + (rnd() - 0.5) * 0.8;
    const ex = Math.cos(ang) * R, ez = Math.sin(ang) * R, out = [];
    let n = 0;
    for (const { type, count } of E.raidPack(match.threat)) {
      for (let i = 0; i < Math.ceil(count * scale); i++, n++) {
        const a = rnd() * Math.PI * 2, d = rnd() * E.raidSpread;
        const v = match.aliens?.spawn(type, ex + Math.cos(a) * d, ez + Math.sin(a) * d, { march: { x: goal.x, z: goal.z }, threat: match.threat, spare: by });
        if (v) out.push(v);
      }
    }
    match.scent?.pack(out, by);
    return n;
  }
  function raid() {
    const aims = match.scent?.aims() ?? [];
    if (aims.length) { // drawn by a scent; by two of them it splits up
      let count = 0;
      for (const a of aims) count += send(breached ? target(a.team) : { x: a.s.x, z: a.s.z }, SCENT.boost / aims.length, a.by);
      planned = null;
      match.scent.spend();
      match.broadcast({ t: 'alert', m: 'Vey raid incoming!' });
      return { team: aims[0].team, goal: aims[0].s, count, scent: true };
    }
    const team = nextTarget();
    planned = null;
    streak = team === lastRaided ? streak + 1 : 1;
    lastRaided = team;
    const goal = target(team), count = send(goal, 1, null);
    match.broadcast({ t: 'scent', k: 'come' });
    match.broadcast({ t: 'alert', m: 'Vey raid incoming!' });
    return { team, goal, count };
  }

  const mul = () => (surgeAt === null ? 1 : E.surgeDamage + E.surgeStepAdd * Math.floor((match.time - surgeAt) / E.surgeStepSeconds));

  /** The Vey's own multiplier on a stronghold: nothing before the Breach, then a climb of its own. */
  const veyMul = () => (breached ? E.breach.damage + E.breach.stepAdd * Math.floor((match.time - breachAt) / E.breach.stepSeconds) : 0);

  /** Seconds the fallen wait longer since the surge. */
  const fallen = () => (surgeAt === null ? 0 : Math.min(E.fallen.max, E.fallen.first + E.fallen.perMinute * (match.time - surgeAt) / 60));

  function advance() {
    level++;
    match.threat = level;
    next = level < E.maxThreat ? next + step : null;
    if (level === E.raidFrom) nextRaid = match.time + E.raidEvery;
    match.broadcast({ t: 'threat', level, next });
    match.broadcast({ t: 'alert', m: `Threat level ${level}: ${THREAT_NAMES[level]}.` });
    if (level === E.surgeAt) {
      surgeAt = match.time;
      match.lateGame = true; // the AI commanders now go straight for the strongholds
      match.broadcast({ t: 'alert', m: 'The Hive Surges! Structures take escalating damage.' });
    }
  }

  match.escalation = {
    get level() { return level; }, get next() { return next; }, get surged() { return surgeAt !== null; },
    get breached() { return breached; }, breachAt,
    get raidAt() { return nextRaid; }, nextTarget,
    leader, raid, damageMul: mul, veyMul,
  };

  return {
    id: 'escalation',
    observe: true, // spectators see it (index.js)
    tick() {
      while (next !== null && match.time >= next) advance();
      if (!breached && match.time >= breachAt) {
        breached = true;
        match.broadcast({ t: 'breach' });
        match.broadcast({ t: 'alert', m: BREACH_TEXT });
      }
      if (match.time >= nextRaid) { raid(); nextRaid = match.time + E.raidEvery; }
    },
    modifyStructureDamage(dmg, s, attacker, source) {
      if (s.type === 'stronghold' && source === 'vey') return dmg * veyMul();
      if (s.type !== 'stronghold' || !E.siege.sources.includes(source)) return dmg * mul();
      return Math.min(dmg, Math.max(0, s.hp - s.maxHp * E.siege.floor));
    },
    respawnDelay: (seconds) => seconds + fallen(),
    welcome: () => ({ level, next, breachAt }),
  };
}
