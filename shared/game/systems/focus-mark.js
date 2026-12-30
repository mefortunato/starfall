// Focus marks (N.10d, DESIGN §17.10 item 5): the server half. A soldier or commander allowed to command (the team permission
// of systems/comms.js) marks an enemy soldier, alien (a camp boss too) or enemy structure; the whole team sees it. One mark
// per marker, FOCUS.teamCap per team (the oldest goes), FOCUS.expire s or until the target dies. Rules: focus.js; numbers:
// focus-data.js. A `focus` command (cmd) places the same mark (systems/comms.js calls fromCommand).
//
// A soldier may also mark for their squad only (`squad: true`, systems/squads.js): just that squad sees it, is told of it and
// gets the bot preference and the Spotter bonus from it. Squad marks have their own cap (FOCUS.squadCap).
//
// Messages: mark { id (typed: 'p3', 's12', an entity's string id; or a number with `kind`), kind?, squad? } (client → server; id null
// clears the sender's own mark; refusals come back as `err` with id 'mark'), mark { id, idk, by, name, role, since, until }
// (server → own team, or the squad when `sq` is its index: a new mark) and mark { id: null, by, was, why } (a mark ended: 'expired' | 'dead' | 'replaced' |
// 'cap' | 'cleared'). welcome.sys.focus = { marks: [the marks the receiver may see] }. No snapshot data.
//
// Bots: bots.js perceive() calls match.focus.prefer(bot, cands, view): a mark in view gets FOCUS.bot.weight on its target
// score once the bot passed an obedience roll for that mark (commands.js, seeded rng, rolled once per bot and mark). Bots
// mark their own fights (FOCUS.bot.mark). The Spotter pair (synergies `tricks.followFocus`,
// Kestrel Deadeye) deals x dmgMul damage to its team's marks, and its bots go for them first.
// API: match.focus = { mark(p, msg), fromCommand(p, id, idk, role), marksOf(team), prefer(bot, cands, view), carrier(p), stats }.

