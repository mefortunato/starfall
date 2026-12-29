// Inventory: the authoritative state of every soldier's gear (DESIGN §3–4). Equipment slots,
// commander module slots and a 6-slot pack per player; loot crates in the world; pickup, drop
// and equip; a backpack crate with one mid-rated, unattuned found item on death (D.1, death-drop.js); equipped items feed the
// soldier's stats through playerStats. Also the conditional item effects that fit the match
// hooks (see itemEffects in ../items.js): structDmgEnemyTerritory, killHeal, lastStand,
// pylonGuard, pickupRadius, extraCharges, and a flat regeneration for races without their own.
//
// Other systems and the AI use the API set as match.inventory (see the bottom of the factory).
// Messages: pickup / drop / equip (client → match); inv / loot / lootdel (match → client);
// welcome.sys.inventory = { inv, loot }. Nothing per tick in snapshots. inv carries `att`: uids of attuned found items and
// `carry`: { uid: whole seconds carried } of the others (re-sent when one becomes attuned); invdrop { item } tells the victim what its death dropped.

import {
  SLOTS, PACK_SIZE, MODULE_SLOTS, EFFECTS, getBase, validateItem, statsFor, itemEffects, abilityParams, loadoutRating, gearRating,
} from '../items.js';
import { ARMOR_PIECES } from '../items-data.js';
import { combineStats } from '../stats.js';
import { STRUCTURES } from '../data.js';
import { inTerritory } from '../rules.js';
import { getRace } from '../../races.js';
import { INVENTORY } from '../inventory-data.js';
import { DEATH_DROP } from '../death-drop-data.js';
import { pickDeathDrop, isAttuned, attuneTime } from './death-drop.js';
import { mulberry32 } from '../../terrain.js';

const isSoldierSlot = (slot) => typeof slot === 'string' && Object.hasOwn(SLOTS, slot);
const isModuleSlot = (slot) => typeof slot === 'string' && MODULE_SLOTS.includes(slot);
const r2 = (v) => Math.round(v * 100) / 100;
const clone = (v) => JSON.parse(JSON.stringify(v));

/** A fresh, empty inventory. */
export function emptyInventory() {
  return {
    eq: Object.fromEntries(Object.entries(SLOTS).map(([slot, n]) => [slot, Array(n).fill(null)])),
    mods: Object.fromEntries(MODULE_SLOTS.map((slot) => [slot, null])),
    pack: Array(PACK_SIZE).fill(null),
    charges: {},
  };
}

/** Does `item` fit `slot` (a soldier slot or a module slot)? */
export function fits(item, slot) {
  const base = getBase(item?.base);
  if (!base) return false;
  if (isSoldierSlot(slot)) return base.kind !== 'module' && base.slot === slot;
  if (isModuleSlot(slot)) return base.kind === 'module' && base.slot === slot;
  return false;
}

