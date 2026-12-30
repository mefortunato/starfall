// Outcomes and the draft (DESIGN §2, §4, §9, work package P5.3). Online matches only (the server sets settings.draft); solo
// never has it, so nothing can persist from solo play. The Match never sees accounts: it sees items and player ids, and the
// server (server/outcome.js) maps those to stashes.
//
//  * Brought gear. A join message may carry `bring`: stash items the SERVER validated (the lobby strips a client's own `bring`),
//    each { suid, base, tier, traits }. onJoin re-checks them against the match's gear budget (bringError), hands them to the
//    soldier as brought (`found: false`) items and remembers which match item is which stash item.
//  * The result. When the match ends the system looks at where every item is (inventories, crates, Vault, Locker) and decides
//    each brought item's fate: kept (carried by its owner on the winning team), banked (in the Vault: kept whatever happens),
//    pool (carried by the owner on the losing team, or dropped / taken: it becomes loot), forfeit (the owner left early: lost,
//    to the pool when their team lost), spent (a used-up utility). Found items that are not banked go to the pool. Found
//    items banked go to whoever banked them.
//  * The draft. The winning team drafts the pool, one item each, in contribution order (people, bots and the AI commander together, by score; DRAFT.botsLast puts bots after
//    every person). A turn lasts DRAFT.pickSeconds; a winner who does not pick in time, or
//    who left, gets the best item (value: gear rating, tier, lowest pool id). Everything is seeded: same match, same order.
//  * Persistence is not here: `match.draft.result()` is a plain object the server turns into stash writes.
//
// Messages: `draft { pick: <pool id> }` (client -> match, winners, on their turn). Server -> client `draft`:
//   { k: 'start', pool: [{ id, src: 'found' | 'brought', item }], order: [{ id, name, team, bot, role, score }], turn: pid | null, left: s, pick: s, winner }
//   { k: 'turn', turn: pid, left: s }          { k: 'pick', id: pid, name, pool: poolId, item, auto: bool }
//   { k: 'done', picks: [{ id, name, pool, item }] }         (the server adds { k: 'result', ... } after saving, see server/outcome.js)
// welcome.sys.draft = the same start data plus `phase` while a draft is running or done (a reconnect during the draft).
// API (match.draft): { on, phase: 'off' | 'play' | 'wait' | 'draft' | 'done', done, result(), abandon(), finishNow(), state(), stats, brought(p) }.

import { DRAFT, DRAFT_TEXT as T } from '../draft-data.js';
import { SLOTS, getBase, gearRating, loadoutRating, validateItem } from '../items.js';
import { mulberry32 } from '../../terrain.js';
import { ALIENS } from '../aliens-data.js';

const pub = (it) => ({ base: it.base, tier: it.tier, traits: (it.traits || []).map((t) => ({ id: t.id, roll: t.roll })) });
const ID = /^itm_[a-f0-9]{1,64}$/;
const NO_DEEDS = Object.freeze({ captures: 0, defences: 0, alienKills: 0, alienXp: 0, healed: 0, repaired: 0, dominance: 0, perkPicks: 0 });

/** Value of an item for the AI pick (higher is better). */
export const valueOf = (it) => gearRating(it) * DRAFT.value.rating + (it.tier || 0) * DRAFT.value.tier;

/**
 * Why a list of brought items cannot go into a match with this gear budget, or null. items: [{ suid, base, tier, traits }].
 * Soldier gear and commander modules are each checked against the whole budget (DESIGN §2).
 */
export function bringError(items, budget) {
  if (!Array.isArray(items)) return T.bringInvalid;
  if (!items.length) return null;
  if (!(budget > 0)) return T.bringFresh;
  if (items.length > DRAFT.bring.maxItems) return T.bringTooMany(DRAFT.bring.maxItems);
  const seen = new Set();
  const soldier = [], modules = [];
  for (const it of items) {
    if (!it || typeof it !== 'object' || typeof it.suid !== 'string' || !ID.test(it.suid) || !validateItem(it)) return T.bringInvalid;
    if (seen.has(it.suid)) return T.bringRepeat;
    seen.add(it.suid);
    (getBase(it.base).kind === 'module' ? modules : soldier).push(it);
  }
  if (loadoutRating(soldier) > budget) return T.bringOver('gear', budget);
  if (loadoutRating(modules) > budget) return T.bringOver('modules', budget);
  return null;
}

