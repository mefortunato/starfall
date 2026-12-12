INVENTORY CONTRACT (P1.3 implements; P1.5, P1.6, P1.7, P1.8, P1.9 build against it)

Item on the wire and in state: { uid, base, tier, traits: [{ id, roll }], found: bool }
  - helpers from shared/game/items.js (merged): rollItem, makeItem, validateItem, statsFor(items, { race, weapon }),
    itemEffects(items, { weapon }), moduleEffects(items), abilityParams(item), describeItem, SLOTS, PACK_SIZE, MODULE_SLOTS.
  - uids are assigned in the match: 'i' + counter (deterministic).
  - found = true for loot picked up in the match; false for gear brought in at join (sandbox / later stash).

Match settings: match.settings = { sandbox: bool, gearBudget: number (gear rating per player; Infinity = unlimited; 0 = Fresh) }
  (P1.5 adds the constructor option `settings`, default { sandbox: false, gearBudget: 0 }. Read it as `match.settings ?? {}`.)

Per-player inventory (server state, owned by the inventory system):
  eq:   { armor: [item|null], implant: [item|null, item|null], mod: [item|null, item|null], program: [item|null], utility: [item|null] }
  mods: { doctrine: item|null, logistics: item|null, ordnance: item|null, uplink: item|null }   (commander modules)
  pack: [item|null] × 6
  charges: { [uid]: n }   (utility stacks)

Client → match messages (validate everything: types, ownership, distance, state):
  { t: 'pickup', id, uid? }       take item uid (default: the first item) from crate id into the pack. Within 3 m of the crate
                                  (+ itemEffects pickupRadius). Alive soldiers only. Full pack → err 'Pack full'.
  { t: 'drop', uid }              drop an item from pack or equipment into a new crate at the player's feet.
  { t: 'equip', uid, slot, i }    move item uid (from pack or another slot) into slot (armor|implant|mod|program|utility|
                                  doctrine|logistics|ordnance|uplink) at index i (default 0); the displaced item goes to the
                                  item's old place (swap). slot null → unequip into the pack.
                                  Soldier slots: only while dead, or within INVENTORY.equipRadius of an own stronghold or
                                  relay. Module slots: modules only, any time. Item kind must match the slot.
Match → client:
  { t: 'inv', eq, mods, pack, charges, canEquip }   the player's own inventory; sent on change (and in welcome).
  { t: 'loot', id, kind, x, y, z, items: [item], until }   a crate appeared or its contents changed (to everyone).
                                  kind: 'crate' (dropped/world), 'backpack' (death drop), 'supply' (P1.6 timed crate), 'kill' (kill drop)
                                  until: match time when it despawns, or null.
  { t: 'lootdel', id }            a crate is gone.
  welcome.sys.inventory = { inv, loot: [crate…] }.  Nothing per tick in snapshots.

Server API for other systems and the AI (set by the inventory system as match.inventory):
  newItem({ base, tier, traits }, { found = true }) → item with uid
  spawnCrate({ x, z, items, kind = 'crate', ttl = null }) → crate id     (y from terrain; broadcasts loot)
  removeCrate(id)
  crates                                  Map id → { id, kind, x, y, z, items, until }
  invOf(p) → inventory object above
  equipped(p) → array of equipped soldier items (no nulls)
  modulesOf(p) → array of equipped module items
  programOf(p) / utilityOf(p) → item|null
  chargesOf(p) → number for the equipped utility; useCharge(p) → bool (spends one; empties the slot at 0)
  give(p, item, { equip = false }) → bool    (auto-equip into a free fitting slot when equip, else pack)
  pickup(p, id, uid) / drop(p, uid) / equip(p, uid, slot, i) → null on success or an error string (same rules as the messages;
                                  bots use these)
  canEquipNow(p) → bool
  changed(p)                              re-send inv and call match.refreshStats(p) (other systems call it after changing p's items)

Stats: the inventory system's playerStats(stats, p) hook combines statsFor(equipped(p), { race: p.race, weapon: p.arsenal?.cur })
  using combineStats from shared/game/stats.js. Call match.refreshStats(p) after equipment changes and on weapon switch.
Death (D.1): onKill → ONE found, unattuned item (pack or equipped) chosen by `pickDeathDrop` (systems/death-drop.js, numbers in
  death-drop-data.js `DEATH_DROP`) goes into a 'backpack' crate at the body; brought items and attuned items (carried the tier time alive: 120 to 600 s) stay.
  Carry time is per carrier and reset when an item leaves the inventory. `inv.att` lists attuned uids; `invdrop` tells the victim.
Join: msg.gear = { eq: { slot: [ {base,tier,traits}|null … ] }, mods: { slot: {base,tier,traits}|null } } is honoured only when
  match.settings.sandbox, after validateItem on every item and a budget check (loadoutRating ≤ settings.gearBudget); invalid or
  over budget → ignore the gear and send err. These items are found = false.

Swap zones (D.1 part 2): `canEquipNow(p)` means "at base": dead, or within `INVENTORY.equipRadius` of the edge of an own finished
  stronghold, relay (spawn point) or structure on a field pad (outpost). `canMoveNow(p, items)` is the per-action check: true when every
  item is tier <= `INVENTORY.freeSwapMaxTier` (2) or canEquipNow. equip() asks it with the moved item and the displaced one whenever the
  move touches an equipped slot (pack-to-pack and module slots need no zone); dropping an equipped item asks it too. `inv.canEquip` in the
  message stays the at-base flag; the client combines it with the tier of the items involved.
