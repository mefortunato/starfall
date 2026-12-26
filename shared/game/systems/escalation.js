// Escalation (DESIGN §7.4): the Vey grow bolder on a timer. match.threat climbs 1 -> 8; from threat 5
// raids hit the leading team; at threat 7 the Hive Surge sets match.lateGame and structures take
// escalating damage, so every match ends. Replaces the old overtime system. Numbers: ../escalation-data.js.
//
// API: match.escalation = { level, next, surged, leader(), raid(), damageMul() }.
// Wire: { t: 'threat', level, next } on each step; welcome.sys.escalation = { level, next }.

import { ESCALATION as E, THREAT_NAMES } from '../escalation-data.js';
import { mulberry32 } from '../../terrain.js';

export default function escalation(match) {
  const rnd = mulberry32(match.seed ^ 0xe5ca1a7e);
  const step = E.stepSeconds[match.settings.pressure] ?? E.stepSeconds.normal;
  let level = 1;
  let next = step;
  let nextRaid = Infinity;
  let surgeAt = null;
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
    const base = match.map.bases[team];
    let best = null, bd = -1;
    for (const s of match.structures.values()) {
      if (s.team !== team || s.hp <= 0 || s.progress < 1) continue;
      const d = (s.x - base.x) ** 2 + (s.z - base.z) ** 2;
      if (d > bd) { bd = d; best = s; }
    }
    const s = best && bd > E.exposedDist * E.exposedDist ? best : home || best;
    return s ? { x: s.x, z: s.z } : { x: base.x, z: base.z };
  }

  function raid() {
    let team = leader();
    if (team === lastRaided && streak >= E.raidStreakMax) team = 1 - team;
    streak = team === lastRaided ? streak + 1 : 1;
    lastRaided = team;
    const goal = target(team);
    const R = match.map.radius - E.raidMargin;
    // Edge point on the side the target lies toward, jittered a little.
    const ang = Math.atan2(goal.z, goal.x) + (rnd() - 0.5) * 0.8;
    const ex = Math.cos(ang) * R, ez = Math.sin(ang) * R;
    let n = 0;
    for (const { type, count } of E.raidPack(match.threat)) {
      for (let i = 0; i < count; i++, n++) {
        const a = rnd() * Math.PI * 2, d = rnd() * E.raidSpread;
        match.aliens?.spawn(type, ex + Math.cos(a) * d, ez + Math.sin(a) * d, { march: { x: goal.x, z: goal.z }, threat: match.threat });
      }
    }
    match.broadcast({ t: 'alert', m: 'Vey raid incoming!' });
    return { team, goal, count: n };
  }

  const mul = () => (surgeAt === null ? 1 : E.surgeDamage + E.surgeStepAdd * Math.floor((match.time - surgeAt) / E.surgeStepSeconds));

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
    leader, raid, damageMul: mul,
  };

  return {
    id: 'escalation',
    observe: true, // spectators see it (index.js)
    tick() {
      while (next !== null && match.time >= next) advance();
      if (match.time >= nextRaid) { raid(); nextRaid = match.time + E.raidEvery; }
    },
    modifyStructureDamage(dmg, s, attacker, source) {
      if (s.type !== 'stronghold' || !E.siege.sources.includes(source)) return dmg * mul();
      return Math.min(dmg, Math.max(0, s.hp - s.maxHp * E.siege.floor));
    },
    welcome: () => ({ level, next }),
  };
}