export default function draft(match) {
  const on = !!match.settings?.draft;
  const stats = { joined: 0, brought: 0, refused: 0, pool: 0, poolFound: 0, poolBrought: 0, drafters: 0, humans: 0, bots: 0, picks: 0, auto: 0, botPicks: 0, seconds: 0, forfeited: 0,
    contrib: { captures: 0, defences: 0, aliens: 0, healed: 0, repaired: 0, dominance: 0, perkPicks: 0 } }; // what fed the contribution score
  const deeds = new Map();     // pid -> { captures, defences, alienXp, healed, repaired, dominance, perkPicks }
  const holders = new Map();   // field n -> Set of player ids who captured or defended it for its owner
  const brought = new Map();   // match item uid -> { suid, pid, team, item }
  const leavers = new Map();   // pid -> { pid, team, name }: left before the end
  let phase = on ? 'play' : 'off';
  let clock = 0, turnClock = 0, turn = -1;
  let order = [], pool = [], picks = [], res = null, over = null;
  const gone = new Set();      // winners who left during the draft
  const spent = new Set();     // brought utility uids whose charges were all consumed

  const err = (p, m) => p?.client?.send({ t: 'err', id: 'draft', m });

  function deed(p, key, n, role = 'soldier') {
    if (!p || p.role !== role || !(n > 0)) return;
    let d = deeds.get(p.id);
    if (!d) deeds.set(p.id, d = { ...NO_DEEDS });
    d[key] += n;
  }

  // ---------------------------------------------------------------- brought gear

  function onJoin(p, msg) {
    if (!on || !Array.isArray(msg?.bring) || !msg.bring.length) return;
    const bad = bringError(msg.bring, match.settings.gearBudget ?? 0);
    if (bad) { stats.refused++; return err(p, `${bad} Nothing was brought.`); }
    for (const it of msg.bring) {
      if ([...brought.values()].some((b) => b.suid === it.suid)) { stats.refused++; continue; } // one stash item, one place
      const item = match.inventory.newItem(it, { found: false });
      item.owner = p.id;
      if (!match.inventory.give(p, item, { equip: true })) continue; // no room: it simply stays home
      brought.set(item.uid, { suid: it.suid, pid: p.id, team: p.team, item: pub(it) });
      stats.brought++;
    }
    stats.joined++;
  }

  // ---------------------------------------------------------------- where everything is

  function* locations() {
    const inv = match.inventory;
    for (const p of match.players.values()) {
      const bag = inv.invOf(p);
      for (const it of bag.pack) if (it) yield { it, kind: 'carry', pid: p.id };
      for (const arr of Object.values(bag.eq)) for (const it of arr) if (it) yield { it, kind: 'carry', pid: p.id };
      for (const it of Object.values(bag.mods)) if (it) yield { it, kind: 'carry', pid: p.id };
    }
    for (const c of inv.crates.values()) for (const it of c.items) yield { it, kind: 'crate' };
    for (const t of [0, 1]) {
      for (const e of match.vault?.list(t) ?? []) yield { it: e.item, kind: 'vault', pid: e.by };
      for (const e of match.locker?.list(t) ?? []) yield { it: e.item, kind: 'locker' };
    }
  }

  /** The result of the match for winner (0 | 1, or null when nobody won: an abandoned match). Pure of the clock. */
  function resolve(winner) {
    const fates = new Map(); // match item uid -> fate of a brought item
    const found = [];        // pool candidates: { item, src }
    const banked = [];       // { pid, item } found items banked
    for (const { it, kind, pid } of locations()) {
      const b = brought.get(it.uid);
      if (kind === 'vault') {
        if (b && !it.found) fates.set(it.uid, 'banked');
        else { banked.push({ pid, item: pub(it) }); if (b) fates.set(it.uid, 'lost'); }
        continue;
      }
      if (b && !it.found && kind === 'carry' && pid === b.pid) {
        if (winner === b.team) fates.set(it.uid, 'kept');
        else { fates.set(it.uid, 'lost'); if (winner !== null) found.push({ it, src: 'brought' }); }
        continue;
      }
      if (b) fates.set(it.uid, 'lost'); // dropped or taken: it is loot now
      if (winner !== null && (it.found || b)) found.push({ it, src: 'found' });
    }
    const out = [];
    for (const [uid, b] of brought) {
      let fate = fates.get(uid);
      if (!fate) {
        fate = !spent.has(uid) && leavers.has(b.pid) ? 'forfeit' : 'spent';
        if (fate === 'forfeit') stats.forfeited++;
        if (fate === 'forfeit' && winner !== null && winner !== b.team) found.push({ it: { ...b.item, uid }, src: 'brought' });
      }
      out.push({ suid: b.suid, pid: b.pid, fate, item: b.item });
    }
    return { brought: out, banked, found };
  }

  function buildPool(found) {
    const list = found.map(({ it, src }) => ({ item: pub(it), src, v: valueOf(it), n: Number(String(it.uid).replace(/\D/g, '')) || 0 }));
    list.sort((a, b) => b.v - a.v || a.item.base.localeCompare(b.item.base) || a.n - b.n);
    stats.poolFound = list.filter((x) => x.src === 'found').length;
    stats.poolBrought = list.length - stats.poolFound;
    return list.slice(0, DRAFT.poolMax).map((x, i) => ({ id: i + 1, src: x.src, item: x.item }));
  }

  // ---------------------------------------------------------------- contribution and order

  const median = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const tieOf = (pid) => mulberry32((match.seed ^ DRAFT.tieSalt ^ Math.imul(pid, 0x9e3779b1)) >>> 0)();

  function contribution() {
    const S = DRAFT.score, rows = new Map();
    const bankedBy = new Map();
    for (const t of [0, 1]) for (const e of match.vault?.list(t) ?? []) bankedBy.set(e.by, (bankedBy.get(e.by) ?? 0) + 1);
    for (const p of match.players.values()) {
      if (p.role !== 'soldier') continue;
      const d = deeds.get(p.id);
      const extra = d ? d.captures * S.capture + d.defences * S.defend + d.alienXp * S.alienXp + d.healed * S.heal + d.repaired * S.repair + d.dominance * S.dominance + d.perkPicks * S.perkPick : 0;
      rows.set(p.id, Math.round((p.damage || 0) * S.damage + (p.kills || 0) * S.kill + (p.assists || 0) * S.assist + (bankedBy.get(p.id) ?? 0) * S.banked + extra));
    }
    for (const p of match.players.values()) {
      if (p.role === 'soldier') continue;
      const mates = [...match.players.values()].filter((q) => q.team === p.team && q.role === 'soldier').map((q) => rows.get(q.id) ?? 0);
      const picked = (deeds.get(p.id)?.perkPicks ?? 0) * S.perkPick;
      rows.set(p.id, Math.round(median(mates) + (match.teams[p.team].built || 0) * S.built + picked));
    }
    return rows;
  }

  function buildOrder(winner) {
    const score = contribution();
    const list = [...match.players.values()].filter((p) => p.team === winner).map((p) => ({
      id: p.id, name: p.name, team: p.team, bot: !!p.bot, role: p.role, score: score.get(p.id) ?? 0, tie: tieOf(p.id),
    }));
    list.sort((a, b) => (DRAFT.botsLast ? Number(a.bot) - Number(b.bot) : 0) || b.score - a.score || a.tie - b.tie || a.id - b.id);
    return list.map(({ tie, ...r }) => r);
  }

  // ---------------------------------------------------------------- the draft

  const startMsg = (left) => ({ t: 'draft', k: 'start', winner: over?.winner ?? null, pool, order, turn: order[turn]?.id ?? null, left: Math.max(0, Math.round(left * 10) / 10), pick: DRAFT.pickSeconds });
  const best = () => pool.reduce((a, b) => (!a || valueOf(b.item) > valueOf(a.item) ? b : a), null);

  function take(entry, poolId, auto) {
    const k = pool.findIndex((x) => x.id === poolId);
    if (k < 0) return false;
    const [x] = pool.splice(k, 1);
    const row = { id: entry.id, name: entry.name, pool: x.id, item: x.item, bot: entry.bot, auto };
    picks.push(row);
    stats.picks++;
    if (auto) stats.auto++;
    if (entry.bot) stats.botPicks++;
    match.broadcast({ t: 'draft', k: 'pick', id: entry.id, name: entry.name, pool: x.id, item: x.item, auto });
    return true;
  }

  function nextTurn() {
    turn++;
    turnClock = 0;
    if (turn >= order.length || !pool.length) return finish();
    match.broadcast({ t: 'draft', k: 'turn', turn: order[turn].id, left: DRAFT.pickSeconds });
  }

  function finish() {
    if (phase === 'done') return;
    phase = 'done';
    stats.seconds = Math.round(clock * 10) / 10;
    res = { ...base(), picks: picks.filter((x) => !x.bot).map(({ id, pool: pid, item }) => ({ pid: id, pool: pid, item })), abandoned: false };
    match.broadcast({ t: 'draft', k: 'done', picks: picks.map(({ id, name, pool: pid, item }) => ({ id, name, pool: pid, item })) });
  }

  let frozen = null; // what the end of the match looked like: { brought, banked, found }
  function base() {
    return { winner: over?.winner ?? null, time: over?.time ?? match.time, brought: frozen.brought, banked: frozen.banked, players: order.map((o) => ({ pid: o.id, bot: o.bot, score: o.score })), feats: match.feats?.result() ?? null };
  }

  function begin() {
    const winner = over.winner;
    frozen = resolve(winner);
    order = buildOrder(winner);
    pool = buildPool(frozen.found);
    stats.pool = pool.length;
    stats.drafters = order.length;
    stats.humans = order.filter((o) => !o.bot).length;
    stats.bots = order.length - stats.humans;
    phase = 'wait';
    clock = 0;
    match.broadcast(startMsg(DRAFT.startDelay));
    if (!order.length || !pool.length) finish();
  }

  /** Advance the draft by dt seconds (called every tick after the match is over). */
  function advance(dt) {
    if (phase === 'wait') {
      clock += dt;
      if (clock >= DRAFT.startDelay) { phase = 'draft'; turn = -1; nextTurn(); }
    } else if (phase === 'draft') {
      clock += dt; turnClock += dt;
      const who = order[turn];
      if (who.bot) { if (turnClock >= DRAFT.botPickSeconds) { take(who, best().id, true); nextTurn(); } }
      else if (gone.has(who.id) || turnClock >= DRAFT.pickSeconds) { take(who, best().id, true); nextTurn(); }
    }
  }

  /** Finish the draft at once with automatic picks (the match is being closed). */
  function finishNow() {
    if (phase === 'off' || phase === 'done') return;
    if (phase === 'play') return;
    if (phase === 'wait') { phase = 'draft'; turn = -1; nextTurn(); }
    while (phase === 'draft') { take(order[turn], best().id, true); nextTurn(); }
  }

  /** The result of a match that never finished (everybody left): nobody won, every unbanked brought item is lost, banked items are kept. */
  function abandon() {
    if (res) return res;
    over ??= { winner: null, time: match.time };
    frozen = resolve(null);
    order = []; pool = [];
    phase = 'done';
    res = { ...base(), picks: [], abandoned: true };
    return res;
  }

  match.draft = {
    on,
    get phase() { return phase; },
    get done() { return phase === 'done'; },
    result: () => res, abandon, finishNow, stats,
    state: () => ({ phase, pool: pool.map((x) => ({ ...x })), order: order.map((o) => ({ ...o })), turn: order[turn]?.id ?? null, picks: picks.length }),
    contribution, // Map player id -> score, as of now
    /** Player p's deeds that the score counts beyond damage, kills, assists and items banked (match.draft.on or not). */
    deeds: (pid) => ({ ...(deeds.get(pid) ?? NO_DEEDS) }),
    brought: (p) => [...brought.values()].filter((b) => b.pid === p.id).map((b) => ({ suid: b.suid, item: b.item })),
    markSpent: (uid) => spent.add(uid),
    /** p is being removed by a kick: what they brought was never at risk, so a vote cannot cost them their gear. */
    spare: (p) => { for (const [uid, b] of brought) if (b.pid === p.id) brought.delete(uid); },
  };

  return {
    id: 'draft',

    onJoin,

    onFieldFlip(field, from, to, capturers) {
      holders.set(field.n, new Set((capturers ?? []).map((p) => p.id)));
      for (const p of capturers ?? []) { deed(p, 'captures', 1); stats.contrib.captures++; }
    },

    onFieldHeld(field, team, defenders) {
      if (!holders.has(field.n)) holders.set(field.n, new Set());
      for (const p of defenders) holders.get(field.n).add(p.id);
      for (const p of defenders) { deed(p, 'defences', 1); stats.contrib.defences++; }
    },

    // Field dominance: everyone who captured or defended the field earns what it makes while their team holds it.
    onDominance(n, team, points) {
      for (const id of holders.get(n) ?? []) {
        const p = match.players.get(id);
        if (p?.team !== team || p.role !== 'soldier') continue;
        deed(p, 'dominance', points);
        stats.contrib.dominance += points;
      }
    },

    onPerkPick(p) {
      deed(p, 'perkPicks', 1, 'commander');
      stats.contrib.perkPicks++;
    },

    onAlienKilled(alien, killer) {
      const xp = ALIENS[alien.type]?.xp ?? 0;
      if (!killer || !xp) return;
      deed(killer, 'alienXp', xp);
      deed(killer, 'alienKills', 1);
      stats.contrib.aliens++;
    },

    // Healing team mates and repairing or building structures (the Nano Mender, programs and perk actions all report here).
    onAttack(p, targetId, result, info) {
      if (!info?.heal || !(result?.n > 0) || targetId === `p${p.id}`) return;
      const key = targetId[0] === 'p' ? 'healed' : targetId[0] === 's' ? 'repaired' : null;
      if (!key) return;
      deed(p, key, result.n);
      stats.contrib[key] += result.n;
    },

    onLeave(p) {
      if (!on || p.bot) return;
      if (phase === 'play') leavers.set(p.id, { pid: p.id, team: p.team, name: p.name });
      else if (phase === 'wait' || phase === 'draft') gone.add(p.id);
    },

    onFinish(o) {
      if (!on) return;
      over = o;
      begin();
    },

    // The match's own tick stops when it is over; the server keeps calling tick and this hook runs the draft clock.
    tickOver(dt) { if (on && (phase === 'wait' || phase === 'draft')) advance(dt); },

    messages: {
      draft(p, msg) {
        if (phase !== 'draft') return err(p, T.noDraft);
        const who = order[turn];
        if (!who || who.id !== p.id) return err(p, T.notYourTurn);
        if (!Number.isInteger(msg?.pick) || !take(who, msg.pick, false)) return err(p, T.noItem);
        nextTurn();
      },
    },

    welcome() {
      if (!on || phase === 'play') return undefined;
      const { t, ...rest } = startMsg(Math.max(0, DRAFT.startDelay - clock));
      return { ...rest, phase, picks: picks.map(({ id, name, pool: pid, item }) => ({ id, name, pool: pid, item })) };
    },
  };
}
