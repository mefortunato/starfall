// The workshop as server transactions (DESIGN §11.2, P6.2). Each action loads the owner's items by uid, refuses items locked
// in a running match, spends catalysts and writes the result in ONE storage transaction: a short stock, a missing or locked
// item, or any rule error changes nothing. The rules are shared/game/workshop.js (pure); this file adds ownership, locks,
// catalyst accounting, seeds and the stash writes. Bots do not use the workshop (it is between matches, accounts only).
//
// Randomness: each action draws a seed from SHA-256(process secret, counter, account) and runs the shared rules with
// mulberry32 on it, so a result cannot be predicted or replayed by a client. Tests inject `seed`.

import crypto from 'node:crypto';
import { mulberry32 } from '../shared/terrain.js';
import { getTrait, getBase } from '../shared/game/items.js';
import * as rules from '../shared/game/workshop.js';
import { CATALYST_CAP } from './account-data.js';
import {
  StashError, readStash, getItemIn, replaceItemIn, addItemsIn, removeItemsIn, listCatalystsIn, spendCatalystsIn, addCatalystsIn,
} from './stash.js';

export class WorkshopError extends Error {
  constructor(code, message, status = 400) { super(message); Object.assign(this, { code, status }); }
}

const STATUS = { not_found: 404, locked: 409, short: 409, bad_request: 400 }; // every other rule error is 422
const UID = /^itm_[0-9a-f]{24}$/;
const ACTIONS = ['merge', 'fuse', 'reroll', 'salvage'];
const bad = (m) => new WorkshopError('bad_request', m, 400);

const uid = (body, k) => { if (typeof body[k] !== 'string' || !UID.test(body[k])) throw bad(`${k} must be an item id`); return body[k]; };
const traitId = (body, k) => { if (typeof body[k] !== 'string' || !getTrait(body[k])) throw bad(`${k} must be a trait id`); return body[k]; };

/** Validate a request body for an action into plain arguments. Throws WorkshopError('bad_request'). */
export function parseRequest(action, body) {
  if (!ACTIONS.includes(action)) throw bad('Unknown workshop action');
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Expected a JSON object');
  if (action === 'merge') {
    const a = uid(body, 'a'), b = uid(body, 'b');
    if (a === b) throw new WorkshopError('same_item', rules.WORKSHOP_TEXT.same_item, 422);
    let keep, family;
    if (body.keep !== undefined && body.keep !== null) {
      if (!Array.isArray(body.keep) || body.keep.length > 3 || body.keep.some((k) => typeof k !== 'string' || !getTrait(k))) throw bad('keep must be a list of trait ids');
      keep = body.keep;
    }
    if (body.family !== undefined && body.family !== null) {
      if (typeof body.family !== 'string' || body.family.length > 20) throw bad('family must be a family id');
      family = body.family;
    }
    return { uids: [a, b], keep, family };
  }
  if (action === 'fuse') {
    const target = uid(body, 'target'), donor = uid(body, 'donor');
    if (target === donor) throw new WorkshopError('same_item', rules.WORKSHOP_TEXT.same_item, 422);
    return { uids: [target, donor], trait: traitId(body, 'trait') };
  }
  if (action === 'reroll') return { uids: [uid(body, 'item')], trait: traitId(body, 'trait') };
  return { uids: [uid(body, 'item')] };
}

export function createWorkshop({ db, locked = () => false, secret = process.env.STARFALL_WORKSHOP_SECRET || crypto.randomBytes(32).toString('hex'), seed = null } = {}) {
  let counter = 0;
  const makeRng = (owner) => {
    if (seed) return mulberry32(seed(owner, counter++));
    const h = crypto.createHash('sha256').update(`${secret}:${counter++}:${owner}`).digest();
    return mulberry32(h.readUInt32BE(0));
  };

  const refuse = (r) => { throw new WorkshopError(r.error, r.message, STATUS[r.error] ?? 422); };

  /** Run an action (or its preview when `dry`) for `owner`. Returns the response body without the stash. */
  async function run(owner, action, body, dry) {
    const args = parseRequest(action, body);
    return db.transaction(async (tx) => {
      const items = [];
      for (const id of args.uids) {
        const it = await getItemIn(tx, owner, id);
        if (!it) throw new WorkshopError('not_found', rules.WORKSHOP_TEXT.not_found, 404);
        if (locked(id)) throw new WorkshopError('locked', rules.WORKSHOP_TEXT.locked, 409);
        items.push(it);
      }
      const have = await listCatalystsIn(tx, owner);
      const wildcard = getBase(items[0].base)?.kind === 'module';
      const rng = makeRng(owner);
      let r, consume = [], write;
      if (action === 'merge') {
        r = dry ? rules.previewMerge(items[0], items[1], args.keep, args.family) : rules.merge(items[0], items[1], rng, args.keep, args.family);
        consume = args.uids;
        write = async () => ({ stored: (await addItemsIn(tx, owner, [r.result])).stored[0] });
      } else if (action === 'fuse') {
        r = dry ? rules.previewFuse(items[0], items[1], args.trait) : rules.fuse(items[0], items[1], args.trait);
        consume = [args.uids[1]];
        write = async () => { await replaceItemIn(tx, owner, args.uids[0], r.result); return { stored: { uid: args.uids[0], ...r.result } }; };
      } else if (action === 'reroll') {
        r = dry ? rules.previewReroll(items[0], args.trait) : rules.reroll(items[0], args.trait, rng);
        write = async () => { await replaceItemIn(tx, owner, args.uids[0], r.result); return { stored: { uid: args.uids[0], ...r.result } }; };
      } else {
        const opts = { have, cap: CATALYST_CAP };
        r = dry ? rules.previewSalvage(items[0], opts) : rules.salvage(items[0], rng, opts);
        consume = args.uids;
      }
      if (!r.ok) refuse(r);
      const pay = rules.payment(r.cost, have, wildcard);
      if (dry) {
        // `consumes`: the items the action would use up; `spend`: what it would take from the stock (Command shows where it stands in).
        return { ...r, consumes: consume, spend: pay.ok ? pay.spend : null, missing: pay.ok ? null : pay.missing, affordable: pay.ok };
      }
      if (!pay.ok) throw new WorkshopError('short', rules.WORKSHOP_TEXT.short, 409);
      for (const [family, n] of Object.entries(pay.spend)) await spendCatalystsIn(tx, owner, family, n);
      // Delete before inserting: a merge frees two stash places and takes one, and the stash cap trigger counts rows.
      await removeItemsIn(tx, owner, consume);
      const out = { ok: true, action, cost: r.cost, spent: pay.spend, consumed: consume };
      if (action === 'merge') { out.result = (await write()).stored; out.family = r.family; out.added = r.added; }
      else if (action === 'fuse') { out.result = (await write()).stored; }
      else if (action === 'reroll') { out.result = (await write()).stored; out.before = r.before; out.after = r.after; }
      else out.gain = { family: r.gain.family, n: await addCatalystsIn(tx, owner, r.gain.family, r.gain.n) };
      return out;
    });
  }

  /** Perform an action: the result plus the new stash view. */
  async function act(owner, action, body) {
    const out = await run(owner, action, body, false);
    return { ...out, stash: await readStash(db, owner, { locked }) };
  }
  /** What an action would do right now (random parts as ranges), without changing anything. Body as for the action. */
  async function preview(owner, action, body) {
    return run(owner, action, body, true);
  }
  return { act, preview, parseRequest, ACTIONS };
}

export { StashError };
