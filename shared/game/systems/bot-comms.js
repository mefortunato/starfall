// Bots and the AI commander on team comms (N.10b, DESIGN §17.10): call-outs in team chat, answers to commands, their own
// commands, and the AI commander's orders as commands. Data: comms-lines-data.js; the bot rules: bot-comms.js; the
// command slots and rules: systems/comms.js (it must run before this system: it is earlier in the list).
//
//  - Lines go out as team chat { t: 'chat', id, name, color, m, team, kind } with kind 'callout' | 'order' | 'ack' (the
//    AI commander's lines have id null). Limits: one call-out per bot per LINE_RATE.perBot s, a team cap for call-outs
//    and one for all lines; acks skip the per-bot limit.
//  - Every accepted command (match.comms.listen) is answered. A person's team command: each living bot rolls obedience
//    (commands.js; seeded comms rng): obeying bots drop their camp, hunt or guard job and follow it (bot.cmd); the first
//    few answer "On it", one decliner says why. A person commander's command also becomes the team's order (bots that
//    declined go back to it once free). The AI commander's own team commands only mirror team.order, so bots need not
//    roll. A direct command (to) is always answered. A bot's call (need, rally) is heard by bots within range: the chance
//    gets a bonus and at most a few join.
//  - Bots call: `need` (hurt in a fight with a medic on the team) and `rally` (pushing an enemy structure almost alone; a
//    field commander bot uses the team slot when it is free). The AI commander turns its order changes into team
//    commands and gives its camp and nest soldiers clearcamp / clearnest direct commands.
// API: match.botComms = { say(team, speaker, kind, text, opts), clear(team) (tests), stats }.

import { LINES, LINE_RATE as LR, BOT_COMMS as BCM, AI_ORDERS, ORDER_MIRROR, AI_VOICE } from '../comms-lines-data.js';
import { OBEDIENCE } from '../comms-data.js';
import { pickLine, placeWords, answer, applyCommand, midFight } from '../bot-comms.js';
import { rateAllow } from '../commands.js';
import { partyOf } from '../bot-camps.js';
import { structureName } from '../data.js';
import { mulberry32 } from '../../terrain.js';

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const hpShare = (o) => (o && o.maxHp > 0 ? o.hp / o.maxHp : 1);
const fits = (stamps, now, { count, window }) => stamps.filter((t) => t > now - window).length < count;

