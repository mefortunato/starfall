// Assaults and the late commander powers (DESIGN §17.21). An assault is called at a forward outpost (a relay or a field structure away
// from home): the team gathers there, its fallen come back faster, and when it goes in everyone present hits structures harder for a
// while, the more the better. Deep Scan shows an area; Blackout silences the enemy's turrets in one. Numbers: assault-data.js.
//
// API (match.assault): call(team, sid, { orders }) -> { ok } | { error }, go(team), cancel(team), check(team, sid) -> null | text, anchors(team) (the
//   outposts an assault may start from, nearest the enemy first is the caller's business), of(team) -> { phase, ... } | null, bonusOf(soldier | unit), stats.
// Wire: client -> match `muster` { op: 'call' | 'go' | 'cancel', sid? (else the outpost nearest the enemy) }; match -> own team `mst` { ph: 0 none | 1 gathering | 2 pushing, x, z, sid, until,
//   n, pct, ready } (on change and every second while gathering); welcome.sys.assault is the same record plus the blackout zones; `dark` { x, z, r, until }.

import { STRUCTURES, POWERS, structureName } from '../data.js';
import { intelOf } from '../ai-vision.js';
import { combineStats } from '../stats.js';
import { MUSTER as M, SCAN, BLACKOUT, ASSAULT_TEXT as T } from '../assault-data.js';

const r1 = (v) => Math.round(v * 10) / 10;

