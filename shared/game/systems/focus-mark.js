// Focus marks (N.10d, DESIGN §17.10 item 5): the server half. A soldier or commander allowed to command (the team permission
// of systems/comms.js) marks an enemy soldier, alien (a camp boss too) or enemy structure; the whole team sees it. One mark
// per marker, FOCUS.teamCap per team (the oldest goes), FOCUS.expire s or until the target dies. Rules: focus.js; numbers:
// focus-data.js. A `focus` command (cmd) places the same mark (systems/comms.js calls fromCommand).
//
// Messages: mark { id (typed: 'p3', 's12', an entity's string id; or a number with `kind`), kind? } (client → server; id null
// clears the sender's own mark; refusals come back as `err` with id 'mark'), mark { id, idk, by, name, role, since, until }
// (server → own team: a new mark) and mark { id: null, by, was, why } (a mark ended: 'expired' | 'dead' | 'replaced' |
// 'cap' | 'cleared'). welcome.sys.focus = { marks: [the team's marks] }. No snapshot data.
//
// Bots: bots.js perceive() calls match.focus.prefer(bot, cands, view): a mark in view gets FOCUS.bot.weight on its target
// score once the bot passed an obedience roll for that mark (commands.js, seeded rng, rolled once per bot and mark). Bots
// mark their own fights (FOCUS.bot.mark). The auto-focus pair (synergies `tricks.followFocus`, Kestrel Deadeye) with chain
// combat on switches its fighting target to a mark in weapon range and sight, people and bots alike.
// API: match.focus = { mark(p, msg), fromCommand(p, id, idk, role), marksOf(team), prefer(bot, cands, view), carrier(p), stats }.

import { FOCUS } from '../focus-data.js';
import { parseMarkRef, markTarget, admitMark, preferMarks, followsFocus, markWire } from '../focus.js';
import { permissionError, rateAllow, obeys } from '../commands.js';
import { obeyContext } from '../bot-comms.js';
import { TARGETING as TW } from '../bots-data.js';
import { STRUCTURES } from '../data.js';
import { mulberry32 } from '../../terrain.js';

const F = FOCUS, R = FOCUS.refusals;

