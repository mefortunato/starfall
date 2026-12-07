// Team Locker (DESIGN §17.12, work package N.5d): a shared stash at each team's stronghold. A living
// soldier within the stronghold services range puts a *found* pack item into it (gear brought from the
// Vault or loadout, found = false, stays personal); a teammate in range takes it and gets an ordinary found
// item (lost on death like any other) in a free pack slot. Items keep their uid, base, tier and traits.
// The commander can reserve an item for one soldier or a profession and set the rule:
//   'anyone'   anyone may take an unreserved item; a reserved item only its holder (the soldier, or a soldier of the profession);
//   'reserved' only reserved items may be taken, and only by their holder.
// A full locker (LOCKER.capacity) expires its oldest unreserved item on the next put; when every item is
// reserved the put is refused. Numbers: locker-data.js. Bots use it through bot-locker.js.
//
// API (match.locker): list(team) → [{ id, item, by, name, res, at }], put(p, uid), take(p, id) → null or an error
// string; reserve(team, id, { to } | { prof } | null) → null or error; setRule(team, rule); rule(team); cap;
// canUse(p); stats { put, taken, reserved, expired } (match totals; stats.teams[team] the same per team).
// Messages: lockerput { uid }, lockertake { id }, lockerres { id, to?, prof? } (commander; none = clear),
// lockerrule { rule } (commander) from clients; lockerstate { items: [{ id, item, by, name, res }], rule, cap } to the
// own team on change and in welcome.sys.locker; refusals are `err` with id 'locker'.

import { SERVICES } from '../services-data.js';
import { PROFESSIONS } from '../professions-data.js';
import { LOCKER } from '../locker-data.js';

const clone = (v) => JSON.parse(JSON.stringify(v));
const isId = (v) => Number.isInteger(v) && v > 0;