import { FOCUS } from '../focus-data.js';
import { parseMarkRef, markTarget, admitMark, markVisible, preferMarks, followsFocus, markWire } from '../focus.js';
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
  const botMarkAt = new WeakMap(); // bot player → time of its last mark
  let seq = 0, botT = F.bot.mark.think;
  const stats = {
    placed: 0, squad: 0, byRole: { commander: 0, field: 0, player: 0, ai: 0, bot: 0 }, fromCmd: 0, botMarks: 0, refused: 0, cleared: 0,
    ended: { expired: 0, dead: 0, replaced: 0, cap: 0, cleared: 0 }, rolls: 0, obeyed: 0, preferred: 0, spotted: 0, markedKills: 0,
  };

  const refuse = (p, why) => { stats.refused++; p?.client?.send({ t: 'err', m: why, id: 'mark' }); return { ok: false, why }; };
  const roleOf = (p) => match.comms?.roleOf(p) ?? (p.role === 'commander' ? 'commander' : p.bot ? 'bot' : 'player');
  const senderOk = (p) => !!p && (p.role === 'commander' || (p.role === 'soldier' && !!p.alive));

  const squadOf = (p) => (p.role === 'soldier' ? match.squads?.of(p) ?? null : null);
  /** The marks soldier or commander p may see. */
  const marksFor = (p) => { const sq = squadOf(p); return (teams[p.team]?.marks ?? []).filter((mk) => markVisible(mk, sq)); };
  /** A mark event goes to the team, or to the squad the mark is for. */
  const tell = (team, sq, msg) => (sq === null ? match.toTeam(team, msg) : match.broadcast(msg, (p) => p.team === team && squadOf(p) === sq));
  const gone = (mk, why) => ({ t: 'mark', id: null, by: mk.by, was: mk.id, why });

  // A soldier who changes squad loses the old squad's marks and their own squad mark, and hears the new squad's.
  match.squads?.listen((p) => {
    const T = teams[p.team], sq = match.squads.of(p);
    for (const mk of T.marks.filter((x) => x.sq !== null && x.by === p.id)) {
      p.client?.send(gone(mk, 'cleared')); // no longer in the squad end() tells
      end(p.team, mk, 'cleared');
    }
    for (const mk of T.marks) if (mk.sq !== null) p.client?.send(mk.sq === sq ? { t: 'mark', ...markWire(mk) } : gone(mk, 'cleared'));
  });

  function end(team, mk, why) {
    const T = teams[team];
    const i = T.marks.indexOf(mk);
    if (i >= 0) T.marks.splice(i, 1);
    stats.ended[why] = (stats.ended[why] ?? 0) + 1;
    tell(team, mk.sq, gone(mk, why));
  }

  /** Places a checked mark for p on ref ({ id, idk }) and tells the team. */
  function place(p, ref, role, sq = null) {
    const T = teams[p.team], now = match.time;
    const rec = { id: ref.id, idk: ref.idk, by: p.id, name: p.name, role, since: now, until: now + F.expire, seq: ++seq, sq };
    const { list, dropped } = admitMark(T.marks, rec);
    T.marks = list;
    for (const d of dropped) {
      stats.ended[d.why]++;
      // the same marker on the same target for the same audience is just refreshed by the new event below
      if (d.mark.by !== rec.by || d.mark.id !== rec.id || d.mark.sq !== rec.sq) tell(p.team, d.mark.sq, gone(d.mark, d.why));
    }
    stats.placed++;
    if (sq !== null) stats.squad++;
    stats.byRole[role] = (stats.byRole[role] ?? 0) + 1;
    tell(p.team, sq, { t: 'mark', ...markWire(rec) });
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
    const sq = msg.squad ? squadOf(p) : null;
    if (msg.squad && sq === null) return refuse(p, R.squad);
    return { ok: true, mark: place(p, ref, role, sq) };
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

  const marksOf = (team) => teams[team]?.marks ?? []; // all of the team's marks, squad marks (sq set) included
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
    const p = bot.p, marks = marksFor(p);
    if (!marks.length || !match.combat) return;
    const c = match.combat;
    const follow = followsFocus(p);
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
      const sq = squadOf(q);
      if (T.marks.some((x) => x.by === q.id || (x.id === bot.tid && markVisible(x, sq)))) continue;
      const ref = parseMarkRef(bot.tid);
      const t = ref ? markTarget(match, ref, q.team) : null;
      if (!t || Math.hypot(t.x - q.pos.x, t.z - q.pos.z) > M.within || !wantsMark(q, t)) continue;
      let allies = 0, others = 0;
      for (const o of match.players.values()) {
        if (o === q || o.team !== q.team || !o.alive || o.role !== 'soldier' || Math.hypot(o.pos.x - q.pos.x, o.pos.z - q.pos.z) >= M.allyRange) continue;
        allies++;
        if (squadOf(o) !== sq) others++;
      }
      if (allies < M.allies) continue;
      const own = sq !== null && !others && M.squadKinds.includes(t.kind); // only squadmates around: keep it in the squad
      const audience = own ? sq : null;
      if (T.marks.filter((x) => x.sq === audience).length >= (own ? F.squadCap : F.teamCap)) continue;
      const chance = M.chance * (match.comms?.roleOf(q) === 'field' ? M.fieldMul : 1);
      if (rng() >= chance) continue;
      botMarkAt.set(q, now);
      if (mark(q, { id: bot.tid, squad: own }).ok) stats.botMarks++;
    }
  }

  match.focus = { mark, fromCommand, marksOf, marksFor, prefer, carrier, stats };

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
      botT -= dt;
      if (botT <= 0) { botT = F.bot.mark.think; botMarks(); }
    },
    modifyAttack(info, p, id) {
      if (!p?.arsenal || !followsFocus(p) || !marksFor(p).some((x) => x.id === id)) return info;
      stats.spotted++;
      return { ...info, dmgMul: info.dmgMul * F.follow.pairTricks[`${p.race}.${p.prof}`].dmgMul };
    },
    onKill(victim) { if (isMarked(`p${victim.id}`)) stats.markedKills++; },
    onAlienKilled(a) { if (isMarked(a.id)) stats.markedKills++; },
    onStructureDestroyed(s) { if (isMarked(`s${s.id}`)) stats.markedKills++; },
    messages: {
      mark(p, msg) { mark(p, msg ?? {}); },
    },
    welcome(p) { return { marks: marksFor(p).map(markWire) }; },
  };
}
