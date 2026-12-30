// Squads (DESIGN §17.10): every soldier of a team is in one of two squads (squads-data.js). A new soldier goes to the
// smaller one; a person may switch; bots move over when the sizes differ by two or more. The commander has no squad.
// Only squad-only focus marks use them (systems/focus-mark.js). Nothing random.
//
// Messages: squad { n } (client → server: join squad n), squad { id, n } (server → own team: soldier id is in squad n; an
// event, also the refusal's `err` with id 'squad'). welcome.sys.squads = { of: [[id, n]] } for the receiver's team.
// API: match.squads = { of(p) -> n | null, join(p, n), listen(fn(p)), stats }.

import { SQUADS } from '../squads-data.js';
import { rateAllow } from '../commands.js';

export default function squads(match) {
  const of = new Map();        // soldier id → squad index
  const stamps = new Map();    // person id → switch timestamps
  const listeners = [];
  const stats = { switched: 0, balanced: 0 };
  const COUNT = SQUADS.names.length;
  const soldiers = (team) => [...match.players.values()].filter((q) => q.team === team && q.role === 'soldier');
  const sizes = (team) => {
    const n = new Array(COUNT).fill(0);
    for (const q of soldiers(team)) if (of.has(q.id)) n[of.get(q.id)]++;
    return n;
  };
  function set(p, n) {
    of.set(p.id, n);
    match.toTeam(p.team, { t: 'squad', id: p.id, n });
    for (const fn of listeners) fn(p);
  }
  /** The squad of soldier p (assigned on first ask), or null for a commander or spectator. */
  function squadOf(p) {
    if (!p || p.role !== 'soldier') return null;
    if (!of.has(p.id)) {
      const n = sizes(p.team);
      set(p, n.indexOf(Math.min(...n)));
    }
    return of.get(p.id);
  }
  /** Bots even the squads out, newest first, so people stay where they chose. */
  function balance(team) {
    for (;;) {
      const n = sizes(team), big = n.indexOf(Math.max(...n)), small = n.indexOf(Math.min(...n));
      if (n[big] - n[small] < 2) return;
      const bot = soldiers(team).reverse().find((q) => q.bot && of.get(q.id) === big);
      if (!bot) return;
      stats.balanced++;
      set(bot, small);
    }
  }
  function join(p, n) {
    if (!p || p.role !== 'soldier' || match.over) return false;
    const refuse = (m) => { p.client?.send({ t: 'err', m, id: 'squad' }); return false; };
    if (!Number.isInteger(n) || n < 0 || n >= COUNT) return refuse(SQUADS.text.bad);
    if (squadOf(p) === n) return true;
    let own = stamps.get(p.id);
    if (!own) stamps.set(p.id, own = []);
    if (!rateAllow(own, match.time, SQUADS.rate)) return refuse(SQUADS.text.rate);
    stats.switched++;
    set(p, n);
    balance(p.team);
    return true;
  }

  match.squads = { of: squadOf, join, listen: (fn) => listeners.push(fn), stats };

  return {
    id: 'squads',
    onLeave(p) { of.delete(p.id); stamps.delete(p.id); },
    tick() {
      for (const p of match.players.values()) squadOf(p);
      for (const t of match.teams) balance(t.id);
    },
    messages: { squad(p, msg) { join(p, msg?.n); } },
    welcome(p) {
      squadOf(p);
      return { of: [...of].filter(([id]) => match.players.get(id)?.team === p.team) };
    },
  };
}
