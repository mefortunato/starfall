// Team commands, permissions and field commanders (N.10a, DESIGN §17.10): the server half. Pure rules are in commands.js,
// numbers in comms-data.js. Chat call-outs and the bot half come in N.10b, the client in N.10c, focus marks in N.10d.
//
// One active command per team (scope 'team' for now). A command has a sender role (commander > field > player > bot);
// lower priority is ignored while a higher one is active, equal priority replaces only after the lock, higher at once.
//
// Messages: cmd { k, x?, z?, id? (typed: 'p3' soldier, 's12' structure, an entity's string id; or a number with `kind`) } (client → server; refusals come back as `err` with id 'cmd'), cmdinfo { k, x, z, id, by,
// name, role, since, until } / { k: null } (server → own team only: the active command, or cleared; an event), fcmd
// { op: 'appoint' | 'revoke' | 'perm', id?, perm? } (commander → server) and fcmd { perm, fields: [ids] } (server → own
// team, on change). welcome.sys.comms = { perm, fields, active } for the receiver's team.
// API: match.comms = { issue(p, msg), activeOf(team), permOf(team), fieldsOf(team), roleOf(p), appoint(p, id), revoke(p, id),
// setPerm(p, perm), directOf(pid), callOf(pid), listen(fn), stats }.
//
// N.10b scopes (besides the team's one active command):
//  - `to` (a teammate soldier's id): a direct command to one soldier ({ t: 'cmd', k, ..., to }). It has its own slot per
//    receiver with the same priority and lock rules and never touches the team's command; the receiver (a person) gets
//    `cmdinfo { ..., to }`. Bots do not send direct commands. The AI commander uses them for its camp and nest soldiers.
//  - A plain bot's command (role 'bot') is a call: kept per sender (`callOf`), heard by nearby teammates (bot-comms), never
//    in the team slot, so a bot never replaces anyone's command. Field commander bots still use the team slot.
//  - The AI commander's seat (commander.js `seat`, no client) issues as role 'ai' (priority between bot and player).
// Every accepted command is passed to the `listen` callbacks as (record, scope 'team' | 'direct' | 'call', sender).
// N.10d: a valid `focus` command also places the sender's focus mark (match.focus.fromCommand), whatever the slot says.

import { COMMS, AI_COMMS } from '../comms-data.js';
import { checkCommand, resolveConflict, makeActive, permissionError, rateAllow, roleOf as roleFor, priorityOf, isActive } from '../commands.js';
import { MATCH } from '../data.js';
import { knows } from '../ai-vision.js';

const R = COMMS.refusals;