export default function assault(match) {
  const cur = [null, null];          // { phase: 'gather' | 'push', sid, x, z, since, until, bonus, members: Set(ids), orders }
  const ready = [0, 0];              // match time the next one may be called
  const scans = [], dark = [];       // { team, x, z, r, until }
  let syncAt = 0;
  const stats = { called: [0, 0], pushed: [0, 0], present: [0, 0], cancelled: 0, lost: 0, scans: [0, 0], blackouts: [0, 0] };

  const near = (o, a, r) => Math.hypot(o.x - a.x, o.z - a.z) <= r;
  const soldiers = (team) => [...match.players.values()].filter((p) => p.team === team && p.role === 'soldier');

  /** Finished own outposts an assault may start from. */
  function anchors(team) {
    const home = match.teams[team].stronghold;
    return [...match.structures.values()].filter((s) => s.team === team && s.progress >= 1 && s.hp > 0 && !near(s, home, M.minHomeDist)
      && (s.type === 'beacon' || !!match.fieldPads?.on(s)));
  }
  /** The outpost nearest the enemy (as far as the team knows where that is), or null: where a call without a place goes. */
  function bestAnchor(team) {
    const goal = intelOf(match, team).farBase();
    return anchors(team).sort((a, b) => Math.hypot(a.x - goal.x, a.z - goal.z) - Math.hypot(b.x - goal.x, b.z - goal.z) || a.id - b.id)[0] ?? null;
  }
  function check(team, sid) {
    if (match.over) return T.over;
    if (cur[team]) return T.running;
    if (match.time < ready[team]) return T.wait(Math.ceil(ready[team] - match.time));
    if (!anchors(team).some((s) => s.id === sid)) return T.place;
    if (match.teams[team].flux < M.cost) return T.poor(M.cost);
    return null;
  }

  function present(team, a) {
    const ids = [];
    let s = 0, u = 0;
    for (const p of soldiers(team)) if (p.alive && near(p.pos, a, M.radius)) { ids.push(`p${p.id}`); s++; }
    for (const e of match.warband?.of(team) ?? []) if (near(e.pos, a, M.radius)) { ids.push(e.id); u++; }
    return { ids, s, u, bonus: Math.min(M.max, M.base + s * M.perSoldier + u * M.perUnit) + (match.production?.fx(team, 'muster') ?? 0) };
  }

  function call(team, sid, { orders = true } = {}) {
    const error = check(team, sid);
    if (error) return { error };
    const s = match.structures.get(sid);
    match.teams[team].flux -= M.cost;
    const secs = s.mk === 2 ? M.gatherForward : M.gather;
    cur[team] = { phase: 'gather', sid, x: s.x, z: s.z, since: match.time, until: match.time + secs, bonus: 0, members: new Set(), orders };
    stats.called[team]++;
    if (orders) match.setOrder(team, { kind: 'move', x: s.x, z: s.z, sid: null });
    match.toTeam(team, { t: 'note', m: T.gather(structureName(s.type, team)) });
    match.hook('onMuster', team, s.x, s.z, 'gather', false);
    sync(team);
    return { ok: true };
  }

  function go(team, forced = false) {
    const a = cur[team];
    if (a?.phase !== 'gather') return { error: T.none };
    if (!forced && match.time - a.since < M.minGather) return { error: T.early };
    const q = present(team, a);
    if (!q.ids.length) { end(team, T.off); return { error: T.none }; }
    a.phase = 'push'; a.until = match.time + M.push; a.bonus = q.bonus; a.members = new Set(q.ids);
    stats.pushed[team]++; stats.present[team] += q.s + q.u;
    refresh(a);
    if (a.orders) {
      const intel = intelOf(match, team), known = intel.enemyBase(), goal = known ?? intel.farBase(); // not found yet: toward where it must be
      match.setOrder(team, { kind: known ? 'attack' : 'move', x: goal.x, z: goal.z, sid: known?.id ?? null });
    }
    match.toTeam(team, { t: 'note', m: T.push(q.s + q.u, Math.round(q.bonus * 100)) });
    match.toTeam(1 - team, { t: 'alert', m: T.warn });
    match.hook('onMuster', team, a.x, a.z, 'horns', false);
    sync(team);
    return { ok: true, n: q.ids.length };
  }

  function refresh(a) { for (const id of a.members) { const p = id[0] === 'p' ? match.players.get(+id.slice(1)) : null; if (p?.alive) match.refreshStats(p); } }
  function end(team, text) {
    const a = cur[team];
    if (!a) return;
    cur[team] = null;
    ready[team] = match.time + M.cooldown;
    refresh(a);
    if (text) match.toTeam(team, { t: 'note', m: text });
    sync(team);
  }
  function cancel(team) {
    const a = cur[team];
    if (a?.phase !== 'gather') return { error: T.none };
    stats.cancelled++;
    match.teams[team].flux += M.cost;
    end(team, T.off);
    ready[team] = match.time;
    sync(team);
    return { ok: true };
  }

  const memberId = (o) => (typeof o.id === 'string' ? o.id : `p${o.id}`);
  const pushing = (o) => { const a = o && cur[o.team]; return a?.phase === 'push' && a.members.has(memberId(o)) ? a : null; };

  function state(team) {
    const a = cur[team];
    if (!a) return { ph: 0, ready: r1(ready[team]) };
    const q = a.phase === 'gather' ? present(team, a) : null;
    return { ph: q ? 1 : 2, x: r1(a.x), z: r1(a.z), sid: a.sid, until: r1(a.until), n: q ? q.s + q.u : a.members.size, pct: Math.round((q ? q.bonus : a.bonus) * 100), ready: r1(ready[team]) };
  }
  const sync = (team) => match.toTeam(team, { t: 'mst', ...state(team) });
  const zoneRow = (z) => ({ x: r1(z.x), z: r1(z.z), r: z.r, until: r1(z.until) });

  match.assault = { call, go, cancel, check, anchors, bestAnchor, of: (team) => cur[team], bonusOf: (o) => pushing(o)?.bonus ?? 0, readyAt: (team) => ready[team], again(team) { ready[team] = Math.min(ready[team], match.time); }, stats };

  return {
    id: 'assault',

    tick() {
      const t = match.time;
      for (const list of [scans, dark]) for (let i = list.length - 1; i >= 0; i--) if (t >= list[i].until) list.splice(i, 1);
      const tellNow = t >= syncAt;
      if (tellNow) syncAt = t + 1;
      for (const team of [0, 1]) {
        const a = cur[team];
        if (!a) continue;
        if (a.phase === 'gather') {
          if (!match.structures.has(a.sid)) { stats.lost++; end(team, T.lost); } else if (t >= a.until) go(team, true); else if (tellNow) sync(team);
        } else if (t >= a.until) end(team, T.end);
      }
    },

    onKill(v) { cur[v.team]?.members.delete(`p${v.id}`); }, // the fallen lose it: an assault is what arrives together
    respawnDelay(s, p) { return cur[p.team]?.phase === 'gather' ? s * M.respawn : s; },
    playerStats(st, p) { return pushing(p) ? combineStats(st, { dmgTaken: M.taken, speed: M.speed }) : st; },
    modifyStructureDamage(dmg, s, attacker) { return attacker ? dmg * (1 + (pushing(attacker)?.bonus ?? 0)) : dmg; },

    powerCheck(why, team, kind) {
      if (why) return why;
      const d = POWERS[kind], tech = match.teams[team].tech;
      if (d.tech && match.production && !match.production.has(team, d.tech)) return T.blackoutReq;
      return (d.req ?? []).some((r) => !tech.has(r)) ? (kind === 'scan' ? T.scanReq : T.blackoutReq) : null;
    },
    onPower(team, kind, x, z) {
      if (kind === 'scan') { scans.push({ team, o: { x, z }, r: POWERS.scan.radius, until: match.time + SCAN.seconds }); stats.scans[team]++; }
      if (kind !== 'blackout') return;
      const zone = { team, x, z, r: POWERS.blackout.radius, until: match.time + BLACKOUT.seconds };
      dark.push(zone); stats.blackouts[team]++;
      match.broadcast({ t: 'dark', ...zoneRow(zone) });
    },
    visionSources(out, team) { for (const s of scans) if (s.team === team) out.push({ o: s.o, r: s.r }); return out; },
    turretActive(ok, s) { return ok && !dark.some((z) => z.team !== s.team && near(s, z, z.r + STRUCTURES[s.type].radius)); },

    messages: {
      muster(p, msg) {
        if (p.role !== 'commander') return;
        const r = msg.op === 'call' ? call(p.team, anchors(p.team).some((s) => s.id === Number(msg.sid)) ? Number(msg.sid) : bestAnchor(p.team)?.id) : msg.op === 'go' ? go(p.team) : msg.op === 'cancel' ? cancel(p.team) : {};
        if (r.error) p.client?.send({ t: 'err', m: r.error });
      },
    },

    welcome(p) { return { ...state(p.team), dark: dark.map(zoneRow) }; },
  };
}