export default function locker(match) {
  const lockers = [0, 1].map(() => ({ items: [], rule: LOCKER.defaultRule }));
  const lastMsg = new WeakMap(); // player → match time of their last locker message
  let nextId = 1;
  const newStats = () => ({ put: 0, taken: 0, reserved: 0, expired: 0 });
  const stats = { ...newStats(), teams: [newStats(), newStats()] };
  const count = (team, k) => { stats[k]++; stats.teams[team][k]++; };

  const profOf = (p) => match.professions?.of(p) ?? p.prof;
  const isSoldier = (p) => !!p && p.role === 'soldier';

  /** Alive soldier within the services range of their own stronghold, match running. */
  function canUse(p) {
    if (match.over || !isSoldier(p) || !p.alive || !p.pos || (p.team !== 0 && p.team !== 1)) return false;
    const d = match.services?.strongholdDistance(p) ?? Infinity;
    return d <= SERVICES.enterRadius + LOCKER.rangeSlack;
  }

  const holds = (p, res) => !!res && ((res.to !== undefined && res.to === p.id) || (res.prof !== undefined && res.prof === profOf(p)));

  function row(e) {
    const r = e.res ? { ...e.res } : null;
    if (r?.to !== undefined) r.name = match.players.get(r.to)?.name ?? '?';
    return { id: e.id, item: clone(e.item), by: e.by, name: e.name, res: r };
  }
  const stateMsg = (team) => ({ t: 'lockerstate', items: lockers[team].items.map(row), rule: lockers[team].rule, cap: LOCKER.capacity });
  const sync = (team) => match.toTeam(team, stateMsg(team));
  const err = (p, m) => { if (m) p.client?.send({ t: 'err', id: 'locker', m }); };
  const list = (team) => (lockers[team]?.items ?? []).map((e) => ({ ...row(e), at: e.at, rat: e.rat ?? null, released: !!e.released }));

  /** May p take entry e now (rule and reservation)? */
  function mayTake(p, e) {
    if (e.res) return holds(p, e.res);
    return lockers[p.team].rule === 'anyone';
  }

  function put(p, uid) {
    if (!canUse(p)) return 'Get closer to your stronghold to use the team locker.';
    const inv = match.inventory;
    if (!inv || typeof uid !== 'string') return 'No such item';
    const bag = inv.invOf(p);
    const k = bag.pack.findIndex((it) => it?.uid === uid);
    if (k < 0) return 'Only items in your pack can go in the locker';
    const item = bag.pack[k];
    if (!item.found) return 'That is your own gear: only found items can go in the locker';
    const L = lockers[p.team];
    if (L.items.length >= LOCKER.capacity) {
      const old = L.items.findIndex((e) => !e.res);
      if (old < 0) return 'The locker is full of reserved items';
      L.items.splice(old, 1);
      count(p.team, 'expired');
    }
    bag.pack[k] = null;
    L.items.push({ id: nextId++, item, by: p.id, name: String(p.name ?? '').slice(0, LOCKER.nameLength), res: null, at: match.time });
    count(p.team, 'put');
    inv.changed(p);
    sync(p.team);
    return null;
  }

  function take(p, id) {
    if (!canUse(p)) return 'Get closer to your stronghold to use the team locker.';
    const L = lockers[p.team];
    const k = isId(id) ? L.items.findIndex((e) => e.id === id) : -1;
    if (k < 0) return 'That item is no longer in the locker';
    const e = L.items[k];
    if (!mayTake(p, e)) return e.res ? 'That item is reserved for someone else' : 'The commander only allows reserved items to be taken';
    const inv = match.inventory;
    if (!inv || !inv.invOf(p).pack.includes(null)) return 'Pack full';
    L.items.splice(k, 1);
    e.item.found = true;
    inv.give(p, e.item);
    count(p.team, 'taken');
    sync(p.team);
    return null;
  }

  /** res: { to: soldier id } | { prof: profession id } | null (clear). */
  function reserve(team, id, res) {
    const L = lockers[team];
    const e = L && isId(id) ? L.items.find((x) => x.id === id) : null;
    if (!e) return 'That item is no longer in the locker';
    let next = null;
    if (res !== null && res !== undefined) {
      if (res.to !== undefined && res.to !== null) {
        const q = match.players.get(res.to);
        if (!isId(res.to) || !q || q.team !== team || q.role !== 'soldier') return 'Reserve it for a soldier of your team';
        next = { to: res.to };
      } else if (typeof res.prof === 'string' && Object.hasOwn(PROFESSIONS, res.prof)) {
        next = { prof: res.prof };
      } else return 'Reserve it for a soldier or a profession';
    }
    const same = JSON.stringify(e.res) === JSON.stringify(next);
    e.res = next;
    e.rat = next ? match.time : null;
    if (!next) e.released = true; // cleared by hand or by the AI commander's timeout: the AI does not reserve it again
    if (next && !same) count(team, 'reserved');
    if (!same) sync(team);
    return null;
  }

  function setRule(team, rule) {
    if (!LOCKER.rules.includes(rule)) return 'Unknown locker rule';
    if (lockers[team].rule === rule) return null;
    lockers[team].rule = rule;
    sync(team);
    return null;
  }

  match.locker = {
    list, put, take, reserve, setRule, canUse, stats, cap: LOCKER.capacity,
    rule: (team) => lockers[team].rule, mayTake: (p, e) => mayTake(p, e),
    holds,
  };

  /** Rate limit and role checks shared by the message handlers; true = go on. */
  function gate(p, commander = false) {
    if (commander && !(p.role === 'commander' && match.teams[p.team]?.commander === p.id)) { err(p, 'Only the commander can do that.'); return false; }
    if (!commander && !isSoldier(p)) { err(p, 'Only soldiers can use the locker.'); return false; }
    if (match.time - (lastMsg.get(p) ?? -99) < LOCKER.rateLimit) { err(p, 'Slow down.'); return false; }
    lastMsg.set(p, match.time);
    return true;
  }

  return {
    id: 'locker',

    onLeave(p) {
      lastMsg.delete(p);
      // A reservation for a soldier who left is cleared (the item goes back to the unreserved pool).
      const L = lockers[p.team];
      if (!L) return;
      let any = false;
      for (const e of L.items) if (e.res?.to === p.id) { e.res = null; any = true; }
      if (any) sync(p.team);
    },

    messages: {
      lockerput(p, msg) { if (gate(p)) err(p, put(p, msg?.uid)); },
      lockertake(p, msg) { if (gate(p)) err(p, take(p, msg?.id)); },
      lockerres(p, msg) {
        if (!gate(p, true)) return;
        const both = msg?.to !== undefined && msg?.to !== null && msg?.prof !== undefined && msg?.prof !== null;
        if (both) return err(p, 'Reserve it for one soldier or one profession.');
        const none = (msg?.to === undefined || msg.to === null) && (msg?.prof === undefined || msg.prof === null);
        err(p, reserve(p.team, msg?.id, none ? null : { to: msg.to, prof: msg.prof }));
      },
      lockerrule(p, msg) { if (gate(p, true)) err(p, setRule(p.team, msg?.rule)); },
    },

    welcome(p) {
      if (p.team !== 0 && p.team !== 1) return undefined;
      const { t, ...rest } = stateMsg(p.team);
      return rest;
    },
  };
}