export default function botComms(match) {
  const rng = mulberry32((match.seed ^ 0xc0aa5) >>> 0);
  const teams = match.teams.map(() => ({ lines: [], callouts: [], aiLineAt: -1e9, aiKey: null, aiAt: -1e9, said: new WeakSet(), assigned: new WeakSet(), pushed: new Map(), fieldRallyAt: -1e9 }));
  const bots = new WeakMap(); // player → { lineAt, was: {...}, needAt, rallyAt }
  const stats = {
    callouts: 0, orderLines: 0, acks: 0, declineLines: 0, dropped: 0, byLine: {},
    heard: 0, obeyed: 0, declined: 0, joined: 0, botCalls: 0, fieldCmds: 0, aiCommands: 0, mirrored: 0, aiAssign: { camp: 0, nest: 0 },
  };
  const bs = (p) => { let s = bots.get(p); if (!s) bots.set(p, s = { lineAt: -1e9, was: {}, needAt: -1e9, rallyAt: -1e9 }); return s; };
  const think = { t: BCM.think };

  /** Posts one line to `team` from speaker (a soldier, or null for the AI commander). Returns true if it went out. */
  function say(team, speaker, kind, text, { line = kind } = {}) {
    if (!text || match.over) return false;
    const T = teams[team], now = match.time;
    const s = speaker ? bs(speaker) : null;
    if (kind === 'callout') {
      if ((s && now - s.lineAt < LR.perBot) || !fits(T.callouts, now, LR.callouts)) { stats.dropped++; return false; }
    }
    if (!rateAllow(T.lines, now, LR.team)) { stats.dropped++; return false; }
    if (kind === 'callout') { T.callouts.push(now); if (T.callouts.length > 20) T.callouts.shift(); }
    if (s && kind !== 'ack') s.lineAt = now;
    const from = speaker ? { id: speaker.id, name: speaker.name, color: speaker.color } : { id: null, name: AI_VOICE.name, color: AI_VOICE.color };
    match.toTeam(team, { t: 'chat', ...from, m: text, team, kind });
    if (kind === 'callout') stats.callouts++; else if (kind === 'order') stats.orderLines++; else if (kind === 'ack') stats.acks++;
    stats.byLine[line] = (stats.byLine[line] ?? 0) + 1;
    return true;
  }

  const teamBots = (team) => [...match.players.values()].filter((q) => q.team === team && q.bot && q.role === 'soldier' && q.alive);
  const where = (team, at) => placeWords(match, team, at.x, at.z);

  /** A bot answers rec; returns true when it obeyed. `talk`: { acks, declines } left for this command. */
  function respond(q, rec, scope, talk, bonus = 0) {
    stats.heard++;
    const a = answer(q.bot, rec, rng, bonus, OBEDIENCE.hurtBelow);
    if (a.obey && applyCommand(q.bot, rec, scope)) {
      stats.obeyed++;
      if (talk.acks > 0 && say(q.team, q, 'ack', pickLine(rng, rec.k === 'need' ? 'ackNeed' : 'ack'), { line: 'ack' })) talk.acks--;
      return true;
    }
    stats.declined++;
    if (!a.obey && talk.declines > 0 && say(q.team, q, 'ack', pickLine(rng, LINES.decline[a.reason]), { line: 'decline' })) { talk.declines--; stats.declineLines++; }
    return false;
  }

  /** A person commander's command becomes the team's order (bots read team.order). */
  function mirrorOrder(team, rec) {
    const kind = ORDER_MIRROR[rec.k];
    if (!kind) return;
    let x = rec.x, z = rec.z;
    if (rec.k === 'retreat') { const h = match.teams[team].stronghold; if (!h) return; x = h.x; z = h.z; }
    if (!Number.isFinite(x)) return;
    const s = rec.k === 'attack' && rec.id !== null ? match.structures.get(rec.id) : null;
    match.setOrder(team, { kind, x, z, sid: s && s.team !== team ? s.id : null });
    stats.mirrored++;
  }

  function onCommand(rec, scope, sender) {
    if (match.over) return;
    const team = sender.team;
    if (scope === 'team') {
      if (rec.role === 'commander') mirrorOrder(team, rec);
      if (rec.role === 'ai') return; // the AI commander's own order: bots already follow team.order
      const talk = { acks: LR.acksPerCommand, declines: LR.declinesPerCommand };
      for (const q of teamBots(team)) if (q !== sender) respond(q, rec, scope, talk);
    } else if (scope === 'direct') {
      const q = match.players.get(rec.to);
      if (!q?.bot || !q.alive) return;
      const assigned = rec.role === 'ai' && (rec.k === 'clearcamp' ? !!partyOf(match, team)?.members.has(q.id) : rec.k === 'clearnest' ? !!match.teams[team].ai?.party?.members.has(q.id) : false);
      if (assigned) { stats.heard++; stats.obeyed++; say(team, q, 'ack', pickLine(rng, 'ack'), { line: 'ack' }); return; } // the AI already sent it
      respond(q, rec, scope, { acks: 1, declines: 1 });
    } else if (scope === 'call') {
      const range = rec.k === 'need' ? BCM.needRange : BCM.hear.range;
      const near = teamBots(team).filter((q) => q !== sender && !q.bot.cmd && flat(q.pos, sender.pos) < range)
        .sort((a, b) => (rec.k === 'need' ? hasMender(b) - hasMender(a) : 0) || flat(a.pos, sender.pos) - flat(b.pos, sender.pos) || a.id - b.id);
      const talk = { acks: 1, declines: 0 };
      let joined = 0;
      for (const q of near) {
        if (joined >= BCM.hear.maxJoin) break;
        if (respond(q, rec, scope, talk, BCM.hear.joinBonus)) { joined++; stats.joined++; }
      }
    }
  }
  const hasMender = (q) => (q.arsenal?.items.includes('mender') ? 1 : 0);

  match.comms?.listen(onCommand);

  /** Issues a command for p (a bot or the AI seat) and counts it. */
  function issue(p, msg) {
    const r = match.comms?.issue(p, msg);
    return r?.ok ? r : null;
  }

  // ---------------------------------------------------------------- bots: call-outs and own calls

  function botThink(q) {
    const bot = q.bot, s = bs(q), now = match.time, team = q.team, T = teams[team];
    const was = s.was;
    const chance = () => rng() < BCM.callChance;
    // Call-outs on a change of job.
    const P = bot.camp;
    if (P && !T.said.has(P)) {
      T.said.add(P);
      if (chance()) say(team, q, 'callout', pickLine(rng, P.site === 'nest' ? 'nest' : 'camp', { where: where(team, P) }), { line: P.site === 'nest' ? 'nest' : 'camp' });
    } else if (bot.hunt && bot.hunt.nest !== was.hunt && !P) {
      if (chance()) say(team, q, 'callout', pickLine(rng, 'nest', { where: where(team, bot.hunt) }), { line: 'nest' });
    }
    if (bot.guard && !was.guard && chance()) say(team, q, 'callout', pickLine(rng, 'guard', { where: where(team, bot.guard) }), { line: 'guard' });
    const retreat = bot.retreating();
    if (retreat && !was.retreat && chance()) say(team, q, 'callout', pickLine(rng, 'retreat'), { line: 'retreat' });
    const recall = !!match.recall?.channeling(q);
    if (recall && !was.recall) say(team, q, 'callout', pickLine(rng, 'recall'), { line: 'recall' });
    const trip = !!bot.trip;
    if (trip && !was.trip && !recall && chance()) say(team, q, 'callout', pickLine(rng, 'trip'), { line: 'trip' });
    // Pushing an enemy structure of its own choosing (not the team's order target): once per structure per team a while.
    const g = !bot.inFight() && !P && !bot.hunt && !bot.guard && !bot.cmd && !bot.defending() ? bot.goal() : null; // (a defender's goal draws match.rnd)
    const gs = g?.kind === 'structure' ? match.structures.get(g.id) : null;
    const order = match.teams[team].order;
    if (gs && gs.team !== team && gs.id !== order?.sid && now - (T.pushed.get(gs.id) ?? -1e9) > LR.perBot * 3 && chance()) {
      if (say(team, q, 'callout', pickLine(rng, 'push', { what: structureName(gs.type, gs.team).toLowerCase(), where: where(team, gs) }), { line: 'push' })) T.pushed.set(gs.id, now);
    }
    s.was = { hunt: bot.hunt?.nest ?? null, guard: !!bot.guard, retreat, recall, trip };

    // Own calls.
    const hp = hpShare(q);
    if (hp < BCM.need.hp && midFight(bot) && !hasMender(q) && now - s.needAt > BCM.need.cooldown
      && teamBots(team).some((o) => o !== q && hasMender(o))) {
      s.needAt = now;
      if (issue(q, { k: 'need', call: true })) { stats.botCalls++; say(team, q, 'order', pickLine(rng, 'need', { where: where(team, q.pos) }), { line: 'need' }); }
    }
    if (gs && gs.team !== team && flat(gs, q.pos) < BCM.rally.push && now - s.rallyAt > BCM.rally.cooldown && !midFight(bot)) {
      const allies = teamBots(team).filter((o) => o !== q && flat(o.pos, q.pos) < BCM.rally.range).length;
      if (allies <= BCM.rally.allies) {
        s.rallyAt = now;
        const field = match.comms.roleOf(q) === 'field' && !match.comms.activeOf(team) && now - T.fieldRallyAt > BCM.field.rallyCooldown;
        const r = issue(q, { k: 'rally', x: q.pos.x, z: q.pos.z, call: !field });
        if (r) {
          if (r.scope === 'team') { stats.fieldCmds++; T.fieldRallyAt = now; } else stats.botCalls++;
          say(team, q, 'order', pickLine(rng, 'rally', { where: where(team, q.pos) }), { line: 'rally' });
        }
      }
    }
  }

  /** Drops a bot's team-scope command when the team's command changed or ended. */
  function checkStale(q) {
    const c = q.bot.cmd;
    if (c && c.scope === 'team' && match.comms.activeOf(q.team) !== c.rec) q.bot.cmd = null;
  }

  // ---------------------------------------------------------------- the AI commander

  function aiThink(team) {
    const t = match.teams[team], ai = t.ai, T = teams[team], now = match.time;
    if (!ai || t.commander !== null) return;
    const seat = ai.seat;
    // Its order as a team command (only on a change, never over a person's command: lower priority is refused anyway).
    const o = t.order;
    const key = o ? `${o.kind}:${o.sid ?? ''}:${Math.round(o.x)}:${Math.round(o.z)}` : null;
    if (key && key !== T.aiKey && now - T.aiAt >= AI_ORDERS.minGap) {
      const k = AI_ORDERS.mirror[o.kind];
      const act = match.comms.activeOf(team);
      if (k && (!act || act.role === 'ai' || act.role === 'bot')) {
        T.aiKey = key; T.aiAt = now;
        if (issue(seat, { k, x: o.x, z: o.z })) {
          stats.aiCommands++;
          const s = o.sid ? match.structures.get(o.sid) : null;
          const base = t.stronghold && Math.hypot(o.x - t.stronghold.x, o.z - t.stronghold.z) < 30;
          const near = s ?? nearestOwn(team, o);
          const line = k === 'attack' ? 'aiAttack' : k === 'rally' ? 'aiRally' : base ? 'aiDefend' : 'aiHold';
          const what = near ? structureName(near.type, near.team).toLowerCase() : '';
          if (now - T.aiLineAt >= LR.aiOrder && say(team, null, 'order', pickLine(rng, line, { what, where: where(team, o) }), { line })) T.aiLineAt = now;
        }
      }
    }
    // Its camp soldier and nest soldiers get their job as a direct command.
    const P = partyOf(match, team);
    if (P && P.by === 'ai' && !T.assigned.has(P)) {
      T.assigned.add(P);
      assign(team, seat, 'clearcamp', P, [...P.members], 'aiCamp');
    }
    const H = ai.party;
    if (H && !T.assigned.has(H)) {
      T.assigned.add(H);
      assign(team, seat, 'clearnest', H, [...H.members], 'aiNest');
    }
  }

  function assign(team, seat, k, at, ids, line) {
    let first = null;
    for (const id of ids) {
      if (!match.players.get(id)?.alive) continue;
      if (issue(seat, { k, x: at.x, z: at.z, to: id })) {
        stats.aiCommands++;
        stats.aiAssign[k === 'clearcamp' ? 'camp' : 'nest']++;
        first ??= match.players.get(id);
      }
    }
    if (first) say(team, null, 'order', pickLine(rng, line, { name: first.name, where: where(team, at) }), { line });
  }

  function nearestOwn(team, at) {
    let best = null, bd = 40;
    for (const s of match.structures.values()) {
      if (s.team !== team) continue;
      const d = Math.hypot(s.x - at.x, s.z - at.z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /** Forgets a team's line stamps and the bots' last lines (tests). */
  function clear(team) {
    const T = teams[team];
    T.lines.length = 0; T.callouts.length = 0;
    for (const q of match.players.values()) if (q.team === team) bs(q).lineAt = -1e9;
  }

  match.botComms = { say, clear, stats };

  return {
    id: 'botComms',
    tick(dt) {
      if (match.over || !match.comms) return;
      think.t -= dt;
      if (think.t > 0) return;
      think.t = BCM.think;
      for (const q of match.players.values()) {
        if (!q.bot || q.role !== 'soldier') continue;
        checkStale(q);
        if (q.alive) botThink(q);
      }
      for (let i = 0; i < match.teams.length; i++) aiThink(i);
    },
  };
}
