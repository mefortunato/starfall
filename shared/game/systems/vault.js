// The Vault (DESIGN section 6, work package P4.1): a team-shared stash a soldier banks items into mid-match so they are safe whatever the
// result. The commander builds one structure per team (STRUCTURES.vault, Vault Uplink / Stash Drop); numbers are in vault-data.js.
//
//  * Capacity: ceil(match.soldiers x VAULT.slotsPerSoldier) + the team's Secure Freight module (match.teamModules(t).vaultSlots) + the Deep
//    Pockets perk (match.perks.value(t, 'vaultSlots')), shared by the whole team. The module's uplinkCost is added to the build cost.
//  * Bank: a living soldier within VAULT.range m of the finished Vault names one of their items (pack or equipped, brought or found) and
//    stands still for VAULT.channel s; the item then leaves their inventory for a slot, tagged with who banked it. Withdraw: the same
//    channel, only your own items, into a free pack slot (the item keeps its found flag). Damage, a stun, another cast, moving off or
//    away, or death breaks the channel and nothing changes.
//  * Destroyed (or demolished, or collapsed with its field pad): every item lies around it as a loot crate (spill) and the slots empty;
//    a new Vault starts empty. The team gets an alert when the Vault takes damage (at most every VAULT.alertEvery s) and a note when
//    someone banks or withdraws.
//  * Fog: every vault message goes to the owning team only and filterMessage drops any that would reach the other one.
//
// Messages: bank { uid }, withdraw { id }, vcancel {} (client -> match, soldiers; refusals are `err` with id 'vault'); vault { team, k: 'state',
// up, cap, slots, items: [{ id, item, by, name }] } (own team, on change and in welcome.sys.vault with the constants), cast { id: 'vault', until }
// / { id, until: null, why } (own cast bar), note and alert (team). The final contents of a finished match: match.vault.list(team).
// API (match.vault): { on, structure(team), usable(team), cap(team), slots(team) -> { base, module, perk, total }, free(team), list(team) ->
// [{ id, item, by, name, at }], near(p), canUse(p) -> reason | null, bank(p, uid) -> null | reason, withdraw(p, id) -> null | reason,
// cancel(p, why), channeling(p) -> { op, until } | null, stats }.

import { VAULT as V, VAULT_TEXT as T } from '../vault-data.js';
import { STRUCTURES, structureName } from '../data.js';
import { getBase, TIERS } from '../items.js';
import { mulberry32 } from '../../terrain.js';
import { SEA_LEVEL } from '../../constants.js';

const clone = (v) => JSON.parse(JSON.stringify(v));
const r2 = (v) => Math.round(v * 100) / 100;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isId = (v) => Number.isInteger(v) && v > 0;

