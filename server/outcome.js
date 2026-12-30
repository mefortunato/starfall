// Match outcomes (P5.3): brought gear in, kept / lost / banked / picked items out. The only place a match result reaches a
// database. Online lobby matches with a database only; solo and guests never persist. Everything is server-authoritative: the
// stash is read here, never trusted from a client, and the match system (shared/game/systems/draft.js) only ever sees items.
//
//  * checkBring(account, ids, { budget, matchId }): validates the stash item ids a join asked to bring (owned, no repeats,
//    not already committed to another running match, within the budget) and commits them. Returns the items for the join.
//  * settle({ matchId, result, seats }): writes a finished result. One transaction per account: lost brought items are removed
//    from the stash, banked finds and the drafted pick are added (as many as fit under the stash cap), and a match_results row
//    (primary key match + account) is inserted, so running it twice changes nothing. A failed transaction changes nothing and is
//    retried; the commitment of the match's items is released at the end either way.
//  * P6.1: the same transaction adds the account's catalysts (match.feats, shared/game/systems/feats.js; only when the match marked its
//    feats `persist`, i.e. an online match with a database; guests and bots never get any), clamped at CATALYST_CAP per family, and
//    each player is told with `feats { saved, awards, done, stored }` after the draft `result`.
//  * Brought items are never removed from the stash when a match starts: a crash or a restart mid-match loses nothing. They are
//    only locked in memory, so one item cannot be in two running matches.

import { savePreset } from './presets.js';
import { addFeatsIn, equippedCosmetics } from './cosmetics.js';
import { listItems, addItemsIn, removeItemsIn, StashError } from './stash.js';
import { bringError } from '../shared/game/systems/draft.js';
import { DRAFT, DRAFT_TEXT as T } from '../shared/game/draft-data.js';
import { CATALYST_CAP, CATALYST_FAMILIES } from './account-data.js';

export const OUTCOME = {
  retries: 3,          // attempts per account before giving up (the result stays in the log)
  retryMs: 250,        // wait before a retry, doubled each time
};

const LOST = new Set(['lost', 'forfeit', 'spent']);
const KEPT = new Set(['kept', 'banked']);

/** What one player's result looks like: the plan the writer applies and the summary the client shows. Pure. */
export function summarize(result, pids) {
  const mine = new Set(pids);
  const brought = result.brought.filter((b) => mine.has(b.pid));
  return {
    kept: brought.filter((b) => KEPT.has(b.fate)).map((b) => ({ suid: b.suid, fate: b.fate, item: b.item })),
    lost: brought.filter((b) => LOST.has(b.fate)).map((b) => ({ suid: b.suid, fate: b.fate, item: b.item })),
    banked: result.banked.filter((b) => mine.has(b.pid)).map((b) => b.item),
    picked: result.picks.filter((x) => mine.has(x.pid)).map((x) => x.item),
    won: result.winner !== null && result.players.some((p) => mine.has(p.pid)),
    abandoned: !!result.abandoned,
  };
}

/**
 * The catalysts these players earned (P6.1, systems/feats.js): { awards: [{ family, feat, win }], done: [feat id] }. People only (a
 * bot's feats are never stored), and only from a match that marked its feats `persist` (an online match with a database).
 */
export function featsOf(result, pids) {
  const none = { awards: [], done: [] };
  const f = result?.feats;
  if (!f?.persist) return none;
  const mine = new Set(pids);
  const rows = f.players.filter((p) => mine.has(p.pid) && !p.bot);
  return {
    awards: rows.flatMap((p) => p.awards).filter((a) => CATALYST_FAMILIES.includes(a.family)),
    done: rows.flatMap((p) => p.done),
  };
}