export default function focusMark(match) {
  const rng = mulberry32((match.seed ^ 0xf0c05) >>> 0);
  const teams = match.teams.map(() => ({ marks: [] }));
  const stamps = new Map();       // sender id → timestamps
  const rolls = new WeakMap();    // bot player → Map(mark seq → obeyed)
  const followed = new WeakMap(); // carrier → { id, at } (the last mark it was switched onto)
  const botMarkAt = new WeakMap(); // bot player → time of its last mark
  let seq = 0, followT = 0, botT = F.bot.mark.think;
  const stats = {
    placed: 0, byRole: { commander: 0, field: 0, player: 0, ai: 0, bot: 0 }, fromCmd: 0, botMarks: 0, refused: 0, cleared: 0,
    ended: { expired: 0, dead: 0, replaced: 0, cap: 0, cleared: 0 }, rolls: 0, obeyed: 0, preferred: 0, follows: 0, markedKills: 0,
  };

  const refuse = (p, why) => { stats.refused++; p?.client?.send({ t: 'err', m: why, id: 'mark' }); return { ok: false, why }; };
  const roleOf = (p) => match.comms?.roleOf(p) ?? (p.role === 'commander' ? 'commander' : p.bot ? 'bot' : 'player');
  const senderOk = (p) => !!p && (p.role === 'commander' || (p.role === 'soldier' && !!p.alive));

  function end(team, mk, why) {
    const T = teams[team];
    const i = T.marks.indexOf(mk);
    if (i >= 0) T.marks.splice(i, 1);
    stats.ended[why] = (stats.ended[why] ?? 0) + 1;
    match.toTeam(team, { t: 'mark', id: null, by: mk.by, was: mk.id, why });
  }

  /** Places a checked mark for p on ref ({ id, idk }) and tells the team. */
  function place(p, ref, role) {
    const T = teams[p.team], now = match.time;
    const rec = { id: ref.id, idk: ref.idk, by: p.id, name: p.name, role, since: now, until: now + F.expire, seq: ++seq };
    const { list, dropped } = admitMark(T.marks, rec);
    T.marks = list;
    for (const d of dropped) {
      stats.ended[d.why]++;
      if (d.mark.by !== rec.by || d.mark.id !== rec.id) match.toTeam(p.team, { t: 'mark', id: null, by: d.mark.by, was: d.mark.id, why: d.why });
    }
    stats.placed++;
    stats.byRole[role] = (stats.byRole[role] ?? 0) + 1;
    match.toTeam(p.team, { t: 'mark', ...markWire(rec) });
    return rec;
  }

  /** The target check shared by `mark` and the focus command: null when ref may be marked by p, else the refusal. */
  function targetError(p, ref) {
    const t = markTarget(match, ref, p.team);
    if (!t || !F.kinds.includes(t.kind)) return R.target;
    if (t.kind === 'player' && match.abilities?.isCloaked?.(t.obj)) return R.cloaked;
    return null;
  }

  /** The `mark` message (people and bots): sender, permission, rate, target. Returns { ok, why?, mark? }. */
  function mark(p, msg = {}) {
    if (!senderOk(p) || match.over) return refuse(p, R.sender);
    const T = teams[p.team];
    if (msg.id === null) { // clear my own mark
      const mine = T.marks.find((x) => x.by === p.id);
      if (mine) { stats.cleared++; end(p.team, mine, 'cleared'); }
      return { ok: true };
    }
    const role = roleOf(p);
    const perm = match.comms ? permissionError(match.comms.permOf(p.team), role) : null;
    if (perm) return refuse(p, perm);
    const ref = parseMarkRef(msg.id, msg.kind);
    const bad = ref ? targetError(p, ref) : R.target;
    if (bad) return refuse(p, bad);
    let own = stamps.get(p.id);
    if (!own) stamps.set(p.id, own = []);
    if (!rateAllow(own, match.time, F.rate)) return refuse(p, R.rate);
    return { ok: true, mark: place(p, ref, role) };
  }

  /** A `focus` command that passed systems/comms.js (permission, rate, shape): the same mark. Returns true when placed. */
  function fromCommand(p, id, idk, role) {
    if (!senderOk(p) || match.over) return false;
    const ref = typeof id === 'string' ? parseMarkRef(id) : parseMarkRef(id, idk);
    if (!ref || targetError(p, ref)) return false;
    place(p, ref, role);
    stats.fromCmd++;
    return true;
  }

  const marksOf = (team) => teams[team]?.marks ?? [];
  const carrier = (p) => followsFocus(p);

  // ---------------------------------------------------------------- bots

  /** Did bot q pass its obedience roll for mark mk (rolled once per bot and mark; its own marks always)? */
  function obeysMark(q, mk) {
    if (mk.by === q.id) return true;
    let m = rolls.get(q);
    if (!m) rolls.set(q, m = new Map());
    if (m.has(mk.seq)) return m.get(mk.seq);
    if (m.size > 16) m.clear();
    const { obey } = obeys(obeyContext(q.bot, { role: mk.role, k: 'focus' }), rng);
    stats.rolls++;
    if (obey) stats.obeyed++;
    m.set(mk.seq, obey);
    return obey;
  }

  /** bots.js perceive(): raises the score of the team's marks (and adds a mark in sight it had not listed). */
  function prefer(bot, cands, view) {
    const p = bot.p, marks = teams[p.team]?.marks;
    if (!marks?.length || !match.combat) return;
    const c = match.combat;
    const follow = followsFocus(p) && c.optionsOf(p).chain;
    const n = preferMarks(cands, marks, (mk) => {
      if (follow && c.canAttack(p, mk.id) === null) return F.follow.botWeight;
      return obeysMark(p, mk) ? F.bot.weight : null;
    }, (mk, w) => {
      const t = markTarget(match, mk, p.team);
      if (!t) return null;
      const d = Math.hypot(t.x - p.pos.x, t.z - p.pos.z);
      if (d > view || c.canAttack(p, mk.id, Infinity) !== null) return null; // only one it can see
      return [(TW.base[t.kind] ?? TW.base.player) - d * TW.dist + w, mk.id, t.kind];
    });
    stats.preferred += n;
  }

  const wantsMark = (q, t) => {
    const W = F.bot.mark.what;
    if (t.kind === 'player') return W.player;
    if (t.kind === 'alien') return W.boss && (t.obj.campRole === 'boss' || F.bot.mark.bosses.includes(t.obj.type));
    const def = STRUCTURES[t.obj.type];
    return (W.turret && !!def?.turret) || (W.goal && match.teams[q.team].order?.sid === t.obj.id);
  };

  /** Bots mark the enemy they fight when it is worth it and friends are near (so AI-only matches use marks too). */
  function botMarks() {
    const M = F.bot.mark, now = match.time;
    for (const q of match.players.values()) {
      if (!q.bot || q.role !== 'soldier' || !q.alive) continue;
      const bot = q.bot;
      if (!bot.tid || !['player', 'alien', 'structure'].includes(bot.tkind)) continue;
      if (now - (botMarkAt.get(q) ?? -1e9) < M.cooldown) continue;
      const T = teams[q.team];
      if (T.marks.length >= F.teamCap || T.marks.some((x) => x.id === bot.tid || x.by === q.id)) continue;
      const ref = parseMarkRef(bot.tid);
      const t = ref ? markTarget(match, ref, q.team) : null;
      if (!t || Math.hypot(t.x - q.pos.x, t.z - q.pos.z) > M.within || !wantsMark(q, t)) continue;
      let allies = 0;
      for (const o of match.players.values()) if (o !== q && o.team === q.team && o.alive && o.role === 'soldier' && Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z) < M.allyRange) allies++;
      if (allies < M.allies) continue;
      const chance = M.chance * (match.comms?.roleOf(q) === 'field' ? M.fieldMul : 1);
      if (rng() >= chance) continue;
      botMarkAt.set(q, now);
      if (mark(q, { id: bot.tid }).ok) stats.botMarks++;
    }
  }

  // ---------------------------------------------------------------- the auto-focus pair

  function follow() {
    const c = match.combat;
    if (!c) return;
    const now = match.time;
    for (const p of match.players.values()) {
      if (!p.alive || p.role !== 'soldier' || !followsFocus(p)) continue;
      const marks = teams[p.team].marks;
      if (!marks.length || !c.optionsOf(p).chain) continue;
      const cur = c.engagedOf(p);
      if (cur && marks.some((x) => x.id === cur)) continue; // already on a mark
      let best = null, bd = Infinity;
      for (const mk of marks) {
        const t = markTarget(match, mk, p.team);
        if (!t || c.canAttack(p, mk.id) !== null) continue; // weapon range and line of sight
        const last = followed.get(p);
        if (last && last.id === mk.id && now - last.at < F.follow.again) continue; // it just left this one
        const d = Math.hypot(t.x - p.pos.x, t.z - p.pos.z);
        if (d < bd) { bd = d; best = mk; }
      }
      if (!best) continue;
      if (c.engage(p, best.id) === null && c.engagedOf(p) === best.id) {
        followed.set(p, { id: best.id, at: now });
        stats.follows++;
        p.client?.send({ t: 'combat', id: best.id, focus: 1 });
      }
    }
  }

  match.focus = { mark, fromCommand, marksOf, prefer, carrier, stats };

  const isMarked = (id) => teams.some((T) => T.marks.some((x) => x.id === id));

  return {
    id: 'focus',
    onLeave(p) { stamps.delete(p.id); },
    tick(dt) {
      const now = match.time;
      for (let i = 0; i < teams.length; i++) {
        for (const mk of [...teams[i].marks]) {
          if (now >= mk.until) end(i, mk, 'expired');
          else if (!markTarget(match, mk, i)) end(i, mk, 'dead');
        }
      }
      if (match.over) return;
      followT -= dt;
      if (followT <= 0) { followT = F.follow.every; follow(); }
      botT -= dt;
      if (botT <= 0) { botT = F.bot.mark.think; botMarks(); }
    },
    onKill(victim) { if (isMarked(`p${victim.id}`)) stats.markedKills++; },
    onAlienKilled(a) { if (isMarked(a.id)) stats.markedKills++; },
    onStructureDestroyed(s) { if (isMarked(`s${s.id}`)) stats.markedKills++; },
    messages: {
      mark(p, msg) { mark(p, msg ?? {}); },
    },
    welcome(p) { return { marks: marksOf(p.team).map(markWire) }; },
  };
}