export default function vault(match) {
  const boxes = [0, 1].map(() => []);   // team -> [{ id, item, by, name, at }]
  const channels = new Map();           // soldier -> { op: 'bank' | 'withdraw', uid?, id?, until, x, z, dur }
  const lastMsg = new WeakMap();        // soldier -> match time of their last vault message
  const sentKey = ['', ''];             // team -> last state message sent (as text)
  const alertAt = [-1e9, -1e9];
  const sentUp = [0, 0];
  let nextId = 1, spills = 0;
  const stats = {
    banked: 0, withdrawn: 0, refused: 0, cancelled: 0, spilledItems: 0, spills: 0, alerts: 0, destroyed: 0,
    why: {}, byTeam: [0, 1].map(() => ({ banked: 0, withdrawn: 0, spilledItems: 0 })),
  };

  const isSoldier = (p) => !!p && p.role === 'soldier' && !!p.alive && !!p.pos;
  const err = (p, m) => { if (m) p.client?.send({ t: 'err', id: 'vault', m }); };
  const itemName = (it) => `${TIERS[it.tier - 1]?.name ?? ''} ${getBase(it.base)?.name ?? it.base}`.trim();

  // ---------------------------------------------------------------- structure and capacity

  /** The team's finished, living Vault (or null). */
  function structure(team) {
    for (const s of match.structures.values()) {
      if (s.team === team && s.type === 'vault' && s.progress >= 1 && s.hp > 0) return s; // a finished construction site keeps `site` set (N.6c)
    }
    return null;
  }

  function slots(team) {
    const base = Math.ceil((match.soldiers ?? 0) * V.slotsPerSoldier);
    const module = Math.round(match.teamModules?.(team)?.vaultSlots ?? 0);
    const perk = Math.round(match.perks?.value?.(team, 'vaultSlots') ?? 0);
    return { base, module, perk, total: Math.max(V.minSlots, Math.min(V.maxSlots, base + module + perk)) };
  }
  const cap = (team) => slots(team).total;
  const list = (team) => (boxes[team] ?? []).map((e) => ({ ...e, item: clone(e.item) }));
  const free = (team) => Math.max(0, cap(team) - (boxes[team]?.length ?? 0));

  // ---------------------------------------------------------------- wire

  const rows = (team) => boxes[team].map((e) => ({ id: e.id, item: clone(e.item), by: e.by, name: e.name }));
  const stateMsg = (team) => ({ t: 'vault', team, k: 'state', up: structure(team)?.id ?? 0, cap: cap(team), slots: slots(team), items: rows(team) });
  /** Sends the team's state when it changed (the structure appeared or died, the capacity moved, a slot filled or emptied). */
  function sync(team, force = false) {
    const msg = stateMsg(team), key = JSON.stringify(msg);
    if (!force && key === sentKey[team]) return;
    sentKey[team] = key;
    match.toTeam(team, msg);
  }
  const note = (team, m) => match.toTeam(team, { t: 'note', m });

  // ---------------------------------------------------------------- use

  /** The Vault p can reach (own team, finished), or null. */
  function near(p) {
    if (!p?.pos || (p.team !== 0 && p.team !== 1)) return null;
    const s = structure(p.team);
    return s && flat(s, p.pos) - STRUCTURES.vault.radius <= V.range ? s : null;
  }

  /** Why p may not use the Vault now, or null. */
  function canUse(p) {
    if (match.over) return T.over;
    if (!isSoldier(p)) return T.dead;
    if (!structure(p.team)) return T.noVault;
    if (!near(p)) return T.far;
    if (match.combat?.stunned?.(p)) return T.stunned;
    if (match.actions?.casting?.(p)) return T.casting;
    if (channels.has(p)) return T.busy;
    return null;
  }

  /** Where p carries the item with this uid: { where: 'pack', i } | { where: 'eq', slot, i } (modules are the commander's), or null. */
  function locate(bag, uid) {
    if (typeof uid !== 'string') return null;
    const i = bag.pack.findIndex((it) => it?.uid === uid);
    if (i >= 0) return { where: 'pack', i };
    for (const [slot, arr] of Object.entries(bag.eq)) {
      const k = arr.findIndex((it) => it?.uid === uid);
      if (k >= 0) return { where: 'eq', slot, i: k };
    }
    return null;
  }
  const itemAt = (bag, l) => (l.where === 'pack' ? bag.pack[l.i] : bag.eq[l.slot][l.i]);

  function start(p, op, ref) {
    const bad = canUse(p);
    if (bad) { stats.refused++; return bad; }
    if (op === 'bank') {
      if (!match.inventory || !locate(match.inventory.invOf(p), ref)) { stats.refused++; return T.noItem; }
      if (free(p.team) < 1) { stats.refused++; return T.full; }
    } else {
      const e = isId(ref) ? boxes[p.team].find((x) => x.id === ref) : null;
      if (!e) { stats.refused++; return T.noItem; }
      if (e.by !== p.id) { stats.refused++; return T.notYours; }
      if (!match.inventory?.invOf(p).pack.includes(null)) { stats.refused++; return T.packFull; }
    }
    const until = match.time + V.channel;
    channels.set(p, { op, uid: op === 'bank' ? ref : undefined, id: op === 'withdraw' ? ref : undefined, until, x: p.pos.x, z: p.pos.z, dur: V.channel });
    p.client?.send({ t: 'cast', id: V.castId, until: r2(until) });
    return null;
  }

  function cancel(p, why = 'cancel') {
    const ch = channels.get(p);
    if (!ch) return false;
    channels.delete(p);
    stats.cancelled++;
    stats.why[why] = (stats.why[why] ?? 0) + 1;
    p.client?.send({ t: 'cast', id: V.castId, until: null, why });
    if (T.cancelled[why] && p.client) p.client.send({ t: 'note', m: T.cancelled[why] });
    return true;
  }

  function finish(p) {
    const ch = channels.get(p);
    channels.delete(p);
    const team = p.team;
    const done = () => p.client?.send({ t: 'cast', id: V.castId, until: null, why: 'done' });
    const abort = (why) => { channels.set(p, ch); cancel(p, why); };
    if (!structure(team)) return abort('gone');
    const inv = match.inventory;
    if (ch.op === 'bank') {
      const bag = inv.invOf(p), l = locate(bag, ch.uid);
      if (!l) return abort('item');
      if (free(team) < 1) return abort('full');
      const item = itemAt(bag, l);
      if (l.where === 'pack') bag.pack[l.i] = null; else bag.eq[l.slot][l.i] = null;
      boxes[team].push({ id: nextId++, item, by: p.id, name: String(p.name ?? '').slice(0, V.nameLength), at: match.time });
      inv.changed(p);
      stats.banked++; stats.byTeam[team].banked++;
      sync(team);
      note(team, T.banked(p.name, itemName(item)));
    } else {
      const k = boxes[team].findIndex((e) => e.id === ch.id);
      if (k < 0 || boxes[team][k].by !== p.id) return abort('item');
      const e = boxes[team][k];
      if (!inv.give(p, e.item)) return abort('packFull');
      boxes[team].splice(k, 1);
      stats.withdrawn++; stats.byTeam[team].withdrawn++;
      sync(team);
      note(team, T.withdrew(p.name, itemName(e.item)));
    }
    done();
  }

  // ---------------------------------------------------------------- spill

  function spill(s) {
    const team = s.team, items = boxes[team];
    if (!items.length) return;
    const rnd = mulberry32(((match.seed ^ V.seed) + spills * 7919) >>> 0);
    spills++;
    const n = items.length, ring = STRUCTURES.vault.radius + V.spill.offset;
    const a0 = rnd() * Math.PI * 2;
    items.forEach((e, k) => {
      let at = null;
      for (let t = 0; t < V.spill.tries && !at; t++) {
        const a = a0 + (k / n) * Math.PI * 2 + (t ? (rnd() - 0.5) * 1.6 : 0), d = ring + (t ? rnd() * V.spill.spread : 0);
        const x = s.x + Math.sin(a) * d, z = s.z + Math.cos(a) * d, y = match.terrain.heightAt(x, z);
        if (y >= SEA_LEVEL + V.spill.minAboveSea && !match.colliders?.pointBlocked(x, y + 0.3, z) && !match.colliders?.pointBlocked(x, y + 1.2, z)) at = { x, z };
      }
      at ??= { x: s.x + Math.sin(a0 + (k / n) * Math.PI * 2) * ring, z: s.z + Math.cos(a0 + (k / n) * Math.PI * 2) * ring };
      match.inventory?.spawnCrate({ x: at.x, z: at.z, items: [e.item], kind: 'crate', ttl: V.spill.ttl });
    });
    stats.spills++; stats.spilledItems += n; stats.byTeam[team].spilledItems += n;
    boxes[team] = [];
  }

  match.vault = {
    on: true, structure, usable: (team) => !!structure(team), cap, slots, free, list, near, canUse,
    bank: (p, uid) => start(p, 'bank', uid), withdraw: (p, id) => start(p, 'withdraw', id), cancel,
    channeling: (p) => { const c = channels.get(p); return c ? { op: c.op, until: c.until } : null; },
    stats,
  };

  /** Rate limit and role check of the message handlers; true = go on. */
  function gate(p) {
    if (!isSoldier(p)) { err(p, T.dead); return false; }
    if (match.time - (lastMsg.get(p) ?? -99) < V.rateLimit) { err(p, T.slow); return false; }
    lastMsg.set(p, match.time);
    return true;
  }

  return {
    id: 'vault',

    tick() {
      for (const [p, ch] of [...channels]) {
        if (!channels.has(p)) continue;
        if (!isSoldier(p)) { cancel(p, 'dead'); continue; }
        if (match.over) { cancel(p, 'gone'); continue; }
        if (match.combat?.stunned?.(p)) { cancel(p, 'stun'); continue; }
        if (match.actions?.casting?.(p)) { cancel(p, 'cast'); continue; }
        if (!structure(p.team)) { cancel(p, 'gone'); continue; }
        if (!near(p)) { cancel(p, 'far'); continue; }
        if (Math.hypot(p.pos.x - ch.x, p.pos.z - ch.z) > V.moveTolerance) { cancel(p, 'move'); continue; }
        if (match.time >= ch.until) finish(p);
      }
      for (const t of [0, 1]) {
        const up = structure(t)?.id ?? 0;
        if (up !== sentUp[t]) {
          if (up && !sentUp[t]) note(t, T.ready(structureName('vault', t)));
          sentUp[t] = up;
        }
        sync(t);
      }
    },

    onSpawn(p) { cancel(p, 'dead'); },
    onKill(victim) { cancel(victim, 'dead'); },
    onLeave(p) { channels.delete(p); lastMsg.delete(p); },
    onFinish() { for (const p of [...channels.keys()]) cancel(p, 'gone'); },

    // A Vault that is destroyed (shot, demolished or collapsed with its pad) spills its contents.
    onStructureDestroyed(s) {
      if (s.type !== 'vault') return;
      stats.destroyed++;
      spill(s);
      for (const p of [...channels.keys()]) if (p.team === s.team) cancel(p, 'gone');
      if (s.progress >= 1) match.toTeam(s.team, { t: 'alert', m: T.destroyed(structureName('vault', s.team)), x: s.x, z: s.z });
      sync(s.team);
    },

    // What actually landed breaks a channel; damage to the Vault alerts the team.
    modifyPlayerDamage(dmg, victim) {
      if (dmg > 0 && channels.has(victim)) cancel(victim, 'damage');
      return dmg;
    },
    modifyStructureDamage(dmg, s) {
      if (dmg > 0 && s.type === 'vault' && s.progress >= 1 && match.time - alertAt[s.team] >= V.alertEvery) {
        alertAt[s.team] = match.time;
        stats.alerts++;
        match.toTeam(s.team, { t: 'alert', m: T.attacked(structureName('vault', s.team)), x: s.x, z: s.z });
      }
      return dmg;
    },

    // Building a Vault costs the Secure Freight module's drawback on top.
    structureCost(cost, team, type) {
      return type === 'vault' ? Math.max(0, cost + Math.round(match.teamModules?.(team)?.uplinkCost ?? 0)) : cost;
    },

    messages: {
      bank(p, msg) { if (gate(p)) err(p, start(p, 'bank', msg?.uid)); },
      withdraw(p, msg) { if (gate(p)) err(p, start(p, 'withdraw', msg?.id)); },
      vcancel(p) { cancel(p, 'cancel'); },
    },

    // Never let the other team see this team's stash.
    filterMessage(msg, p) {
      return msg.t === 'vault' && msg.team !== undefined && p?.team !== msg.team ? null : msg;
    },

    welcome(p) {
      if (p.team !== 0 && p.team !== 1) return undefined;
      const { t, team, ...rest } = stateMsg(p.team);
      return { ...rest, channel: V.channel, range: V.range, cost: match.structureCost(p.team, 'vault') };
    },
  };
}