export default function inventory(match) {
  const states = new WeakMap(); // player → { inv, fx, weapon, canEquip, healRate, healUntil, lsUntil, lsReady }
  const crates = new Map();     // id → { id, kind, x, y, z, items, until }
  const used = new Map();       // utility uid → charges spent
  const dropRng = mulberry32((match.seed ^ DEATH_DROP.seedSalt) >>> 0);
  const dropped = new Map();    // uid of an item a death dropped → the victim, until it is picked up or expires
  const stats = { deaths: 0, drops: 0, ratingSum: 0, byOthers: 0, byVictim: 0 };
  let nextUid = 1, nextCrate = 1;

  const settings = () => match.settings ?? {};
  const peek = (p) => states.get(p) || null;
  const state = (p) => {
    let s = states.get(p);
    if (!s) {
      s = { inv: emptyInventory(), carry: new Map(), fx: {}, weapon: undefined, canEquip: null, healRate: 0, healUntil: 0, lsUntil: -1, lsReady: 0, wornKey: '{}' };
      states.set(p, s);
    }
    return s;
  };
  const err = (p, m) => { if (m) p.client?.send({ t: 'err', m }); };

  // ---- locations: { where: 'pack', i } | { where: 'eq', slot, i } | { where: 'mods', slot }

  function locate(inv, uid) {
    if (typeof uid !== 'string') return null;
    for (let i = 0; i < inv.pack.length; i++) if (inv.pack[i]?.uid === uid) return { where: 'pack', i };
    for (const slot of Object.keys(inv.eq)) {
      const arr = inv.eq[slot];
      for (let i = 0; i < arr.length; i++) if (arr[i]?.uid === uid) return { where: 'eq', slot, i };
    }
    for (const slot of MODULE_SLOTS) if (inv.mods[slot]?.uid === uid) return { where: 'mods', slot };
    return null;
  }
  const getAt = (inv, l) => (l.where === 'pack' ? inv.pack[l.i] : l.where === 'eq' ? inv.eq[l.slot][l.i] : inv.mods[l.slot]);
  function putAt(inv, l, item) {
    if (l.where === 'pack') inv.pack[l.i] = item;
    else if (l.where === 'eq') inv.eq[l.slot][l.i] = item;
    else inv.mods[l.slot] = item;
  }
  const sameLoc = (a, b) => a.where === b.where && a.slot === b.slot && a.i === b.i;

  // ---- queries

  function equipped(p) {
    const s = peek(p);
    if (!s) return [];
    const out = [];
    for (const arr of Object.values(s.inv.eq)) for (const it of arr) if (it) out.push(it);
    return out;
  }
  function modulesOf(p) {
    const s = peek(p);
    return s ? MODULE_SLOTS.map((slot) => s.inv.mods[slot]).filter(Boolean) : [];
  }
  const programOf = (p) => peek(p)?.inv.eq.program[0] ?? null;
  const utilityOf = (p) => peek(p)?.inv.eq.utility[0] ?? null;
  const hasMods = (s) => s.inv.eq.mod.some(Boolean);

  /** Charges left on a utility item: its base charges (+ extraCharges while equipped by p) − spent. */
  function chargesLeft(p, item, isEquipped) {
    const base = abilityParams(item)?.charges ?? 0;
    const extra = isEquipped ? Math.round(peek(p)?.fx.extraCharges || 0) : 0;
    return Math.max(0, base + extra - (used.get(item.uid) || 0));
  }
  function chargesOf(p) {
    const u = utilityOf(p);
    return u ? chargesLeft(p, u, true) : 0;
  }

  /** At base: dead, or within equipRadius of the edge of an own stronghold, relay or outpost (a structure on a field pad). */
  function canEquipNow(p) {
    if (!p.alive) return true;
    const near = (s) => Math.hypot(s.x - p.pos.x, s.z - p.pos.z) <= STRUCTURES[s.type].radius + INVENTORY.equipRadius;
    if (match.spawnPoints(p.team).some(near)) return true;
    return (match.fieldOutposts?.onPads(p.team) ?? []).some(({ s }) => s.progress >= 1 && near(s));
  }
  const freeSwap = (item) => (item?.tier ?? 1) <= INVENTORY.freeSwapMaxTier;
  /** May p move these items into or out of equipped slots now? Tier 1-2 anywhere, any higher tier only at base or dead. */
  function canMoveNow(p, items) {
    return (items || []).filter(Boolean).every(freeSwap) || canEquipNow(p);
  }
  const ZONE_ERR = `Tier ${INVENTORY.freeSwapMaxTier + 1}+ gear can only be changed at your stronghold or an outpost, or while dead`;

  // ---- change notification

  function invMsg(p) {
    const s = state(p);
    s.canEquip = canEquipNow(p);
    const att = [], carry = {};
    for (const [uid, e] of s.carry) { if (isAttuned(e.item, e.carried)) att.push(uid); else carry[uid] = Math.floor(e.carried); }
    return { eq: clone(s.inv.eq), mods: clone(s.inv.mods), pack: clone(s.inv.pack), charges: { ...s.inv.charges }, canEquip: s.canEquip, att, carry };
  }

  // ---- carry time (D.1): per carrier, seconds a found item has been held while the carrier is alive.
  // Moving an item between pack and equipment keeps it; leaving the inventory (drop, locker, vault, trade, death)
  // removes the entry, so the next carrier, or the same one picking it up again, starts from zero.

  const heldItems = (s) => {
    const out = [];
    for (const it of s.inv.pack) if (it) out.push(it);
    for (const arr of Object.values(s.inv.eq)) for (const it of arr) if (it) out.push(it);
    for (const slot of MODULE_SLOTS) if (s.inv.mods[slot]) out.push(s.inv.mods[slot]);
    return out;
  };
  function syncCarry(s) {
    const held = new Set();
    for (const it of heldItems(s)) {
      if (!it.found) continue;
      held.add(it.uid);
      if (!s.carry.has(it.uid)) s.carry.set(it.uid, { item: it, since: match.time, carried: 0 });
      else s.carry.get(it.uid).item = it;
    }
    for (const uid of [...s.carry.keys()]) if (!held.has(uid)) s.carry.delete(uid);
  }

  /** G.4: compact worn armor map `{ piece: { f: family, t: tier } }` for character rendering. */
  function wornOf(p) {
    const s = peek(p);
    if (!s) return {};
    const out = {};
    for (const piece of ARMOR_PIECES) {
      const it = s.inv.eq[piece]?.[0];
      if (!it) continue;
      const base = getBase(it.base);
      if (base?.family) out[piece] = { f: base.family, t: it.tier };
    }
    return out;
  }

  /** Re-send p's inventory and recompute its effects and stats (call after changing p's items). */
  function changed(p) {
    const s = state(p);
    syncCarry(s);
    s.fx = itemEffects(equipped(p));
    s.inv.charges = {};
    const util = s.inv.eq.utility[0];
    for (const it of [...s.inv.pack, util]) if (it && getBase(it.base)?.kind === 'utility') s.inv.charges[it.uid] = chargesLeft(p, it, it === util);
    s.weapon = p.arsenal?.cur;
    p.client?.send({ t: 'inv', ...invMsg(p) });
    const worn = wornOf(p);
    const wkey = JSON.stringify(worn);
    if (wkey !== s.wornKey) {
      s.wornKey = wkey;
      match.broadcast({ t: 'gear', id: p.id, worn });
    }
    const stats = match.refreshStats(p);
    if (p.alive) {
      // Health follows a change of max hp right away (gear changed at a spawn point).
      const max = getRace(p.race).hp + stats.maxHp;
      if (max !== p.maxHp) {
        p.hp = Math.max(1, Math.min(max, p.maxHp > 0 ? p.hp * (max / p.maxHp) : max));
        p.maxHp = max;
      }
    }
  }

  // ---- items and crates

  function newItem({ base, tier, traits = [] } = {}, { found = true } = {}) {
    const item = { base, tier, traits: (traits || []).map((t) => ({ id: t?.id, roll: t?.roll })) };
    if (!validateItem(item)) throw new Error(`invalid item ${JSON.stringify(item)}`);
    return { uid: `i${nextUid++}`, ...item, found: !!found };
  }

  const lootMsg = (c) => ({ t: 'loot', id: c.id, kind: c.kind, x: r2(c.x), y: r2(c.y), z: r2(c.z), items: clone(c.items), until: c.until });

  function spawnCrate({ x, z, items = [], kind = 'crate', ttl = null } = {}) {
    const id = nextCrate++;
    const c = { id, kind, x, y: match.terrain.heightAt(x, z), z, items: [...items], until: ttl == null ? null : match.time + ttl };
    crates.set(id, c);
    while (crates.size > INVENTORY.maxCrates) removeCrate(crates.keys().next().value);
    if (crates.has(id)) match.broadcast(lootMsg(c));
    return id;
  }

  function removeCrate(id) {
    if (!crates.delete(id)) return;
    match.broadcast({ t: 'lootdel', id });
  }

  // ---- actions (null on success, else an error string)

  function pickup(p, id, uid) {
    if (p.role !== 'soldier' || !p.alive) return 'Only living soldiers can pick up items';
    const c = crates.get(Number(id));
    if (!c) return 'Nothing to pick up';
    const s = state(p);
    const range = INVENTORY.pickupRange + (s.fx.pickupRadius || 0);
    if (Math.hypot(c.x - p.pos.x, c.z - p.pos.z) > range || Math.abs(c.y - p.pos.y) > range) return 'Too far away';
    const k = uid === undefined || uid === null ? (c.items.length ? 0 : -1) : c.items.findIndex((it) => it.uid === uid);
    if (k < 0) return 'No such item';
    const free = s.inv.pack.indexOf(null);
    if (free < 0) return 'Pack full';
    const [item] = c.items.splice(k, 1);
    if (item.owner !== p.id) item.found = true;
    const from = dropped.get(item.uid);
    if (from) { dropped.delete(item.uid); if (from === p) stats.byVictim++; else stats.byOthers++; }
    s.inv.pack[free] = item;
    if (c.items.length) match.broadcast(lootMsg(c)); else removeCrate(c.id);
    changed(p);
    return null;
  }

  function drop(p, uid) {
    if (p.role !== 'soldier' || !p.alive) return 'Only living soldiers can drop items';
    const s = state(p);
    const l = locate(s.inv, uid);
    if (!l) return 'No such item';
    const item = getAt(s.inv, l);
    if (l.where === 'eq' && !canMoveNow(p, [item])) return ZONE_ERR;
    putAt(s.inv, l, null);
    spawnCrate({ x: p.pos.x, z: p.pos.z, items: [item], kind: 'crate', ttl: INVENTORY.crateTtl });
    changed(p);
    return null;
  }

  function equip(p, uid, slot = null, i = 0) {
    const s = state(p);
    const from = locate(s.inv, uid);
    if (!from) return 'No such item';
    const item = getAt(s.inv, from);
    let to;
    if (slot === null || slot === undefined) {
      if (from.where === 'pack') return null;
      const free = s.inv.pack.indexOf(null);
      if (free < 0) return 'Pack full';
      to = { where: 'pack', i: free };
    } else if (isSoldierSlot(slot)) {
      if (!Number.isInteger(i) || i < 0 || i >= SLOTS[slot]) return 'Bad slot';
      to = { where: 'eq', slot, i };
    } else if (isModuleSlot(slot)) {
      if (i !== 0) return 'Bad slot';
      to = { where: 'mods', slot };
    } else return 'Bad slot';
    if (to.where !== 'pack' && !fits(item, slot)) return 'That item does not fit there';
    if (sameLoc(from, to)) return null;
    const displaced = getAt(s.inv, to);
    if ((from.where === 'eq' || to.where === 'eq') && !canMoveNow(p, [item, displaced])) return ZONE_ERR;
    putAt(s.inv, to, item);
    putAt(s.inv, from, displaced);
    changed(p);
    return null;
  }

  /** Put an item on p: into a free fitting slot when equip (else the pack). False if there is no room. */
  function give(p, item, { equip: auto = false } = {}) {
    const s = state(p);
    const base = getBase(item?.base);
    if (!base) return false;
    let to = null;
    if (auto) {
      if (base.kind === 'module') { if (!s.inv.mods[base.slot]) to = { where: 'mods', slot: base.slot }; }
      else {
        const k = s.inv.eq[base.slot]?.indexOf(null) ?? -1;
        if (k >= 0) to = { where: 'eq', slot: base.slot, i: k };
      }
    }
    if (!to) {
      const free = s.inv.pack.indexOf(null);
      if (free < 0) return false;
      to = { where: 'pack', i: free };
    }
    putAt(s.inv, to, item);
    changed(p);
    return true;
  }

  /** Spend one charge of p's equipped utility. Empties the slot when the last charge is used. */
  function useCharge(p) {
    const s = peek(p), u = utilityOf(p);
    if (!s || !u) return false;
    const left = chargesLeft(p, u, true);
    if (left > 0) used.set(u.uid, (used.get(u.uid) || 0) + 1);
    if (left <= 1) { s.inv.eq.utility[0] = null; used.delete(u.uid); match.draft?.markSpent?.(u.uid); }
    changed(p);
    return left > 0;
  }

  // ---- join gear (Sandbox Armory, later the stash)

  /** Parsed { eq, mods } of plain items from msg.gear, or an error string. */
  function parseGear(gear) {
    if (!gear || typeof gear !== 'object') return 'Bad gear';
    const eq = {}, mods = {};
    const clean = (it) => ({ base: it.base, tier: it.tier, traits: it.traits.map((t) => ({ id: t.id, roll: t.roll })) });
    if (gear.eq !== undefined && (gear.eq === null || typeof gear.eq !== 'object')) return 'Bad gear';
    for (const slot of Object.keys(SLOTS)) {
      const arr = gear.eq?.[slot];
      if (arr === undefined || arr === null) continue;
      if (!Array.isArray(arr) || arr.length > SLOTS[slot]) return `Bad ${slot} gear`;
      eq[slot] = [];
      for (const it of arr) {
        if (it === null || it === undefined) { eq[slot].push(null); continue; }
        if (!validateItem(it) || !fits(it, slot)) return `Invalid item in ${slot}`;
        eq[slot].push(clean(it));
      }
    }
    if (gear.mods !== undefined && (gear.mods === null || typeof gear.mods !== 'object')) return 'Bad gear';
    for (const slot of MODULE_SLOTS) {
      const it = gear.mods?.[slot];
      if (it === undefined || it === null) continue;
      if (!validateItem(it) || !fits(it, slot)) return `Invalid module in ${slot}`;
      mods[slot] = clean(it);
    }
    return { eq, mods };
  }

  function applyJoinGear(p, gear) {
    if (gear === undefined || gear === null || !settings().sandbox) return;
    const g = parseGear(gear);
    if (typeof g === 'string') return err(p, `${g}: gear ignored`);
    // Soldier gear and commander modules each have the per-player budget (DESIGN §5).
    const budget = settings().gearBudget ?? 0;
    const soldierItems = Object.values(g.eq).flat().filter(Boolean);
    if (loadoutRating(soldierItems) > budget || loadoutRating(Object.values(g.mods)) > budget) {
      return err(p, `Gear over the budget of ${budget}: gear ignored`);
    }
    const s = state(p);
    for (const [slot, arr] of Object.entries(g.eq)) arr.forEach((it, i) => { if (it) s.inv.eq[slot][i] = newItem(it, { found: false }); });
    for (const [slot, it] of Object.entries(g.mods)) s.inv.mods[slot] = newItem(it, { found: false });
    changed(p);
  }

  /** Swap the soldier gear a person wears for `gear.eq` (the practice yard only: no budget, no zone). Returns an error text or null. */
  function setGear(p, gear) {
    const g = parseGear(gear);
    if (typeof g === 'string') return g;
    const s = state(p);
    for (const [slot, arr] of Object.entries(s.inv.eq)) for (let i = 0; i < arr.length; i++) arr[i] = g.eq[slot]?.[i] ? newItem(g.eq[slot][i], { found: false }) : null;
    changed(p);
    return null;
  }

  // ---- effects

  function nearOwnPylon(p, radius) {
    for (const st of match.structures.values()) {
      if (st.type !== 'pylon' || st.team !== p.team || st.progress < 1) continue;
      if ((st.x - p.pos.x) ** 2 + (st.z - p.pos.z) ** 2 <= radius * radius) return true;
    }
    return false;
  }

  const api = {
    crates, newItem, spawnCrate, removeCrate, invOf: (p) => state(p).inv, wornOf, equipped, modulesOf, programOf, utilityOf,
    chargesOf, useCharge, give, pickup, drop, equip, canEquipNow, canMoveNow, changed, setGear, deathDropStats: stats,
  };
  match.inventory = api;

  return {
    id: 'inventory',
    observe: true, // spectators see it (index.js)

    tick(dt) {
      for (const c of [...crates.values()]) if (c.until !== null && c.until <= match.time) removeCrate(c.id);
      for (const p of match.players.values()) {
        const s = peek(p);
        if (!s) continue;
        if (p.alive) {
          let newly = false;
          for (const e of s.carry.values()) {
            const was = isAttuned(e.item, e.carried);
            e.carried += dt;
            if (!was && isAttuned(e.item, e.carried)) newly = true;
          }
          if (newly && p.client) p.client.send({ t: 'inv', ...invMsg(p) });
          // Weapon mods count only for the weapon in hand: refresh on a weapon switch.
          if (hasMods(s) && p.arsenal?.cur !== s.weapon) { s.weapon = p.arsenal?.cur; match.refreshStats(p); }
          if (s.healUntil > match.time) p.hp = Math.min(p.maxHp, p.hp + s.healRate * dt);
          const regen = match.statsOf(p).regen;
          if (regen > 1 && !getRace(p.race).regen && match.time - (p.lastHurt || 0) > INVENTORY.regenDelay) {
            p.hp = Math.min(p.maxHp, p.hp + (regen - 1) * INVENTORY.flatRegen * dt);
          }
        }
        if (p.client) {
          const can = canEquipNow(p);
          if (can !== s.canEquip) p.client.send({ t: 'inv', ...invMsg(p) });
        }
      }
    },

    onJoin(p, msg) { applyJoinGear(p, msg?.gear); },

    onSpawn(p) {
      const s = peek(p);
      if (!s) return;
      s.healUntil = 0;
      if (hasMods(s)) { s.weapon = p.arsenal?.cur; match.refreshStats(p); }
      const extra = Math.round(s.fx.extraCharges || 0);
      if (extra > 0 && p.arsenal?.items.includes('grenade')) p.arsenal.ammo.grenade += extra;
    },

    onKill(victim, killer) {
      const s = peek(victim);
      if (s) {
        syncCarry(s);
        stats.deaths++;
        const cands = [];
        for (const e of s.carry.values()) cands.push({ item: e.item, carried: e.carried, pickedAt: e.since });
        const chosen = pickDeathDrop(cands, dropRng).map((c) => c.item);
        for (const it of chosen) {
          const l = locate(s.inv, it.uid);
          if (l) putAt(s.inv, l, null);
          dropped.set(it.uid, victim);
          stats.drops++;
          stats.ratingSum += gearRating(it);
        }
        s.healUntil = 0;
        if (chosen.length) {
          spawnCrate({ x: victim.pos.x, z: victim.pos.z, items: chosen, kind: 'backpack', ttl: INVENTORY.backpackTtl });
          victim.client?.send({ t: 'invdrop', items: chosen.map((it) => ({ base: it.base, tier: it.tier })) });
        }
        changed(victim);
      }
      const ks = killer && killer !== victim && killer.team !== victim.team && killer.alive ? peek(killer) : null;
      if (ks?.fx.killHeal) {
        const d = EFFECTS.killHeal.params.duration;
        ks.healRate = ks.fx.killHeal / d;
        ks.healUntil = match.time + d;
      }
    },

    modifyPlayerDamage(dmg, v) {
      const s = peek(v);
      if (!s || dmg <= 0) return dmg;
      let red = 0;
      if (s.fx.pylonGuard && nearOwnPylon(v, EFFECTS.pylonGuard.params.radius)) red += s.fx.pylonGuard;
      if (s.fx.lastStand) {
        const ls = EFFECTS.lastStand.params;
        if (match.time < s.lsUntil) red += s.fx.lastStand;
        else if (match.time >= s.lsReady && v.hp - dmg * (1 - red) < ls.threshold) {
          s.lsUntil = match.time + ls.duration;
          s.lsReady = match.time + ls.cooldown;
          red += s.fx.lastStand;
        }
      }
      return red > 0 ? dmg * (1 - Math.min(red, INVENTORY.maxReduction)) : dmg;
    },

    modifyStructureDamage(dmg, st, attacker) {
      const bonus = attacker ? peek(attacker)?.fx.structDmgEnemyTerritory : 0;
      if (!bonus || st.team === attacker.team) return dmg;
      return inTerritory(match.structures.values(), st.team, attacker.pos.x, attacker.pos.z) ? dmg * (1 + bonus) : dmg;
    },

    playerStats(stats, p) {
      const items = equipped(p);
      return items.length ? combineStats(stats, statsFor(items, { race: p.race, weapon: p.arsenal?.cur })) : stats;
    },

    messages: {
      pickup(p, msg) { err(p, pickup(p, msg.id, msg.uid)); },
      drop(p, msg) { err(p, drop(p, msg.uid)); },
      equip(p, msg) { err(p, equip(p, msg.uid, msg.slot ?? null, msg.i ?? 0)); },
    },

    welcome(p) {
      const worn = {};
      for (const q of match.players.values()) {
        const w = wornOf(q);
        if (Object.keys(w).length) worn[q.id] = w;
      }
      return { inv: p.role === 'spectator' ? null : invMsg(p), loot: [...crates.values()].map((c) => { const { t, ...rest } = lootMsg(c); return rest; }), worn };
    },
  };
}