export default function comms(match) {
  const teams = match.teams.map(() => ({ active: null, perm: COMMS.defaultPermission, fields: new Set(), stamps: [], aiThink: AI_COMMS.think }));
  const senderStamps = new Map(); // player id → timestamps
  const fcmdStamps = new Map();
  const stats = { issued: 0, replaced: 0, ignored: 0, refused: 0, appointed: 0, revoked: 0, direct: 0, calls: 0, byKind: {}, byRole: { commander: 0, field: 0, player: 0, ai: 0, bot: 0 } };
  const direct = new Map(); // receiver id → active direct command
  const calls = new Map();  // bot id → its last call
  const listeners = [];

  const isCommander = (p) => p.role === 'commander';
  const isSoldier = (p) => p.role === 'soldier' && !!p.alive;
  // Player and structure ids are both small integers, so a target id is typed: 'p3' (soldier), 's12' (structure), or an
  // entity's own string id ('a5'); `kind` ('player' | 'structure' | 'entity') with a plain number does the same. A bare number
  // with no kind keeps the old order (player, entity, structure) for old clients.
  const KIND = { p: 'player', s: 'structure', player: 'player', structure: 'structure', entity: 'entity' };
  function parseRef(id, kind) {
    if (id === undefined || id === null) return { id: null, kind: null };
    const m = typeof id === 'string' ? /^([ps])(\d+)$/.exec(id) : null;
    if (m) return { id: Number(m[2]), kind: KIND[m[1]] };
    return { id, kind: Object.hasOwn(KIND, kind) ? KIND[kind] : null };
  }
  const thing = (id, kind) => {
    if (kind === 'player') return match.players.get(id) ?? null;
    if (kind === 'structure') return match.structures.get(id) ?? null;
    if (kind === 'entity') return match.entities.get(id) ?? null;
    return match.players.get(id) ?? match.entities.get(id) ?? match.structures.get(id) ?? null;
  };
  const at = (e) => (e.pos ? { x: e.pos.x, z: e.pos.z } : { x: e.x, z: e.z });

  const roleOf = (p) => (p.ai ? 'ai' : roleFor({ isCommander: isCommander(p), isField: teams[p.team].fields.has(p.id), isBot: !!p.bot }));
  const err = (p, m) => p.client?.send({ t: 'err', m, id: 'cmd' });
  const refuse = (p, why) => { stats.refused++; err(p, why); return { ok: false, action: 'refuse', why }; };

  function info(team) {
    const a = teams[team].active;
    return a && isActive(a, match.time) ? { k: a.k, x: a.x, z: a.z, id: a.id, idk: a.idk, by: a.by, name: a.name, role: a.role, since: a.since, until: a.until } : { k: null };
  }
  const sendInfo = (team) => match.toTeam(team, { t: 'cmdinfo', ...info(team) });
  const teamState = (team) => ({ perm: teams[team].perm, fields: [...teams[team].fields] });
  const sendState = (team) => match.toTeam(team, { t: 'fcmd', ...teamState(team) });

  /** The nearest own-side seam with stock to `from` (else to the stronghold) that the team knows of, as { x, z }. */
  function seamMark(team, from) {
    const at0 = from ?? match.teams[team].stronghold;
    let best = null, bd = Infinity;
    for (const s of match.gathering?.seams ?? []) {
      if (s.side !== team || s.stock < 1 || !knows(match, team, 'seam', s.id)) continue;
      const d = Math.hypot(s.x - at0.x, s.z - at0.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best ? { x: Math.round(best.x * 10) / 10, z: Math.round(best.z * 10) / 10 } : {};
  }

  /** The whole path of one command: sender, permission, rate, shape, conflict. Returns { ok, action, why? }. */
  function issue(p, msg) {
    if (!p || !(isCommander(p) || isSoldier(p))) return refuse(p ?? { client: null }, R.sender);
    if (match.over) return refuse(p, R.over);
    const T = teams[p.team], role = roleOf(p), now = match.time;
    const perm = permissionError(T.perm, role);
    if (perm) return refuse(p, perm);
    let own = senderStamps.get(p.id);
    if (!own) senderStamps.set(p.id, own = []);
    if (!rateAllow(own, now, COMMS.rate.perSender)) return refuse(p, R.rate);
    if (!rateAllow(T.stamps, now, COMMS.rate.perTeam)) return refuse(p, R.rate);
    const ref = parseRef(msg.id, msg.kind);
    const shape = checkCommand({ ...msg, id: ref.id }, MATCH.arenaRadius, (id, k) => {
      const e = thing(id, ref.kind);
      if (!e || e.alive === false || (e.hp !== undefined && e.hp <= 0)) return null;
      if (k === 'follow') return e.role === 'soldier' && e.team === p.team ? at(e) : null;
      if (k === 'focus') {
        if (e.team === p.team) return null;
        if (match.vision && !match.vision.canSee(p.team, e)) return null;
        if (match.abilities?.isCloaked?.(e)) return null;
        return at(e);
      }
      return at(e);
    }, p.pos ? { x: p.pos.x, z: p.pos.z } : null);
    if (!shape.ok) return refuse(p, shape.why);
    if (shape.cmd.id !== null) shape.cmd.idk = ref.kind ?? (match.players.has(shape.cmd.id) ? 'player' : match.entities.has(shape.cmd.id) ? 'entity' : 'structure');
    // N.10d: a focus command also places the sender's focus mark (systems/focus-mark.js), even when the command slot is busy.
    const marked = shape.cmd.k === 'focus' && !!match.focus?.fromCommand(p, shape.cmd.id, shape.cmd.idk, role);
    let scope = 'team', to = null;
    if (msg.to !== undefined && msg.to !== null) {
      to = match.players.get(msg.to);
      if (role === 'bot' || !to || to === p || to.team !== p.team || to.role !== 'soldier') return refuse(p, R.to);
      scope = 'direct';
    } else if (role === 'bot' || (p.bot && msg.call)) scope = 'call'; // a field commander bot may still call (msg.call)
    const slot = scope === 'direct' ? direct.get(to.id) : scope === 'call' ? null : T.active;
    const res = resolveConflict(slot, { priority: priorityOf(role) }, now);
    if (!res.ok) { stats.ignored++; if (!marked) err(p, res.why); return { ...res, marked }; }
    // A gather order marks a seam: the one at the place given, else the nearest own seam with stock to whoever is ordered.
    const spot = shape.cmd.k === 'gather' && Number.isFinite(shape.cmd.x);
    if (shape.cmd.k === 'gather' && !spot) Object.assign(shape.cmd, seamMark(p.team, (to ?? p).pos));
    const rec = makeActive(shape.cmd, p, role, now);
    if (spot) rec.spot = true;
    if (scope === 'direct') { rec.to = to.id; direct.set(to.id, rec); stats.direct++; }
    else if (scope === 'call') { rec.call = true; calls.set(p.id, rec); stats.calls++; }
    else T.active = rec;
    stats.issued++;
    if (res.action === 'replace') stats.replaced++;
    stats.byKind[shape.cmd.k] = (stats.byKind[shape.cmd.k] ?? 0) + 1;
    stats.byRole[role]++;
    if (scope === 'team') sendInfo(p.team);
    else if (scope === 'direct') to.client?.send({ t: 'cmdinfo', k: rec.k, x: rec.x, z: rec.z, id: rec.id, idk: rec.idk, by: rec.by, name: rec.name, role, since: rec.since, until: rec.until, to: to.id });
    for (const fn of listeners) fn(rec, scope, p);
    return { ...res, scope };
  }

  function commanderOnly(p) {
    if (!isCommander(p) || match.over) { p.client?.send({ t: 'err', m: R.fcmd, id: 'fcmd' }); return false; }
    return true;
  }

  function appoint(p, id) {
    if (!commanderOnly(p)) return false;
    const q = match.players.get(id);
    const T = teams[p.team];
    if (!q || q.team !== p.team || q.role !== 'soldier') { p.client?.send({ t: 'err', m: R.fcmdTarget, id: 'fcmd' }); return false; }
    if (T.fields.has(q.id)) return true;
    if (T.fields.size >= COMMS.maxFieldCommanders) { p.client?.send({ t: 'err', m: R.fcmdMax, id: 'fcmd' }); return false; }
    T.fields.add(q.id);
    stats.appointed++;
    sendState(p.team);
    return true;
  }
  function revoke(p, id) {
    if (!commanderOnly(p)) return false;
    if (!teams[p.team].fields.delete(id)) return false;
    stats.revoked++;
    sendState(p.team);
    return true;
  }
  function setPerm(p, perm) {
    if (!commanderOnly(p)) return false;
    if (!['everyone', 'field', 'commander'].includes(perm)) { p.client?.send({ t: 'err', m: R.fcmdPerm, id: 'fcmd' }); return false; }
    if (teams[p.team].perm !== perm) { teams[p.team].perm = perm; sendState(p.team); }
    return true;
  }

  function onFcmd(p, msg) {
    if (p.client) {
      if (!rateAllow(fcmdStamps.get(p.id) ?? (fcmdStamps.set(p.id, []), fcmdStamps.get(p.id)), match.time, COMMS.fcmdRate)) return p.client.send({ t: 'err', m: R.rate, id: 'fcmd' });
    }
    if (msg.op === 'appoint') appoint(p, msg.id);
    else if (msg.op === 'revoke') revoke(p, msg.id);
    else if (msg.op === 'perm') setPerm(p, msg.perm);
  }

  const rating = (q) => {
    const W = AI_COMMS.rating;
    return (q.kills ?? 0) * W.kills + (q.assists ?? 0) * W.assists + (q.deaths ?? 0) * W.deaths + (q.damage ?? 0) * W.damage;
  };

  /** The AI commander's seat appoints its best-rated bots (data rule) and keeps the default permission. */
  function aiThink(team) {
    const T = teams[team];
    if (T.perm !== AI_COMMS.permission) { T.perm = AI_COMMS.permission; sendState(team); }
    const seat = match.teams[team].ai?.seat;
    if (!seat) return;
    const bots = [...match.players.values()].filter((q) => q.team === team && q.role === 'soldier' && q.bot);
    while (T.fields.size < Math.min(AI_COMMS.fieldCommanders, COMMS.maxFieldCommanders)) {
      let best = null;
      for (const q of bots) if (!T.fields.has(q.id) && (!best || rating(q) > rating(best) || (rating(q) === rating(best) && q.id < best.id))) best = q;
      if (!best) break;
      T.fields.add(best.id);
      stats.appointed++;
      sendState(team);
    }
  }

  const live = (r) => (isActive(r, match.time) ? r : null);
  match.comms = {
    issue, activeOf: (team) => live(teams[team].active), permOf: (team) => teams[team].perm, fieldsOf: (team) => [...teams[team].fields], roleOf,
    appoint, revoke, setPerm, stats, directOf: (pid) => live(direct.get(pid)), callOf: (pid) => live(calls.get(pid)), listen: (fn) => listeners.push(fn),
  };

  return {
    id: 'comms',
    onLeave(p) {
      senderStamps.delete(p.id); fcmdStamps.delete(p.id); direct.delete(p.id); calls.delete(p.id);
      const T = teams[p.team];
      if (T.fields.delete(p.id)) sendState(p.team);
      if (T.active?.by === p.id) { T.active = null; sendInfo(p.team); }
    },
    tick(dt) {
      for (const map of [direct, calls]) for (const id of map.keys()) if (!match.players.has(id)) map.delete(id);
      for (let i = 0; i < teams.length; i++) {
        const T = teams[i];
        if (T.active && !isActive(T.active, match.time)) { T.active = null; sendInfo(i); }
        let changed = false;
        for (const id of T.fields) if (!match.players.has(id)) { T.fields.delete(id); changed = true; }
        if (changed) sendState(i);
        if (match.teams[i].commander === null) {
          T.aiThink -= dt;
          if (T.aiThink <= 0) { T.aiThink = AI_COMMS.think; aiThink(i); }
        }
      }
    },
    messages: {
      cmd(p, msg) { issue(p, msg ?? {}); },
      fcmd(p, msg) { onFcmd(p, msg ?? {}); },
    },
    welcome(p) { return { ...teamState(p.team), active: info(p.team) }; },
  };
}