export function createOutcomes({ db, log = {}, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const locks = new Map(); // stash uid -> match id
  const flights = new Set();
  const stats = { settled: 0, accounts: 0, duplicates: 0, failed: 0, lostItems: 0, addedItems: 0, droppedItems: 0 };

  /** Validate and commit brought stash items. Returns { ok: true, items: [{ suid, base, tier, traits }] } or { ok: false, m }. */
  async function checkBring(account, ids, { budget, matchId }) {
    if (ids === undefined || ids === null) return { ok: true, items: [] };
    if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string') || ids.length > DRAFT.bring.maxItems) return { ok: false, m: T.bringInvalid };
    if (!ids.length) return { ok: true, items: [] };
    if (!account) return { ok: false, m: T.bringGuest };
    if (new Set(ids).size !== ids.length) return { ok: false, m: T.bringRepeat };
    if (!(budget > 0)) return { ok: false, m: T.bringFresh };
    // Lock first, in this same synchronous run as the "already committed" check, then read the stash: a workshop action either
    // saw the lock (409 locked) or ran in a transaction that is committed before this read (the item is then gone and the
    // bring fails). Nothing can consume an item between the check and the lock.
    if (ids.some((id) => locks.has(id))) return { ok: false, m: T.bringUsed };
    for (const id of ids) locks.set(id, matchId);
    const fail = (m) => { release(ids, matchId); return { ok: false, m }; };
    try {
      const have = new Map((await listItems(db, account)).map((it) => [it.uid, it]));
      const items = [];
      for (const id of ids) {
        const it = have.get(id);
        if (!it) return fail(T.bringBad);
        items.push({ suid: id, base: it.base, tier: it.tier, traits: it.traits });
      }
      const bad = bringError(items, budget);
      if (bad) return fail(bad);
      return { ok: true, items };
    } catch (e) { release(ids, matchId); throw e; }
  }

  /** Give back the commitment on these items (a join that did not happen). */
  function release(ids, matchId) { for (const id of ids ?? []) if (locks.get(id) === matchId) locks.delete(id); }
  const releaseMatch = (matchId) => { for (const [id, m] of locks) if (m === matchId) locks.delete(id); };

  /** Adds catalysts inside a transaction, clamped at CATALYST_CAP per family. Returns { family: how many were really added }. */
  async function addCatalystsIn(tx, account, awards) {
    const want = {};
    for (const a of awards) want[a.family] = (want[a.family] || 0) + 1;
    const stored = {};
    for (const [family, n] of Object.entries(want)) {
      const row = await tx.get('SELECT count FROM catalysts WHERE owner = ? AND family = ?', [account, family]);
      const have = row?.count ?? 0;
      const next = Math.min(CATALYST_CAP, have + n);
      if (row) await tx.run('UPDATE catalysts SET count = ? WHERE owner = ? AND family = ?', [next, account, family]);
      else await tx.run('INSERT INTO catalysts (owner, family, count) VALUES (?, ?, ?)', [account, family, next]);
      stored[family] = next - have;
    }
    return stored;
  }

  async function writeAccount(matchId, account, sum, awards = [], done = []) {
    return db.transaction(async (tx) => {
      if (await tx.get('SELECT 1 AS x FROM match_results WHERE match_id = ? AND account = ?', [matchId, account])) return { duplicate: true };
      const removed = await removeItemsIn(tx, account, sum.lost.map((x) => x.suid));
      const add = [...sum.banked, ...sum.picked];
      const { stored, dropped } = await addItemsIn(tx, account, add, { now, partial: true });
      const catalysts = await addCatalystsIn(tx, account, awards);
      const unlocked = await addFeatsIn(tx, account, done); // cosmetics (DESIGN §11.4)
      const row = { won: sum.won, unlocked, catalysts, abandoned: sum.abandoned, kept: sum.kept.length, lost: sum.lost.length, removed, banked: sum.banked.length, picked: sum.picked.length, stored: stored.length, dropped };
      await tx.run('INSERT INTO match_results (match_id, account, result, created_at) VALUES (?, ?, ?, ?)', [matchId, account, JSON.stringify(row), now()]);
      return { duplicate: false, removed, stored: stored.length, dropped, catalysts, unlocked };
    });
  }

  /**
   * Persist a finished result.
   *   seats: Map(player id -> { account | null }). result: match.draft.result().
   *   notify(pids, message): called once per account (and once per guest seat) with the summary to show that player.
   * Resolves with { accounts: [{ account, ok, duplicate?, dropped? }] }. Never throws.
   */
  async function settle({ matchId, result, seats, notify = () => {} }) {
    const done = (async () => {
      const byAccount = new Map(); // account -> [pid]
      for (const [pid, seat] of seats) {
        if (!seat.account) {
          notify([pid], { t: 'draft', k: 'result', saved: false, why: T.guest, ...summarize(result, [pid]) });
          continue;
        }
        if (!byAccount.has(seat.account)) byAccount.set(seat.account, []);
        byAccount.get(seat.account).push(pid);
      }
      const out = [];
      for (const [account, pids] of byAccount) {
        const sum = summarize(result, pids);
        const fe = featsOf(result, pids);
        let r = null, error = null;
        for (let attempt = 0; attempt < OUTCOME.retries && !r; attempt++) {
          try { r = await writeAccount(matchId, account, sum, fe.awards, fe.done); } catch (e) {
            error = e;
            if (e instanceof StashError && e.code === 'bad_item') break; // retrying cannot fix a bad item
            if (attempt + 1 < OUTCOME.retries) await sleep(OUTCOME.retryMs * 2 ** attempt);
          }
        }
        if (r) {
          stats.accounts++;
          if (r.duplicate) stats.duplicates++; else { stats.lostItems += r.removed; stats.addedItems += r.stored; stats.droppedItems += r.dropped; }
          out.push({ account, ok: true, duplicate: r.duplicate, dropped: r.dropped ?? 0 });
          notify(pids, { t: 'draft', k: 'result', saved: !r.duplicate, why: r.duplicate ? undefined : T.saved, dropped: r.dropped ?? 0, ...sum });
          notify(pids, { t: 'feats', saved: !r.duplicate, ...fe, stored: r.catalysts ?? {}, unlocked: r.unlocked ?? [] });
        } else {
          stats.failed++;
          log.error?.('outcome', error); // message only; no account data
          out.push({ account, ok: false });
          notify(pids, { t: 'draft', k: 'result', saved: false, why: T.failed, ...sum });
          notify(pids, { t: 'feats', saved: false, ...fe, stored: {} });
        }
      }
      stats.settled++;
      return { accounts: out };
    })();
    flights.add(done);
    try { return await done; } finally { flights.delete(done); releaseMatch(matchId); }
  }

  /** Remember a join's brought gear as the account's newest loadout preset (P5.5). Never throws; idle() waits for it. */
  function remember(account, ids) {
    if (!account || !ids?.length) return null;
    const p = savePreset(db, account, ids, { now }).catch((e) => { log.error?.('preset', e); });
    flights.add(p);
    p.finally(() => flights.delete(p));
    return p;
  }

  /** What an account wears into a match, or null. Never throws. */
  const cosmetics = async (account) => { try { return account ? await equippedCosmetics(db, account) : null; } catch (e) { log.error?.('cosmetics', e); return null; } };

  return { cosmetics, checkBring, remember, release, releaseMatch, settle, stats, locked: (id) => locks.has(id), idle: () => Promise.allSettled([...flights]) };
}
