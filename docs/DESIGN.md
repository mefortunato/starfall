# Starfall: Gear, Aliens and Control Fields

Design for the next layer of Starfall: an inventory and equipment system that carries over between matches, with
extraction-style risk; shared alien XP with commander perks; and Control Fields fought over King-of-the-Hill style.
It builds on the current match: the commander's buildings unlock tech, soldiers fight in first person, and a team wins
by destroying the enemy stronghold.

Status: **mostly built**. This document mixes design intent with "as built" notes; where they differ, the as-built note, the data
files in `shared/game/` and the newer section win. `docs/ROADMAP.md` says what is left. Numbers here are starting values.

---

## 1. Principles

1. **The base stays the backbone.** Gear changes *how* you use what the commander unlocks. It never unlocks weapons
   on its own: an overcharged Rail Lance mod does nothing until your team has an Armory and a Nanotech Lab.
2. **Trade-offs, not bigger numbers.** Most traits help one build and hurt another. Two players with the same item
   tier should play differently.
3. **Risk is what you chose to bring.** Your stash is never at risk. Only gear you bring into a match can be lost,
   and the match settings cap how much you can bring.
4. **The middle of the map matters.** Aliens, Control Fields and loot give the mid-game objectives that are worth
   leaving the base for, and stop matches turning into turret sieges.
5. **Every system can be driven by AI.** Bots, the AI commander and aliens must use every system here, because solo
   play and empty seats depend on them.

## 2. Decisions

| Question | Decision |
|---|---|
| Which devices? | **Desktop-first** (owner decision 2026-12-14): mouse and keyboard on a desktop or laptop. Touch-only devices get a notice with "Try anyway"; the touch code that exists stays but new features need no phone layout or touch path. Revisit after testers play: if many visits come from phones, a separate phone commander mode is the version worth building. |
| What does the losing team lose? | Only the gear its players brought into the match and did not bank. The stash is never touched. |
| Does solo play grant permanent rewards? | No. Solo uses a **Sandbox Armory** (§10) with every item available for practice, and nothing persists. |
| Can gear bypass tech unlocks? | No. Tech still gates every weapon; gear modifies weapons, armor and abilities. |
| Vault Uplink? | Yes, with a small **team-shared** capacity (§6). |
| When can fields be captured? | Only during announced **capture windows** (§8). |
| Does holding every field weaken the enemy stronghold? | Yes: the stronghold loses its **Bulwark** damage reduction (§8.5). This is a second route to victory, but never a win on its own. |
| How big is a held field? | An **outpost**: 3 build pads, one of which can be a relay (spawn). Not a full base. |
| What happens to overtime? | **Alien escalation replaces it** (§7.4). |
| What does a winner pick from? | One item each, drafted in contribution order, from a pool of everything unbanked that was found in the match plus the losers' unbanked brought-in gear (§9). |
| What if a player leaves early? | Leaving counts as a loss for your unbanked brought-in gear. You get 60 s to reconnect. |
| When do commander modules arrive? | With the first gear phase (§12): the commander needs a reason to care about gear from day one. |
| Do weapon mods apply to every weapon? | No: a mod (and its traits) counts only while the weapon it fits is held (`statsFor(items, { weapon })`), so a Drum Feed never grows the pistol's magazine. |
| Base item strength by tier? | A base's upside scales with tier strength; its drawback stays fixed (§3.2). |
| Gear budget for commanders? | Soldier gear and modules are each checked against the full budget (§5: "commanders get the same budget for modules"). |
| Picking up your own brought item? | It becomes *found*: once dropped, it is loot like any other. |
| Can soldiers find commander modules? | Yes. Any player can carry and equip modules (module slots can be changed any time); they apply while that player holds the commander seat. |
| How do soldiers fight? | Tab/click targeting, auto-attack and an action bar, with hits decided by stat rolls, not aim (§16). Replaces first-person shooting (owner, 2026-12-05). **Replaced 2026-12-23: everyone aims (§16.9).** |
| Can soldiers aim and shoot for real? | Yes, as **aim mode** beside tab-target (§17.17, owner 2026-12-12): first person only, no hit roll, +10% damage, the player switches during the match; the match option `settings.combat` allows choice, tab only or aim only. **Replaced 2026-12-23: aiming is the only way, the option is gone (§16.9).** |
| How many nests? | 7 sites: 2 weak 'home' nests near each base, a mirrored pair of 'flank' nests, and the centre lair (§7.2 read as "2 per base + 2 flanks + lair"). |
| Does the AI commander use modules? | Yes: its seat gets generated modules up to the budget, like bots get gear (§5). |
| Generated bot gear tier? | At most Tier 4; Relics only come from loot, so bots never start with the largest effects. |
| How long does a death backpack last? | 60 s: long enough to recover it after a fight, short enough that found gear doesn't snowball. |
| Rail Overcharge without a hold-to-charge input? | Charge builds while the rail is ready (up to +60% after 1.5 s); a full charge adds a 1 s overheat. |

## 3. Items

### 3.1 Item model

```js
{
  uid: 'itm_8f3a…',            // server-assigned, unique for life
  base: 'implant.breacher',    // catalog id (shared/game/items.js)
  tier: 3,                     // 1–5
  traits: [{ id: 'struct_dmg', roll: 0.82 }, { id: 'no_sprint_reload', roll: 0.4 }],
  owner: 'acc_123' | null,     // null while unclaimed loot inside a match
}
```

- `roll` (0–1) places a trait between its min and max value, so two "Breacher implant T3" items differ.
- Items are rolled **only by the server** (or by the in-page match in solo, where nothing persists).

### 3.2 Tiers

| Tier | Name | Trait slots | Base strength | Gear rating |
|---|---|---|---|---|
| 1 | Standard | 1 | 100% | 1 |
| 2 | Refined | 1 | 115% | 2 |
| 3 | Superior | 2 | 130% | 4 |
| 4 | Prototype | 2 | 145% | 6 |
| 5 | Relic | 3 | 160% | 9 |

**Gear rating** = tier rating + 1 per trait that has no drawback. Match budgets (§5) are counted in gear rating.

### 3.3 Soldier equipment slots

| Slot | Count | What goes there |
|---|---|---|
| Armor | 6 | Body pieces (`head`, `shoulders`, `chest`, `hands`, `legs`, `feet`) with stats and rating scaled by `ARMOR_SHARE` (§17.18). |
| Implant | 3 | Body sockets (`cortex`, `optic`, `spine`) with passive stat changes and conditional effects, scaled by `IMPLANT_TRIM` (`0.75`). |
| Weapon mod | 2 | Change how a weapon behaves. Each mod names the weapon it fits; with that weapon locked by tech, the mod is dormant. |
| Program | 1 | One active ability on a cooldown (key **F** is pickup, so programs use **E**). |
| Utility | 1 | A stack of single-use items (key **4** replaces the grenade slot when a utility is equipped). |
| Pack | 6 | Unequipped items carried in the match: loot, spares, items being taken to the Vault. |

### 3.4 Commander modules

The commander has 4 module slots and no pack. Modules apply only while that player holds the commander seat; if
someone else takes the chair, that player's modules apply instead.

| Slot | Domain |
|---|---|
| Doctrine | How the team fights: turret, wall and relay behaviour, build speed |
| Logistics | Economy: income, costs, refunds, Vault capacity |
| Ordnance | Changes to the commander's powers |
| Uplink | Information and perks: extra perk choices, reveals, field windows |

### 3.5 Trait families

Every trait belongs to one family. Catalysts (§11) are tied to families, so the way you play decides which traits you
can move or improve.

| Family | Theme |
|---|---|
| Assault | Damage to players, fire rate, aggression |
| Breach | Damage to structures, explosives, sieging |
| Precision | Headshots, range, accuracy |
| Bulwark | Health, damage reduction, defence near your structures |
| Support | Healing, repair, team auras |
| Hunter | Alien damage, alien XP, loot |
| Field | Capture speed, holding zones, outposts |
| Mobility | Speed, jumping, programs |

### 3.6 Starter catalog

Around 40 soldier items and 12 modules to start. Each faction has a style: **Aurex** gear is precise, shielded and
stable, while **Unbound** gear is volatile, explosive and self-repairing. Anyone can use either faction's gear, so
looting the enemy is worth it.

**Armor**

| Item | Effect | Drawback |
|---|---|---|
| Aurex Weave | +20 hp | none |
| Aurex Aegis Plate | 20% damage reduction | −8% speed |
| Unbound Scrap Mail | +35 hp | −10% jump |
| Unbound Rig Harness | +1 grenade/utility charge, +10 hp | none |
| Graven Bulwark | +40 hp, no speed penalty for Graven | −12% speed for other races |
| Kestrel Shroud | +10% speed, +15% jump | −15 hp |
| Lumen Mantle | Regeneration +60% | −10 hp |
| Sapper Coat | −40% self-damage from explosives | −10 hp |

**Implants** (examples; traits roll on top)

| Item | Effect |
|---|---|
| Breacher Cortex | +15% damage to structures while in enemy territory |
| Steady Optic | Rail and carbine spread −30% while crouched or still |
| Adrenal Gland | Kills refill 25 hp over 3 s |
| Hunter's Sense | Aliens within 40 m show through walls; +20% alien damage |
| Field Anchor | +40% capture speed; −20% damage taken in a capture zone |
| Reflex Booster | Weapon swaps and reloads 25% faster |
| Scavenger Chip | Pickups in a 6 m radius; loot drop chance +15% |
| Mender Link | Nano Mender heals also restore 20% to the healer |
| Overclock Core | +12% fire rate; −15 hp |
| Last Stand | Below 25 hp, take 30% less damage for 4 s (60 s cooldown) |

**Weapon mods**

| Item | Fits | Effect |
|---|---|---|
| Burst Converter | Carbine | 3-round bursts: tighter spread, +15% damage per round, slower sustained fire |
| Drum Feed | Carbine | Magazine 30 → 50; reload +40% |
| Slug Barrel | Scattergun | Single slug: 55 damage, accurate to 80 m |
| Choke Flare | Scattergun | Pellets spread less; −1 pellet |
| Piercing Coil | Rail Lance | Shots go through the first player hit |
| Overcharge | Rail Lance | Hold to charge: up to +60% damage; overheating holds the weapon briefly |
| Cluster Warhead | Siege Launcher | Rockets split into 4 bomblets on impact |
| Tandem Charge | Siege Launcher | +40% damage to structures; −40% to players |
| Chain Emitter | Nano Mender | Beam jumps to a second target at 50% strength |
| Sticky Casing | Frag Grenade | Grenades stick to surfaces and players |
| Hollow Point | Pulse Pistol | +25% damage to players; −50% to structures |

**Programs** (active, key E)

| Item | Effect | Cooldown |
|---|---|---|
| Phase Cloak | Near-invisible for 5 s; ends when you fire | 40 s |
| Blink | Teleport 10 m in the aim direction | 18 s |
| Bastion Wall | Deploy 4 m cover (300 hp) for 12 s | 35 s |
| Pulse Scan | Reveal enemies within 50 m to your team for 6 s | 30 s |
| Turret Jack | Disable an enemy turret within 15 m for 5 s | 45 s |
| Overdrive | +30% speed and fire rate for 4 s | 40 s |
| Field Beacon | Count as 2 soldiers in a capture zone for 8 s | 50 s |

**Utilities** (stacks)

| Item | Effect |
|---|---|
| Stim (×2) | Heal 50 hp over 2 s |
| Proximity Mine (×2) | Placed; 90 damage |
| Decoy (×2) | Fake soldier that draws turret and bot fire for 6 s |
| Target Flare (×1) | Marks a spot; your sentries and cannons prioritise it |
| Repair Kit (×2) | Repair 300 hp to a friendly structure |

**Commander modules**

| Slot | Item | Effect | Drawback |
|---|---|---|---|
| Doctrine | Long Watch | Turret range +20% | Turret cost +15% |
| Doctrine | Prefab Works | Build time −30% | Structure hp −10% |
| Doctrine | Forward Doctrine | Relays build 50% faster | Relay hp −50% |
| Doctrine | Iron Curtain | Walls cost 50% less | Walls build 50% slower |
| Logistics | Deep Bore | Extractors +25% income | Extractors cost +40 |
| Logistics | Salvage Protocol | Demolishing refunds 75% | none |
| Logistics | Secure Freight | Vault capacity +2 | Uplink costs +100 |
| Ordnance | Split Lance | Orbital strike becomes 3 smaller strikes | none |
| Ordnance | Lingering Surge | Heal wave leaves a 10 s regeneration zone | Heals 40% less instantly |
| Uplink | Xenoscope | One extra perk card to choose from at every alien level | none |
| Uplink | Window Intel | Field windows announced 30 s earlier to your team | none |
| Uplink | Deep Scan | Alien nests and loot crates show on the team minimap | none |

### 3.7 Trait pool (examples)

Each base item has a list of allowed families. Roll ranges grow with tier.

| Trait | Family | Range |
|---|---|---|
| +damage to players | Assault | 4–10% |
| +damage to structures | Breach | 5–14% |
| −self-damage from explosives | Breach | 20–50% |
| +headshot multiplier | Precision | 0.1–0.3 |
| +max hp | Bulwark | 5–20 |
| −damage taken within 20 m of a pylon | Bulwark | 8–20% |
| +healing done | Support | 8–25% |
| +repair done | Support | 10–30% |
| +alien damage | Hunter | 8–25% |
| +alien XP for the team on your kills | Hunter | 5–15% |
| +capture speed | Field | 8–25% |
| +speed while carrying loot | Mobility | 5–12% |
| −program cooldown | Mobility | 8–20% |

**Drawback traits** (rarer, larger upside on the same item): "+25% fire rate, −20% magazine"; "+30 hp, cannot
sprint"; "+20% structure damage, −20% player damage". Drawback traits don't add gear rating, which makes them the
efficient choice under tight budgets.

## 4. Item states in a match

| State | Where it comes from | If you die | At match end |
|---|---|---|---|
| **Brought** | Your stash, chosen before deploying | Stays equipped (you respawn with it) | Kept if your team wins; lost if your team loses, unless banked |
| **Found** | Loot, crates, caches, dropped packs | **Drops** in your backpack crate | Goes into the winners' draft pool unless banked |
| **Banked** | Brought or found items stored in the Vault | Safe | Always kept by the player who banked it |

- Death drops a **backpack crate** holding **one** *found* item you carried (pack or equipped), chosen at random from the
  **inner quartile range** of your found gear by rating (neither the best nor the worst quarter; owner decision
  2026-12-12, replacing "every found item"). Anyone can loot it. Rules, all numbers in data (`DEATH_DROP`):
  - The drop pool is your found items that are not yet **attuned**. An item becomes attuned after you have carried it
    for its tier's attune time (counted while alive): `attuneSeconds` by item tier, tier 1 = 120 s, 2 = 240 s,
    3 = 360 s, 4 = 480 s, 5 = 600 s (10 minutes, almost half a match; owner decision 2026-12-12: better gear takes
    longer to attune, linear in tier, numbers in data). Attuned items never drop. Because each item has its own timer,
    a player who has attuned all their basic gear but not their high-tier gear can still lose the high-tier gear:
    the rule below runs on whatever is left in the unattuned pool, however good it is.
  - Rank the candidates by gear rating; with 4 or more, the pick is uniform over the middle half (indices from the
    25th to the 75th percentile); with 2 or 3, the highest-rated candidate is excluded and the pick is uniform over
    the rest; with 1, that item drops. No candidates: nothing drops. Ties break by pickup time (older first), never by
    `Math.random` (the match's seeded stream decides the pick, so it is deterministic and testable).
  - Carried ore, utilities and programs follow the same rule (they are found items); brought and banked gear are
    unchanged (never dropped).
  - Bots and the AI commander follow the same rule; the AI-only sim prints a death-drop line (drops per death, rating
    dropped, share recovered).
  This still carries the extraction tension (a great find is only yours once it is banked or attuned) without making
  one death wipe a run.
- Brought gear never drops on death, so a single death never strips a veteran's loadout. Brought gear is at risk only
  from losing the match.
- Pickup is **F** within 3 m. A full pack must drop an item to pick up another.
- Gear changes (equipping, swapping, unequipping) depend on the **tier** of the items involved (owner decision
  2026-12-12): **tier 1 and tier 2 items can be swapped anywhere on the playfield**; **tier 3 to 5 items can only be
  swapped at your own stronghold or one of your own outposts** (within the equip radius of the structure; a relay
  pad on an outpost counts as part of it). A change moves items into and out of equipped slots: it is allowed
  anywhere only if every item it moves into or out of an equipped slot is tier 1 or 2; if any is tier 3 to 5 it needs
  the stronghold or an outpost. While dead you can always change gear. Moving items between pack slots needs no zone.

## 5. Match settings and gear budget

Every online match has settings chosen when it's created:

| Setting | Values | Default |
|---|---|---|
| Gear budget | Fresh 0 · Skirmish 8 · Veteran 24 · Unlimited | Skirmish |
| Team size | 2–10 | 5 |
| Bot skill | Recruit / Veteran / Elite | Veteran |
| Fields | 3 or 5 | 5 |
| Alien pressure | Low / Normal / High (escalation speed) | Normal |

- The budget is **per player**, in gear rating (§3.2). Commanders get the same budget for modules.
- **Fresh** matches start everyone with no gear: all gear is found. These are the matches for new players, and the
  best way to build a stash.
- **Unlimited** matches show the gear rating of both teams in the lobby, so nobody is surprised.
- Bots receive generated gear up to the budget, matching their style (a sapper bot gets Breach gear).
- Pre-deploy screen: pick items from the stash up to the budget. The last 3 loadouts are saved as presets.

## 6. The Vault Uplink

A commander building that lets soldiers bank items mid-match so they're safe whatever the result.

| | |
|---|---|
| Cost | 250 flux, 24 s build, 1200 hp |
| Limit | One per team; anywhere in territory, including a held field's pad |
| Names | Aurex: Vault Uplink · Unbound: Stash Drop |

**Capacity is team-shared and small:** `ceil(team size × 0.6)` slots, so 3 for a 5-player team (+2 with the
Secure Freight module, +1 from a perk card). That makes banking a team decision:
- Do you protect your own brought-in rail mod, or the Relic armor your teammate just found?
- Banking a *brought* item takes it out of play for the rest of the match. You keep it whatever happens, but you
  fight without it.

**Banking rules**
- Stand at the Uplink and hold F for 4 s. Taking damage interrupts.
- Each slot shows who banked what. You can withdraw only your own items, at the Uplink.
- **If the Uplink is destroyed, its contents spill as loot crates** around it. Owners (or anyone) can pick them up and
  bank them again once a new Uplink is built. That makes the Uplink a high-value raid target, and defending it a
  priority.
- Commander gets a team alert when the Uplink takes damage or someone banks an item.

**As built (P4.3, AI).** The AI commander (`commander-vault.js`, numbers in `vault-data.js` AI_VAULT) places one Vault once the build
order is past step 10 and 150 s have passed, saving up for it for at most 45 s (the build order waits), on the first valid spot of a
fixed sweep beside the stronghold (22-38 m, out of the line of attack, no enemy its team sees within 45 m), else on a free pad of a held
field; a lost Vault is rebuilt after 60 s. Bots (`bot-vault.js`, BOT_VAULT) passing within 60 m of their finished Vault, out of a fight,
not hurt for 6 s and with no enemy they see near, walk up and use the same 4 s channel: they bank their most valuable spare find (a
pack item they would not equip, rating 1+), from 12 min (or the late game) also their best equipped finds (rating 3+), at most
`ceil(capacity / team soldiers)` items each; before 12 min they withdraw their own banked items that would improve their gear. Nobody
starts or keeps a channel while the Vault took damage in the last 12 s or an enemy is seen within 30 m of it. Fix found on the way: a
Vault finished as a construction site (N.6c leaves `site` set) now counts as finished.

## 7. Aliens

### 7.1 The Vey

A native species that infests K-7, hostile to both factions. Original creatures; the game uses no names from other
games.

| Type | Role | Appears at threat |
|---|---|---|
| Skitter | Fast melee swarmer, low hp | 1 |
| Spitter | Ranged acid, keeps distance | 2 |
| Carapace | Armored brute; frontal damage −60% | 4 |
| Broodmother | Nest core; spawns Skitters | 1 (nests only) |
| Hive Tyrant | Boss in the centre lair; ground slam, summons | Wakes at threat 4 |

Aliens attack whichever team is nearest. They use the existing flow-field navigation and a simplified bot brain
(no loadouts, no tactics beyond swarm, kite and charge).

### 7.2 Nests

- 7 nest sites, in mirrored pairs like the flux wells: 2 close to each base (weak), 2 on the flanks (medium) and the
  centre lair (Hive Tyrant).
- A nest is a Broodmother plus a pack. Killing the Broodmother clears the nest; it **regrows after 3 minutes**,
  stronger at the current threat level.
- Nests drop loot: weak nests mostly Tier 1–2; flank nests Tier 2–3; the Hive Tyrant one guaranteed Tier 4 plus a
  Hunter catalyst for every player of the killing team.
- **Roles (owner decisions 2026-12-06, DESIGN §17.12; built in N.5c).** Nests are the **alien XP source**: nest kills
  (Broodmother, pack members, regrown packs) give boosted team-wide alien XP for the commander's perk cards, and little or no
  item loot. **Home nests** (weak) are an **early-game solo activity**; **flank nests** (medium) stay **hard to solo early but
  technically possible** and become **easier to solo as the mid game arrives** (see the scaling rule in 17.12); the
  **centre lair stays a team activity**. Home and flank nests behave the same way for Lure (17.11): flank nests are harder and
  pay better (more alien XP and the better loot tiers) because of their pack, not because of different rules.

### 7.3 Alien XP and perks

- Every alien killed gives **team-wide** alien XP, wherever the teammates are.
- **Catch-up:** a team behind in alien level gets +40% alien XP per level behind.
- 10 alien levels. XP to the next level rises about 20% per level, tuned so a team that hunts actively reaches level
  5 by about 12 minutes and level 10 only late in the match.

**Perk cards.** Each level, the commander picks 1 of 3 cards (4 with the Xenoscope module). 20 s to choose, or the
best-scoring card is auto-picked (the AI commander uses the same scoring). Cards come from four branches. Taking two
cards from a branch unlocks its capstone at level 5 or 10; capstones of different branches exclude each other, so the
two teams end up with different perk sets.

| Branch | Example cards | Capstone |
|---|---|---|
| Assault | +8% damage to players; respawn −2 s; +15% grenade radius | **Blitz:** relays build instantly during field windows |
| Bastion | Turret hp +20%; walls −30% cost; pylons +8 m radius | **Fortress:** your stronghold regenerates 10 hp/s |
| Hunter | +20% alien damage; aliens drop loot +25% more often; +1 Vault slot | **Tamer:** cleared nests near your territory fight for you until they regrow |
| Logistics | +10% flux income; loadouts −15% credits; structure repair +25% | **Requisition:** an extra commander power: Supply Drop (a guaranteed Tier 3 cache) |

**As built (the Tamer and Requisition capstones).** Numbers in `shared/game/perks-data.js` (`TAMER`, `REQUISITION`) and `data.js` `POWERS.supply`.
- *Tamer* (`systems/tamer.js`): a cleared home or flank nest within 260 m of the team's stronghold, or 110 m of a finished Field Relay or a held Control Field,
  sends out a brood 4 s later (home: 3 skitters and a spitter; flank: 4 and 2) that replaces what is left of the wild pack. It fights on the team's side until the
  nest regrows: it goes for enemy soldiers, pets, units and structures (never the stronghold) within 60 m of the nest and walks back when there are none. It takes
  no orders, its bites are 3 times a wild creature's, and killing it gives no alien XP. The centre lair cannot be tamed.
- *Requisition* (`systems/requisition.js`): the commander power **Supply Drop / Care Package** (key `.`, 250 flux, 120 s cooldown) drops a crate of 2 Tier 3 items
  on any spot 4 s later. Anyone can loot it; the team's bots within 90 m go for it, and the AI commander drops one where two or more of its soldiers stand with no
  enemy in sight nearby.

### 7.4 Escalation (replaces overtime)

- **Threat level** rises from 1 to 8, one step every 3 minutes (2 minutes on High pressure, 4 on Low).
- Each step: alien hp and damage +12%, new types join nests (table above), nests regrow faster.
- **Threat 5: alien raids.** Every 2 minutes a pack spawns at the map edge and attacks the team holding the **most
  Control Fields**, starting at those fields. Holding many fields gets expensive. A soldier can send the raid elsewhere (§17.30).
- **Threat 7: Hive Surge** (18:00). All structures take twice the damage, rising every 90 s. The fallen are gone for longer and
  longer (+8 s at once, +3.5 s a minute, at most +40 s), so a team that wins a fight has time to reach the stronghold. The AI commander uses it: with two
  more soldiers standing than the enemy everybody goes in at once, and next to the stronghold they hit that rather than whoever shoots.
- **The Breach** (10 threat steps: 30:00, 20:00 on High pressure, 40:00 on Low; 2026-12-27). Until then the Vey neither march at a
  stronghold nor harm one: players end the battle. After it the raids go for the strongholds, at about an eighth of their strength against it, then harder every
  minute, so that it takes several raids and there is still time to win. They go for the team with **fewer** Control Fields (two times out of three; in turn when it is even), unless a scent
  draws them. This is what ensures that an even match ends.
- **The Orbital Lance and falling stars never finish a stronghold** (2026-12-26). The surge does not multiply them, and they stop at 15% of its health. Before this
  rule 10 of 24 bots' battles ended with a beam from the sky; now the last blow is struck by something that walked there. Late in the match the AI commander aims its
  Lances at the turrets around the stronghold, to open the way for its soldiers.

## 8. Control Fields

### 8.1 Layout

- 3 or 5 fields, mirrored: in a 5-field map, one **home field** near each base, one **flank field** on each side and
  the **centre field**.
- Each field: a 20 m capture zone around a **Control Tower** (indestructible; its beam shows the owning team's colour)
  and 3 building pads.

### 8.2 Capture windows

Fields change hands only during windows.

- **Opening window** at 3:00: every neutral field can be claimed. 90 s.
- After that, **one field window every 3 minutes**, announced 30 s in advance (60 s with Window Intel). The window
  lasts 90 s.
- **Which field opens:** the field held longest since its last window; ties are broken by the seed.
- During a window:
  - Capture speed in soldiers in the zone: 1 → 40 s, 2 → 28 s, 3 or more → 22 s (more soldiers don't speed it up).
  - If both teams are in the zone it's **contested** and the bar freezes.
  - The holder doesn't need to stand in the zone, but its outpost turrets and players defend it.
  - A field can flip more than once in a window.
- **Window end:** if the zone is contested, the window extends while it stays contested, up to 30 s. Partial progress
  is then lost.
- **Bots** stand in the zone spread out across it, not in a clump.

### 8.3 Outposts

- The holder can build on the 3 pads: Sentry Turret, Bastion Cannon, Barrier Wall, Shield Pylon, Field Relay (spawn,
  one pad at most) or the Vault Uplink.
- A captured field also counts as territory (radius 30 m), but only the pads accept buildings.
- When a field flips, the losing team's outpost structures **collapse**. The attackers get the structure-kill
  credits.
- Outposts can be attacked at any time, but capture still needs a window.

### 8.4 Field types

The type of each field is shown on the minimap and the menu map preview. Types are mirrored; the centre field's type
is chosen at random.

| Type | Bonus while held |
|---|---|
| Flux | +1.2 flux/s |
| Forward | Respawn −2 s for the team; relay on this field builds in 5 s |
| Salvage | +15% team loot drop chance; a Tier 2–3 cache at capture |
| Hive | Alien XP ×1.4 |
| Uplink | Enemies within 50 m of any held field show on your team's minimap; power cooldowns −15% |

### 8.5 Holding several fields

| Held | Effect |
|---|---|
| Majority (2 of 3, or 3 of 5) | Commander gets one extra perk card to choose from |
| All fields | The enemy stronghold loses **Bulwark** |

- **Bulwark:** every stronghold takes 30% less damage by default. Holding every field strips the enemy's Bulwark
  while you keep them all. Stronghold hp is then rebalanced (8000 → about 6500) so a stronghold without Bulwark
  falls as fast as one does today.
- **Diminishing returns:** each field's bonus applies at 100%, 100%, 80%, 60%, 50% as a team holds more.
- **Bounty:** a field held by the team ahead in dominance pays +50% capture credits and +200 alien XP to whoever
  flips it.

### 8.6 Dominance

- Each held field adds 1 dominance every 10 s.
- Every 30 dominance: a **supply cache** drops on one of the team's held fields (a loot crate with 2 Tier 1–3 items).
  Caches can be stolen.
- Dominance also feeds the contribution score (§9) of players who captured or defended.

**As built (P3.1, P3.2).** Fields exist on the map and can be captured; the rest of §8 waits for its packages.
- *Layout* (`shared/game/fields-map.js`, numbers `fields-data.js`): the seed picks 3 or 5 fields (a 50% chance of 5; the match setting
  `fields` = 3 | 5 | false forces it or turns them off). Fields 0-2 are the centre field and the flank pair; 3-4 the home pair. The
  centre field cannot be point-mirrored, so it sits on the centre line (equally far from both bases) and slides along it, on the side
  the seed picks. Sites keep clear of bases (120 m), wells (50), nests (65), supply sites (40), outposts (62) and each other (90); the
  camps are drawn afterwards and keep 62 m from fields (the one change to existing camp placement; `fields: false` gives the old
  camps). Each field adds a level clearing (25 m + 18 m blend), so the zone stands on level ground. Types: each pair shares one,
  the centre's is random, distinct while there are enough. Towers are solid colliders and nav blockers, not structures.
- *Windows* (`systems/fields.js`, `WINDOWS`): as §8.2, with three differences. Fields start neutral and every field is claimable at the
  opening window. The opening window is announced from 1:30 (the map is large and
  fresh), field windows 30 s ahead. The next field is the one whose last window is oldest, then the one held longest (neutral
  first), then a seeded rank. Capture: a lone team that is not the holder builds the bar at 1/40, 1/28 or 1/22 per second; an
  opposing bar is undone first (1.5x as fast); the holder alone in the zone undoes the attackers' bar; an empty zone loses 1/120 per
  second; both teams in the zone freezes it. A contested window stays open up to 30 s past its end and closes as soon as the contest
  ends; progress is lost at the close. Window Intel: its team hears of a field window (not the opening one) 60 s ahead. A flip pays each capturer 120 credits and calls
  the system hook `onFieldFlip`. Fields are not yet reflected in anything except `match.fields.owned(team)` (the escalation system's
  leader check already reads it).
- *Bots* (`bot-fields.js`, `FIELD_AI` in `bots-roles-data.js`): from announcement, 40% of a team's free bots (25% for a window of a
  field the team already holds; roles weighted, at least 2) walk to the nearest announced or open field they are within 340 m of
  and hold a personal spot in the zone, spread by id. Bots on a hunt, camp party, guard, services trip, command, hurt or in the base
  defender role are not sent. The AI commander's planning is P3.6 (as-built note below).

**As built (P3.3, P3.4).** Outposts and the field bonuses work (the numbers are in `fields-data.js` OUTPOSTS, BONUSES, BULWARK, DOMINANCE).
- *Outposts* (`field-pads.js`, `systems/field-outposts.js`): `canPlace` asks the pad rule through `ctx.pads`. The holder builds a Sentry Turret, Bastion
  Cannon, Barrier Wall, Shield Pylon or Field Relay (the usual tech and flux rules) by clicking within 6 m of a pad, which snaps the building onto the pad
  centre; a pad takes one structure and a field one relay. Pads need no territory and do not count towards the team's relay limit; everything else
  inside a zone (plus 6 m) refuses buildings; a neutral or enemy field refuses everything, with its own message. The Vault Uplink waits for the vault
  (Phase 4). The relay is the ordinary Field Relay (`beacon`), so it is a spawn point and a redeploy target for the holder (reduce hook
  `spawnPoints`); a relay on a Forward field builds in 5 s. When a field flips from a team, all the structures on its pads collapse and the capturers take
  turns collecting the structure-kill credits. A relay's territory (42 m) still extends past the zone; only the zone itself is pads-only. The AI commander
  (`commander.js buildOutpost`) builds sentry, relay, cannon on the pads of the fields it holds once its opening has 8 steps done, with a 25 s pause
  between two builds on a field; bots spawn at the relay nearest their goal.
- *Bonuses* (`systems/dominance.js`): each type's bonus is weighted by the field's place in the team's held list (longest held first) at 100, 100, 80,
  60, 50 %. Flux +1.2/s, Forward respawn -2 s, Salvage kill-drop chance x1.15 and a Tier 2-3 cache at the capture, Hive alien XP x1.4, Uplink: the team
  sees 50 m around every held field (vision source) and power cooldowns x0.85. A majority (2 of 3, 3 of 5) adds one perk card to the commander's offers.
  *Not built:* the dominance share of the contribution score (§9; capture and defence points stand in for it).
  *Deep Scan module* (`systems/modules.js`): the team discovers every nest and sees every nest and loot crate on its minimap; its
  bots go 2.5 times farther for a crate.
- *Bulwark:* strongholds take 30% less damage; the reduction halves while the enemy holds a majority and is gone while it holds every field. The
  stronghold's hp is scaled by 0.75 (5500 to 4125): with its Bulwark it lasts about 7% longer than before, stripped 25% shorter (the §8.5
  figures 8000 and 6500 are for a different base hp). AI-only matches: seed 7 21.4 min, seed 11 24.4 min. With fields off there is no Bulwark and the old hp.
- *Dominance:* 1 point per held field per 10 s; every 30 points a supply cache (2 Tier 1-3 items, a normal crate anyone can take) drops on one of the
  team's held fields. A flip of a field held by the team ahead in dominance pays its capturers +60 credits and the capturing team +200 alien XP.
- *Client* (`client/src/systems/fields.js`): free and built pads, the placement ghost snapping onto pads, and bonus lines under the field list (what your
  held fields give, both Bulwarks, dominance and the next cache).

**As built (P3.6, the AI).** `shared/game/commander-fields.js` (numbers `fields-data.js` FIELD_PLAN and OUTPOSTS.ai); `commander.js` calls it from small
hooks (its own 2 s timer, one line in `giveOrders`, one in `buildOutpost`, `busy`).
- *Under the fog:* the AI knows the owners, held-since times, windows and their zone counts (everyone is told those) and, of the enemy near a field, only
  what its team saw (`intelOf`: soldiers seen in the last 15 s within 45 m, turrets remembered on the pads).
- *Scores:* a field is worth its type (flux 1, forward 0.85, uplink 0.7, salvage 0.6, hive 0.45), +0.4 for a first field, +0.8 when it gives a majority,
  +1.2 when it gives every field (the enemy's Bulwark), +0.5 when it breaks the enemy's majority, +0.3 for a bounty, less 0.0015 per m from the base and
  0.15 per remembered enemy soldier, 0.25 per remembered pad turret. A held field is defended: +0.7 when losing it costs the majority (again when it
  holds them all); quiet it scores half, threatened +0.15 per enemy seen near or standing in the zone.
- *Windows:* it plans for every announced or open window and, 100 s ahead, for the predicted next one (oldest last window, then held longest; on a
  tie the seed decides, so it waits for the announcement before committing). The best one is its op; a window scoring 0.9 or more takes the main
  wave (and keeps it down to 0.6, at most 45% of the time since the opening window, never in the Hive Surge). The wave moves to a staging point 38 m
  short of the field when the median free soldier needs that long to arrive 12 s before the opening (4.2 m/s), calls off the hunting and camp parties
  and starts no new ones, then attacks into the zone once it opens; there the AI marks enemies, strikes a clump of 2+ seen enemy soldiers (or a fresh
  enemy pad turret) and surges 2+ hurt holders. The chosen window's bot share grows by 20% (80% once a committed window is open), so most of the wave
  holds spread-out spots (`bot-fields.js`).
- *Field guard:* a held field with a pad structure that was hit in the last 10 s, or 2+ enemy soldiers seen at it, gets 2-3 free bots (within 420 m)
  that hold its zone until 20 s pass quietly (90 s at most).
- *Pads:* at most 6 live pad structures per team, 4 builds per field per hold (rebuilds count), 60 s after a loss, none while the field is under
  attack (a pad structure hit in the last 12 s, an enemy seen within 45 m in the last 12 s). Sim seeds 3 / 7 / 11 built 4-9 pad structures per team
  (the 22 seen before is gone).
- *Bots:* `FIELD_AI.maxDist` 400 (the centre field sits ~330 m from the bases, so bots healed at home were out of reach at 340); a bot that leaves a
  window hurt or for a services trip answers it again once healed (counted in the sim).
- *Sim* (`field AI` line): seeds 3 / 7 / 11 end at 22.5 / 21.7 / 28.4 min with 4 / 3 / 1 flips. Waves mostly arrive late: most bots are busy with
  raid defence, hunts, commands or the base-defender role when a window opens, which this package left as it was.

**As built (P3.5, the client look).** Presentation only; no rule or number changed. `client/src/fields-view.js` builds the towers procedurally in the prop-kit
style (merged vertex-coloured geometry, the shared surface material, no assets): *Forward* a stepped stone-and-timber watchtower with banners and a mast
flag, *Flux* a pale obelisk with glowing veins crowned by a ring and three spinning shards, *Salvage* a rust-red scrap hut with a crane boom and a lamp on
the hook, *Hive* a swollen chitin pod on creeping roots with three horns and glowing spores, *Uplink* a lattice mast with a slowly scanning dish and four
whip antennas. Each is two meshes per field (a shared stone body, and an accent mesh with its own material that carries the owner's colour; unowned
towers are pale and dim) plus the spinning part; pads are a matching low octagonal paving with a tinted ring. The capture bar also drives a glow: the accent
brightens, a halo and the plinth ring grow with the progress (in the capturing team's colour), and while both teams stand in the zone everything pulses
towards red. `fields-view-data.js` holds the look and icon tables (one inline-SVG / Path2D icon per type, used in the window list, the banners and on the
minimap hexagons) and the pure banner logic. Announcements are a stack of at most 3 banners at the top centre (warning 30 s ahead, open, captured, lost,
taken by the enemy, contested) built from the `fld` messages; the server's field `alert` text now carries `b: 1` and the client shows no toast or alarm
for it (older text path unchanged for every other alert). Six procedural cues (`field.warn`, `field.open`, `field.tick` as your capture starts within
12 m of the zone, `field.captured`, `field.lost`, `field.contested`; sfx-data.js CUES) follow the effects slider. In the commander view the window list sits
on the right under the perk bar, clear of the Modules panel; on phone-sized screens it loses its bonus lines (they stay in the desktop list).

### 8.7 Lane maps and the Breach Ram

The arena is no longer open grassland with rolling hills: a procedural **lane network** decides where armies can walk, so where
a commander builds its defence matters.

- **Keeps.** Each stronghold sits in a level **keep** (a bowl of about 64 m radius) ringed by cliffs. A keep opens only
  through its **two access gates**: narrow passes (about 26 m wide) that are the only way in or out. Everything a commander
  builds stands in its keep or along its lanes.
- **Lanes.** From each gate a lane winds through a **field clearing** (a Control Field: one in each lane), past a bend and
  into **The Confluence**, the large central hub where all four lanes merge. The centre Control Field stands in the hub, off
  its middle (the Broodmother's lair holds the middle). Lane maps always have 5 fields: centre, a flank pair and a home pair.
- **Pockets.** Three or four side clearings open off each lane; wells, nests, abandoned outposts and Brood camps sit in them and
  along the lanes. Spacing rules are a little looser than on the open map (the cliffs already part things); a placer that finds
  nothing valid near its layout point tries points along the lanes before giving up.
- **Highland.** Everything else is highland behind cliffs that nothing can climb: soldiers, bots, aliens, pets and workers stop
  at the cliff foot, the nav grid treats the highland as closed, and the server refuses a person's movement report that climbs it.
  Anything that would spawn or aim up there (raids from the arena edge, AI search, scout and rally points, beacon spots) is
  pulled down onto the nearest lane.
- **Procedural, fair.** The gate angles, the field clearings, bends, lane widths, pockets and the cliff noise come from the seed;
  team 1's half is team 0's reflected through the centre, so both sides get the same network. Lane names come from data
  (Cinder, Thorn, Gale and Frost Pass). Matches can still be played on the open map (`settings.lanes = false`).

**The Breach Ram** is a two-handed melee siege weapon (Siege Foundry, 180 credits). It reaches about 3.4 m, swings every 2.4 s
and deals ×6.5 against structures: roughly twice the Siege Launcher's sustained damage on a wall, but only from point blank, so
its carrier has to fight its way up to a gate. Against soldiers and creatures it is weak (no multiplier). Its own action,
**Breaching Blow** (structures only, ×2.5 damage, 12 s cooldown), is the burst that cracks a gate wall. A carrier keeps a pistol
for anything that is not a structure.

**AI.** The AI commander walls each access gate (a line of walls across the pass with a gap in the middle for its own soldiers)
and may set sentries and cannons just behind the gates. Some sappers and breachers buy the Breach Ram once the Siege Foundry is
up (a share by style, from data); a ram carrier prefers enemy structures, walls most of all, switches to its pistol for
anything else, and uses the Breaching Blow when a structure is in reach.

**As built.** `shared/game/lanes.js` draws the network from the seed (`generateLanes`) and holds its signed-distance shape (cliff
relief, `walkable`, `snap`); `lanes-data.js` holds every number. `terrain.js` adds the relief; `physics.js` `cliffStop` stops a
body at the foot; `nav.js` closes the highland; the placers (wells, nests, outposts, fields, camps, supply sites, seams) keep to
the lanes. The `lanes` match system (`systems/lanes.js`) checks people's movement reports and gives `match.lanes` (gates, hub,
stats). The ram is `WEAPONS.ram` (data.js) and `WEAPON_COMBAT.ram`; the Breaching Blow is `melee.breach` (melee-data.js,
systems/melee.js). Tests: `tests/lanes.test.js`, `tests/breach-ram.test.js`; `npm run sim` prints a lanes line (gate walls,
refused climbs, ram carriers, ram and launcher structure damage, Breaching Blows).

### 8.8 The Braid: the second map (owner request 2026-12-29)

Match setting `map: 'braid'` (solo: **Map** on the Play page; online: the create form; `?map=braid`). The default stays the map of
§8.7, now called **The Passes**. Terrain, cliffs, nav, the ram and the gate walls work as there; the shape is different.

- **Two strands** leave each keep through two front gates, cross at that side's **near knot**, cross again at **the Crown** (the
  Tyrant's lair and the centre field), then at the enemy's near knot. The highland between them leaves closed "eyes".
- **Two back roads**, long and narrow, run round the outside into a **postern**, a rear gate behind each stronghold. They skip
  all three crossings.
- **Rungs** lead from the middle of each back road down to the strands either side of the Crown.
- **Fields:** the centre in the Crown, one on each near knot, one in the middle of each back road.

**What it asks of a commander.** A fort on the near knot's pads sits across both strands, so it does the work of two gate walls,
but a back road goes round it. There are four keep gates to wall instead of two. A relay on a back road's field is a forward
spawn (and assault point) on the way to the enemy's rear.

**AI.** Walls go across all four gates (a narrow gate's walls close in). Every third wave or assault against the enemy
stronghold, after 7:00, gathers on a back road past its middle and goes in through the postern, the two roads taking turns
(`BRAID.backAttack`). Fields, outposts and relays are planned as on any lane map.

**As built.** Data: `BRAID` in `lanes-data.js`; generator `generateBraid` in `lanes.js` (same output as the Passes' generator, plus
its own nest, outpost and supply sites). Tests: `tests/braid.test.js`. **Not measured:** people playing it. In AI matches the back
road attacks often break up before they reach the postern.

## 9. End of match

**Contribution score** decides the draft order. Points for: damage to players and structures, kills and assists,
field captures and window defence, alien kills, healing and repair, items banked for teammates. The commander scores
for buildings completed, perk picks and team success (scaled so commanders land in the middle of the order).

**As built** (`draft-data.js`): the score counts damage, kills, assists, items banked, field captures (60 each), window
defence (30: the field's holder when the window opened still holds it at the close, and the soldier stood in the zone
against an attacker), alien kills (2 per point of the alien's XP value), healing team mates (0.1 per hp) and repairing or
building (0.05 per hp). Commanders score the team median plus buildings; perk picks and team success are not counted.

**Winners**
- Keep all brought gear and everything banked.
- **Draft:** in contribution order, each human winner picks **one** item from the pool. 20 s per pick (auto-picks
  the highest gear rating). The pool is:
  - every *found* item not banked, from both teams;
  - every *brought* item of the losing team that was not banked.
- Items no one picks are destroyed.

**Losers**
- Keep everything banked.
- Lose all brought items not banked.

**Everyone online, win or lose**
- Earns catalysts from feats (§11).
- Bots take no draft picks.

## 10. Solo play and the Sandbox Armory

- Solo matches never grant or remove permanent items, and never give catalysts.
- Solo uses the **Sandbox Armory**: choose a budget, then equip **any catalog item at any tier with chosen traits**.
  It's practice mode and a theorycrafting tool: you can try a build before investing in it online.
- Loot, banking, the draft and the Vault all still work inside a solo match, so it plays the same. The end screen
  states that nothing carries over.
- Reason: solo runs in the browser, so results can't be trusted. Keeping solo reward-free removes any incentive to
  cheat it.

## 11. Between matches: catalysts and merging

### 11.1 Catalysts

Feats in online matches give catalysts. Each catalyst belongs to a trait family.

| Catalyst | Example feats |
|---|---|
| Assault | 10 player kills; 3 kills without dying |
| Breach | 2000 structure damage; destroy 3 turrets |
| Precision | 5 headshot kills; a rail kill beyond 150 m |
| Bulwark | Survive 500 damage in one life; win a field window as the holder |
| Support | Heal 1000; repair 3000 |
| Hunter | Kill 3 Broodmothers; kill blow on the Hive Tyrant |
| Field | 2 captures; hold a zone alone for 20 s of a window |
| Mobility | Bank 3 items; recover a dropped backpack |
| Command | Commander feats: win as commander; win with fewer than 10 buildings; reach alien level 8 |

- A player earns at most 3 catalysts per match, plus 1 for winning.
- Command catalysts can be used on any family, but only for commander modules.

### 11.2 Workshop actions

| Action | Cost | Result |
|---|---|---|
| **Merge** | 2 copies of the same base item and tier + catalysts (1 at T1→2 up to 4 at T4→5) | One item a tier higher. Each trait keeps the better roll of the two; if the new tier has a free trait slot, a random trait is added. If there are more traits than slots, the player chooses which to keep. |
| **Fuse** | Sacrifice an item + 2 catalysts of the trait's family | Move one trait from the sacrificed item to another item with a free slot. Only traits that item's base allows. |
| **Reroll** | 1 catalyst of the trait's family | Reroll that trait's value. |
| **Salvage** | An item | Breaks it into 1 catalyst of a random family it had (Tier 3+ only) |

- **As built (P6.2):** merge keeps the better roll of a trait both copies have and carries over a trait only one copy has; its
  catalysts are of a family the player names among the items' traits, else the family with the most traits. A reroll is a fresh roll
  and can come out lower. Salvage never picks a family already at the cap. Command catalysts make up any shortfall, but only on
  commander modules.
- Stash limit: 60 items, 99 of each catalyst.
- Merge is the main upgrade path, in the style of merge games: duplicates are always useful.

### 11.4 Cosmetics earned by feats (built)

Signed-in players keep a lifetime count of each feat (§11.1), added with the match result in online matches. Totals unlock
cosmetics (`shared/game/cosmetics-data.js`): an **emblem** per feat family (3 feats of that family; Command 2), **markings**
(3, 15 and 40 feats; Tyrant Claws for the Tyrant Slayer feat) and **hardware finishes** (25, 60 and 120 feats).

Rules that keep them out of play: they are paint in the armour material, so no geometry, hitbox or outline changes; faction
plate and glow, gear tier trim and the profession item on the back are left alone; nothing in the simulation reads them;
bots wear none, so a cosmetic always means a person earned it. They fit every family and body because markings are laid out
along the skeleton's limbs and the emblem is projected onto whatever chest and shoulder plate is worn
(`client/src/cosmetic-paint.js`). Decoys (§17.27) copy them.

## 12. Implementation plan

Each phase is playable and shippable on its own.

1. **Items in a match.** Item catalog and rolls (`shared/game/items.js`), slots, pack and equipping, loot pickups
   and crates, backpack drops, trait effects in damage and movement, commander modules. In solo, everything comes from
   the Sandbox Armory. Bots equip and pick up gear.
2. **Aliens and perks.** Vey types and AI, nests and regrowth, alien XP, perk cards and the commander picker,
   escalation replacing overtime, Hive Tyrant.
3. **Control Fields.** Fields, windows, capture, outposts, field types, Bulwark, dominance and caches. AI commander
   times attacks to windows.
4. **Vault Uplink.** Building, banking and withdrawing, capacity, spill on destruction.
5. **Accounts and persistence.** Accounts (username + password hashed with scrypt from `node:crypto`; session
   tokens), stash in SQLite (`node:sqlite`, available in Node 22), multiple online matches with settings and a match
   browser, pre-deploy screen with the budget, end-of-match draft, loss of brought gear, reconnect grace.
6. **Workshop.** Catalysts from feats, merge, fuse, reroll, salvage, the stash screen in the menu.

## 13. Server and protocol changes

- **Multiple matches.** (As built in P5.2 below.) The server holds a list of `Match` objects, each with its settings. Joining names a match;
  an empty match closes after 60 s.
- **Match code stays storage-free.** `Match` gets the joining player's equipped items in the join message (the server
  loads them from the stash and checks the budget) and reports the result through a callback:
  `onEnd({ winners, kept, lost, banked, draftPool, feats })`. The server writes it to the database. Solo has no such
  callback, so nothing can persist.
- **New client messages:** `pickup`, `drop`, `equip`, `bank`, `withdraw`, `program`, `perk`, `draft`.
- **New server messages:** `loot` (crate added or removed), `inv` (your inventory), `vault`, `xp`, `perks` (cards
  offered), `field` (state and window timers), `alien` (aliens go into snapshots like players), `draft`.
- **Snapshots** add aliens, field state and the Vault contents. Aliens use the same interpolation as players.

**As built (P5.1, accounts and storage).** Storage is a thin async interface in `server/storage/` with two drivers over
one SQLite dialect: Turso (libSQL, `@libsql/client`) in production and a local SQLite file (`node:sqlite`) for
development and tests; the choice and credentials come only from `STARFALL_DB_URL` / `STARFALL_DB_TOKEN`. With no
database configured the server runs guest-only and solo play never touches storage. Accounts use scrypt passwords and
hashed, expiring session tokens; the stash holds items as validated JSON rows (60 per account, a unique uid each) and
catalysts per family (99 cap). The stash is read-only over HTTP; only server code writes it. `join` may carry a session
token to bind a connection to an account; guests are still allowed. Multiple matches, the budget check, `onEnd`
persistence and the draft are later packages (P5.2 and P5.3). See `docs/ARCHITECTURE.md` for the API table.

**As built (P5.2, multiple matches and settings).** `server/lobby.js` holds every Match; `server/lobby-data.js` has the
allowed settings and caps. Settings are the §5 table (budget Fresh/Skirmish/Veteran/Unlimited, team size 2-10, bot skill
Recruit 0.25 / Veteran 0.5 / Elite 0.8, fields 3 or 5, alien pressure) plus economy and construction, validated field by
field (unknown values are refused, never changed) and passed into `Match` (`soldiers`, `skill`, `settings.gearBudget`,
`fields`, `pressure`, `economy`, `construction`). Created matches default to Skirmish; the default public match (what the
one-click `?online` flow joins, never closed, restarted on a new seed after each game) keeps the server's own settings
(Fresh budget, the seed picks the fields) so nothing changes for people who just press play. A server holds `MAX_MATCHES`
(default 4); a create past it is answered `busy`, and one address or account may have one created match at a time.
Created matches are closed 60 s after the last person leaves (that is also the reconnect grace) and 30 s after the
end screen; a match with nobody connected does not tick. Seats: each team takes at most `size` human soldiers, a full
team sends the player to the other, both full is `full`; commanders are extra. One scheduler pass ticks every occupied
match once, most-owed first, within a 40 ms budget; a match that does not fit owes its tick to the next pass (debt capped
at 3), so load slows matches evenly. Measured headless on the dev box: one 5v5 match 2.1 ms per pass, four matches 8 ms
(p95 21 ms), over 9000 ticks, so the default of 4 leaves most of the 50 ms period free. No module-level state leaks
between matches (`tests/lobby.test.js` runs two matches interleaved and solo and compares them). The brought-gear check,
`onEnd` persistence and the draft are still P5.3; the lobby screen is P5.4.

**As built (P5.3, outcomes and the draft).** Brought gear, the end-of-match result and the draft are `shared/game/systems/draft.js`
(numbers in `draft-data.js`) plus `server/outcome.js`; the Match still knows nothing about accounts. A `join` may carry stash item
ids; the server checks them against the stash and the budget (soldier gear and modules each against the full budget) and an
in-memory lock so one item is in one running match, and the stash is only changed when the match is over. At the end each brought item is
kept (carried by its owner on the winning team), banked (kept always), lost (to the pool when carried on the losing team; dropped
or taken items are loot), forfeit (the owner left) or spent (a used-up utility). Winners draft one item each in contribution order
(§9), 20 s per turn, the best item on a timeout or for a leaver. Bots and the AI
commander draft too, in contribution order together with the people (owner decision 2026-12-11: a player who is out-contributed
by a bot loses that pick, so outplaying the bots matters, and an AI-only `npm run sim` runs the whole flow); their picks are
never stored. `DRAFT.botsLast` in `shared/game/draft-data.js` switches back to bots-after-people. Results are written once per match and account in one transaction; guests and solo keep nothing;
leaving early forfeits brought gear at the end of the match (or when it closes unfinished), a server restart loses nothing.

## 14. Balance targets and risks

- **Power gap:** a full Unlimited loadout should be about +25% effective strength over a Fresh soldier, not more.
  Skill and the base should still decide most fights.
- **Snowballing** is the main risk, with gear, alien levels, fields and a strong base all compounding. Counters:
  budget caps, catch-up XP, alien raids on the field leader, field bounties, diminishing field bonuses, and a single
  draft pick per winner.
- **Match length:** target 20–30 minutes. Escalation ends any match by about 30 minutes.
- **Grief and exploits:** leaving counts as a loss; draft picks only for players present at the end; item rolls only
  on the server; one account per seat; no trading between players in this version.
- **New players:** Fresh matches, a free Tier 1 starter kit (one armor, one implant, one mod) and losing only what you
  bring keep the downside small.

## 16. Combat

**The current rules are in §16.9 (owner decision 2026-12-23): everyone fights in first person and aims; tab-target combat is gone.** §16.1 to
§16.3 and §16.8 describe the model it replaced and are kept as history; the action bar (§16.4), perks (§16.5) and pacing goals (§16.7) still hold.

Decided 2026-12-05 by the owner: soldiers fight like a classic tab-target online RPG, not a shooter. You pick a target,
your weapon auto-attacks it, and you play through positioning, target choice and an action bar. The commander layer,
gear, programs, aliens and fields are unchanged; they now feed this model. Inspired by classic MMOs, with Starfall's own
names and numbers.

### 16.1 Movement, camera and targeting

The owner wants movement and camera control to strongly resemble Anarchy Online's (the feel, not its names or art):
a third-person character you steer with the keyboard and the mouse, mouse-look on the right button, and strafing while
it's held. Confirmed from sources: Tab cycles nearest enemies, Ctrl+Tab nearest friendlies, F1 targets yourself, F2–F6
your teammates; combat is tab-target auto-attack; the camera is a free third person with an optional first person; a
clicked target shows its name and a health bar. The mouse and movement details below follow the owner's description and
the standard MMO scheme of that era; they are Starfall's choices and stay rebindable. A reference study of the original's controls and HUD
(sources cited, feel only) is in `docs/reference/movement-camera-combat.md`: it confirms A/D turn in place, Z/C strafe,
Q toggles combat, right-button steering and left-button orbit.

**Mouse**
- **Hold right mouse button: mouse-look.** The cursor hides; moving the mouse turns the camera *and* the character
  (the character always faces where the camera looks). Releasing it brings the cursor back where it was.
- **While right mouse is held, A/D strafe** (instead of turning), and W/S move along the camera's facing.
- **Hold left mouse button: orbit the camera** around the character without turning them (look around, then let go).
- **Both buttons held: run forward** in the camera's direction (steer with the mouse).
- **Left click** on a character, alien or building: aim at it; double-click: engage it; clicking empty ground clears the
  aim (§16.8).
- **Mouse wheel:** zoom from first person (fully in) to a far third-person view; the camera pulls in when a wall is
  behind the character so it never clips.

**Keyboard**
- **W/S** forward/back; **A/D** turn (strafe while the right button is held); **Z/C** always strafe left/right.
- **Space** jump; **Shift** sprints (hold, or toggle in the key options; N.7: a stamina meter limits it, see §16.1a); **Y** autorun (any move key stops it).
- **Tab / Shift+Tab** cycle nearest enemies; **Ctrl+Tab** nearest friendlies; **F1** self; **F2–F6** squad; **Esc**
  clears the aim. These set the aim, never the fighting target (§16.8).
- **Q** engages, switches or leaves combat (§16.8; also double-clicking a target engages it); **U** toggles chain combat.
- **Action keys: 1–9 plus R, F, V, B and G.** Each is a slot you fill with any action (weapon special, program,
  utility, perk action, gear-granted action, reload, grenade, ...) or a usable item, by dragging it onto the slot or
  from the action list; the bar shows the bound key on each slot. Every binding is remappable in a key-binding
  screen, and layouts are saved per player and per role style (soldier loadouts differ).
- **E** is the interaction key: pick up loot, open a crate, use the Vault, revive, and other context actions on whatever
  you face or target (it replaces F for pickup; programs move to the action bar).
- **H** resets the camera behind the character; zooming fully in with the wheel is first person.

**Stamina and sprint (N.7, §16.1a).** Two gears only: the base jog (8.5 m/s, free) and the sprint (13 m/s, hold Shift). The
sprint drains a stamina meter of 100 points at 20/s while you are moving; the meter refills at 12/s (20/s standing still)
after a 1 s delay since the last sprint; a sprint cannot start below 15% and ends by itself at 0 (so it never stutters).
Aegis drains 20% slower, Deadeye refills 50% faster standing still, Kestrel drains 15% slower (`stamina-data.js`). The match is
authoritative: people report `sp: 1` in their movement message, the match steps the same pure function (`shared/game/stamina.js`)
and limits the speed to the gear it honours; the client predicts with that function too. Bots obey the same meter (they
start a sprint with at least 55% and drop to a jog under 12%). Pets and aliens have no meter. The moving-target DEF bonus
follows the real speed (`COMBAT.moveDefFrom` 3.1 m/s, 0.9 DEF per m/s, at most 6): a jogger gets about 4.9 DEF, a sprinter the
full 6, a soldier standing still none, so sprinting past a fight is slightly harder to hit but has no special rule.

**Character motion feel:** turn rate on A/D about 180°/s; strafing and backpedalling slower than running forward;
two gears (a free jog and a stamina-limited sprint, §16.1a); smooth acceleration, readable run/walk/strafe/backpedal/jump animations with the upper body
facing the target in combat. The visual phase studies reference footage for timing and the camera's distance and
height, without copying assets.

**Animation rules (M.3):** other players and bots are drawn from snapshots stamped with the server's time, so their gait
is as steady as one's own. The legs are drawn for a visual velocity that eases down at 14 m/s^2 (a stop takes steps and
leans back) while the shared physics is untouched; standing turns are made in pivot steps; the weapon is held in the
right hand and follows the aim pitch, the other arm swings freely. These are visual only: no rule depends on them.

**Fluid movement (2026-12-28).** Speeds, stamina and jump height are untouched. A foot on the ground stays on its spot (`foot-plant.js`); one that is left
behind by a start or a change of direction steps after the body; a standing soldier shuffles one foot at a time. The strides swing round to travel the hips
do not face. A landing on the run goes straight back into the stride. In first person the eye and the weapon carry the stride, the landing, the strafe and
the sprint (`view-feel.js`, player setting Camera motion: Full, Reduced, Off). None of it may turn the view's direction, because that is the aim. A jump
pressed 0.13 s before landing or 0.1 s after running off an edge counts (`jump-assist.js`); bots press on the right frame and need no help.

**Targeting**
- A **target frame** shows name, faction, hp, gear rating or alien type, distance, and whether you have range and line
  of sight; the target in the world gets a ring and a framed plate (name, hp numbers, a chevron; white for the aim, red for the
  fighting target; a badge on it says whether the equipped weapon is in range and has sight) while every visible character carries a thin persistent health bar (client/src/hpbars.js). A team
  window lists the teammates and aims one on click. Friendly targets work for heals and buffs.
- The server owns the target: the client asks (`target`), the match validates (exists, visible to you, not cloaked
  beyond reveal range) and every attack re-checks range and line of sight.

### 16.2 Auto-attack

- **Q** (or double-clicking a target) engages it as your fighting target (§16.8 has the full Q table; the old toggle and
  the persist / auto-target options of §17.3 are replaced). While engaged, your held weapon attacks the fighting target
  every *attack interval* if it is in range and line of sight; it pauses (without leaving combat) when either fails.
- Moving is allowed. Facing doesn't matter for ranged weapons; it does for the few melee-range actions.
- Weapons keep their roles and tech gates (Armory, Nanotech Lab, Siege Foundry). Each weapon has: attack interval,
  damage range (min–max), range, base attack rating (AR), structure multiplier, ammo and reload (reload is downtime
  in the rhythm, done automatically when empty or with R). The Nano Mender auto-heals a friendly target.
- Reload happens automatically when a magazine empties; a manual Reload action can be bound to a slot.
- Projectile weapons (Siege Launcher, grenades) roll like any other attack; their splash then hits around the target.

### 16.3 Hit resolution (stat rolls, no aim)

For an attack by A on target T:
- **Hit chance** = clamp(base + (AR(A) − DEF(T)) × k, 5%, 95%). AR = weapon AR × gear/perk/stat multipliers.
  DEF = armor and gear defense + movement bonus (a target running fast is harder to hit) + cover (a structure between
  you and the target partially blocking the line) − size (Graven are easier to hit, Kestrel harder).
- **Crit chance** from gear/perks (default 5%), crit damage ×1.5 (Precision traits raise both).
- **Damage** = roll in the weapon's range × damage multipliers (existing `dmgPlayers`, `dmgStructures`, `dmgTaken`,
  alien damage) × the target's mitigation.
- **Structures** are never missed (they're buildings); weapon structure multipliers and shields still apply.
- Turrets use the same rolls against their targets.
- Every resolved attack sends one small event to the players involved (`hit`: miss / hit / crit, amount) for floating
  combat text and the log.

The existing stats map over: `fireRate` → attack speed, `spread` → AR bonus (lower spread = higher AR), `magazine` and
`reload` as before, `dmg*`, `maxHp`, `regen`, `heal` unchanged.

### 16.4 The action bar

Action slots **1–9** and **R, F, V, B, G** (and clicks) fire actions (§16.1). One **global cooldown** (1.5 s since B.3) between most actions, plus each action's own
cooldown; some have a short cast (interrupted by taking a big hit or moving, as stated per action). Actions use the
current target unless they're self or ground actions. Four sources fill the bar:

1. **Weapon specials:** 2–3 per weapon type, available while that weapon is held. Examples: Carbine *Burst Volley*
   (three quick rolls) and *Suppress* (target −AR for 6 s); Scattergun *Point Blank* (huge damage under 8 m) and
   *Concussive Blast* (knock-back); Rail Lance *Aimed Shot* (2 s cast, high crit) and *Overload* (ignores some DEF);
   Siege Launcher *Demolition Round* (×2 vs structures) and *Shrapnel* (splash slow); Pulse Pistol *Quick Draw*;
   Nano Mender *Surge Heal*; Frag Grenade becomes a ground/target action.
2. **Programs and utilities** (§3.6) become actions: Phase Cloak, Blink (toward the target or forward), Bastion Wall,
   Pulse Scan, Turret Jack (target a turret), Overdrive, Field Beacon; Stim, Proximity Mine, Decoy, Target Flare,
   Repair Kit (target a structure).
3. **Personal perk actions** (§16.5).
4. **Gear-granted actions:** some items grant an action or modify one (weapon mods now modify specials: Burst Converter
   improves Burst Volley, Overcharge improves Aimed Shot, Cluster Warhead adds bomblets to Demolition Round...).

### 16.5 Personal perks: roguelike draft (per match)

Owner decision 2026-12-20, replacing the fixed four-line perk tree. **Built in Track R** (`docs/ROADMAP.md`):
`shared/game/personal-perks-data.js` (57 cards), `systems/personal-perks.js`, `bot-perks.js`, `client/src/pperks-panel.js`.
Separate from the commander's team perk cards (§7.3). As built, the XP per source is about twice the old values
(R.4) so the 20-level curve below is reached; pure pet cards need a pet profession.

**Levels.** Each soldier earns personal XP in the match from kills, assists, damage to structures, healing and repair,
revives and alien kills (the XP sources are unchanged). Levels come quickly: 20 levels, 100 XP to the first (about one
kill), each level about 6% more than the one before. An active soldier ends a match around level 17–18, so 16–17
picks. Soldiers below their team's average level get +30% XP (catch-up, as in §7.3). Nothing persists beyond the match;
death and respawn keep everything.

**Draft.** Every level offers **3 cards**; the soldier takes one. Each card gives about a third of an old rank's power
(a common card is about +3–5%), so the larger number of picks doesn't inflate power.

- **No forced auto-pick for humans.** Offers queue: a level gained mid-fight waits until the player opens the picker
  (K, or click the XP-bar pip; keys 1/2/3 pick). The picker opens by itself on the respawn screen while offers are
  waiting. Bots pick at once.
- **Rerolls.** One reroll token every 5 levels; unspent tokens carry over. A reroll replaces all 3 cards.
- **Deterministic.** Offers come from `mulberry32(match seed, soldier, level, rerolls)` in shared code: reproducible in
  tests, and reconnecting does not reroll.

**Three slots, built on purpose,** so the obvious build and the unusual one are both always on offer:

| Slot | Draws from | Purpose |
|---|---|---|
| Role | Cards tagged with the soldier's profession role (§17.1: tank, healer, support, damage, pet) | The obvious path: an Aegis keeps seeing defence and threat, a Lifewright healing and revives |
| Deepen | Weighted toward tags the soldier already owns, including combo cards whose requirements are now met | Builds come together |
| Wild | The whole pool, biased toward keystones and off-role themes | Unique and hybrid builds start here |

No card repeats within an offer. Cards at their stack limit, excluded cards and combo cards with unmet requirements are
left out. If a slot's pool is empty it draws from the wild pool.

**Card kinds.** Profession roles replace the old line names as the role tags.

| Kind | Rarity | What it is | Examples (original names) |
|---|---|---|---|
| Role | common | Tagged with one role; stackable passives and the perk actions | tank: +2 defence, *Bulwark Stance*, *Taunt*; healer: +4% healing, *Triage Field*, *Revive Pulse*; support: *Mark Target*, aura speed; damage: +3% AR, *Called Shot*; pet: pet health and damage |
| Theme | common or rare | Cross-role tags: siege, crit, mobility, sustain, melee, ranged, alien-hunter | siege: +4% structure damage, *Charge Placement*, *Overpressure*; alien-hunter: +6% damage to aliens |
| Combo | rare | Needs tags already owned; pays off a direction | (healer 2) *Triage Field* also clears slows; (siege 2, mobility 1) a structure kill gives a 4 s sprint |
| Keystone | keystone | Bends a rule, with a real cost. **Hard cap: 3 per soldier**, and some exclude each other | *Leech Rounds* (5% of damage dealt heals you; healing received halved); *Field Engineer* (your heals repair structures at 2x); *Overflow* (overhealing becomes a decaying shield); *Bonded* (your pet gets 50% of your perk stat bonuses); *Momentum* (kills within 6 s stack +4% speed and fire rate, up to 5; −10 max health); *Rooted* (still for 2 s: +4 defence, +10% AR; moving costs 5% speed); *Echo* (25% chance an action skips its cooldown; cooldowns +15%) |

Action mods are combo or keystone cards that change a profession action the soldier has (for example, *Execute* resets
on a kill). Once a soldier holds 3 keystones, no more are offered. Keystone weight in the wild slot rises with level:
none before level 3, about 10% by level 6, about 20% by level 12. The starting pool is about 45–60 cards (about 25 role,
15 theme, 8 combo, 8 keystone). The eight existing perk actions become cards: *Charge Placement* and *Overpressure*
(siege), *Called Shot* (damage), *Mark Target* (support), *Triage Field* and *Revive Pulse* (healer), *Bulwark Stance*
and *Taunt* (tank).

**Effects are data.** A card is a record in `personal-perks-data.js`: `{ id, name, desc, rarity, tags, stats?, attack?,
action?, triggers?, requires?, excludes?, maxStacks? }`. `stats` and `attack` use the existing `playerStats` and
`modifyAttack` vocabulary; `triggers` is a short list of named effect kinds (on kill, on heal, standing still, and so
on), each handled once in the system, with every number in data.

**Bots.** Bots score each card by role affinity (profession and `bot.style`), synergy with tags they own, a per-card
AI weight (keystones carry one), and a small seeded noise term, so bot builds vary too; they reroll when the best card
scores low. Every perk action has a use rule in `bots.js`. `npm run sim` reports levels, each soldier's top tags,
keystones taken and a build-diversity figure (distinct tag signatures per team). Acceptance: across 20 seeds every
card is picked at least once and no keystone shows up in more than 40% of builds.

**Wire.** `{ t: 'pperk', pick: 0..2 }` and `{ t: 'pperkReroll' }` from the soldier; `{ t: 'pperks', level, xp, next,
owned, offer, queued, rerolls }` to that soldier on a level-up, pick or reroll (XP at most once a second, as now).
`match.pperks` keeps `level`, `xp`, `next`, `owned`, `has`, `actions`, `addXp` and `score`; `rank(p, line)` becomes
`tags(p, tag)` and `buy` becomes `pick(p, index)` plus `reroll(p)`.

### 16.6 What goes away

The first-person shooter path: client-side aiming, the `fire` message with shot directions, spread cones, recoil,
client hit prediction and tracers from the camera. The view model stays only as an optional first-person camera.

### 16.7 Pacing and skill vs numbers (B.3, owner note 2026-12-06)

The owner found combat too fast ("numbers always win in small skirmishes") and movement too quick. Targets: a 1v1 between
equals with starting weapons lasts 20 to 30 s; equals stay near 50%; two naive soldiers clearly beat one; a soldier playing
well can beat two careless ones in a meaningful share of fights. Measured with `tools/duel.mjs` (headless, fixed seeds, a
mirrored arena with two pillars and a knee-high barricade per side; "naive" = the real bots, "optimal" = a small script in
the tool that uses only legal actions: cover, line of sight to fight one at a time, moving only while not firing, focus fire,
timed profession and weapon actions). `tests/duel-balance.test.js` is its fast version.

**What changed (data, plus one small rule).** The combat clock is 1.5x slower: every `WEAPON_COMBAT` interval and every
`WEAPONS` reload x1.5, ranged settle times x1.5 (default 0.9 s, pistol 0.5, scattergun 0.6, rail and launcher 1.5), the
global cooldown 1 s to 1.5 s; melee a little more (Arc Blade 0.55 s to 1.6 s, Breaker 1.5 s to 4.2 s: they have no reload or
settle). Soldier health x1.6 (Terran 160, Graven 225, Lumen 145 with 6 hp/s regeneration, Kestrel 135; Aegis +55 hp,
Lifewright and Beastcaller +16), so a soldier-vs-soldier fight lasts about 2.4x longer; `COMBAT.pvpDamage` is unchanged.
Aliens are not rescaled: soldiers hurt them 1.5x slower and they hurt soldiers 1.6x slower, so PvE slows by the same ~1.5x.
Movement -12.5% for every race (walk 8 to 7 m/s, sprint 16 to 14; N.7 later replaced these with a 8.5 m/s jog and a stamina-limited 13 m/s sprint, the server's sanity limit 18 to 16); the moving-DEF curve
follows (`moveDefFrom` 3.1 m/s, `moveDefPer` 0.9) so the same share of top speed gives the same DEF. Cover matters more
(`coverDef` 4 to 12). The Lifewright was out-healing any single attacker (Renewal alone 12 hp/s): Mending Touch 40-55 hp on a
20 s cooldown, Renewal 4 hp / 1.5 s on a 24 s cooldown. The Nano Mender heals and repairs per attack as before (its slower
interval keeps healing in step with damage; repair per attack x1.5 so construction is not slowed). Commander powers scale
with health (Orbital Lance 225 to soldiers, Nano Surge heals 160). Kills are ~30% rarer, so `killFlux` 13, `killCredits` 65,
`assistCredits` 26. Stronghold auto-heal is a share of max hp and needs no change.

**Outnumbered (the one rule change, `COMBAT.outnumbered`).** In a tab-target game damage does not depend on how many people
shoot at you, so two equal soldiers always deal twice the damage of one and the lone soldier needs a 2:1 hit exchange to win;
data alone (cover, settle, moving DEF) only reached ~1.5:1 for the scripted player. A soldier that several enemy soldiers
are auto-attacking now gets +10 DEF per attacker beyond the first (at most two): each of the pair hits 20% less often. Two
still beat one whenever both sides play alike (100% below); good positioning and timing can now turn it.

| Measured (40 seeds, `node tools/duel.mjs`) | before | after |
|---|---|---|
| 1v1 equals, fight time pistol / carbine / scatter / rail / Arc Blade (s, mean) | 10.0 / 7.0 / 8.7 / 8.0 / 5.4 | 25.8 / 27.0 / 21.1 / 28.7 / 20.4 |
| 1v1 equals, side 0 wins (pistol / carbine) | 43% / 53% | 55% / 55% |
| 2v1 all naive, the pair wins (pistol / carbine Ravager) | 100% / 100% | 100% / 100% |
| 1v2 scripted vs naive pair, same kit: pistol Ravager / carbine Ravager / rail Deadeye | 3% / 0% / - | 23% / 38% / 80% |
| AI-only `npm run sim` seed 7 / 11: match length, soldier kills per minute | 28.5 / 26.4 min, 7.5 / 6.4 | 26.6 / 26.3 min, 5.3 / 4.0 |

Known gaps: equal 2v1s never go to the lone soldier (a 25 s fight averages out luck; only skill turns it). Race balance is
off in duels (a Graven beats a Kestrel with pistols 83%; a Graven beats a Lumen with carbines 85%): Kestrel's speed does not
help a stand-up fight. The 1v2 script loses with the Arc Blade (it cannot use cover while it must stand next to its target)
and draws a lot as an Aegis or Lifewright (naive Lifewright bots back off out of their range band and then cannot fire while
moving: a bot behaviour for N.2b kiting).

### 16.8 Aim target and fighting target (owner note 2026-12-06; built in C.2; supersedes the Q and persist/auto rules in 16.2 and 17.3)

Two target slots. **Aim target:** what Tab, clicks and the target frame select; abilities act on it (falling back to the fighting target); never attacked automatically. **Fighting target:** who you are engaged with; only auto-attack and the face assist use it; Tab does not change it. With no manual aim, the aim follows the fighting target; Tab (or a click) breaks the link, and the manual aim **stays until cleared** (its target dies or becomes invalid, or a click on empty ground), with no timeout.

**Q is the only combat key:** not in combat and an aim is set: engage it; not in combat, no aim: engage the closest valid enemy (Tab's closest-first and line-of-sight rules); in combat and the aim differs from the fighting target: switch the fighting target to the aim and stay in combat; in combat and the aim is the fighting target or empty: leave combat. Double-clicking a target engages it (replaces "double-click toggles auto-attack"). Engaging an out-of-range target is allowed; attacks pause until in range and line of sight.

**Persistent auto-attack is removed** (Tab no longer drops combat). **Auto-target closest becomes the one setting "Chain combat":** when the fighting target dies or becomes invalid, the closest valid enemy (the 17.3 priority list) is engaged and combat continues; off ends combat at the kill. Migration: either old option on means chain on. The permanent HUD buttons become two: Combat (Idle or the fighting target's name; key Q) and Chain (key U); the J default is removed.

Display: fighting target red ring plus an "Engaged" chip; aim target white brackets; both on one target when they coincide; the target frame shows the aim with the fighting target as a chip beneath when they differ. The face assist turns toward the fighting target (and still yields to right-mouse look). "In combat" for the Recall Beacon (N.9) means a fighting target is set or the player was damaged within a few seconds. Bots use only the fighting target and the chain flag. Protocol: a combat intent message (on/off, target id) registered in the ARCHITECTURE table; the server keeps `p.engaged`.

**As built (C.2).** The match keeps both slots (`shared/game/combat.js`): the aim (`target` message, `targetOf`) and the fighting target (`engage` / `disengage` / `engagedOf`, mirrored on `p.engaged`). The `combat { on, id?, chain? }` message engages, switches or leaves; the old `attack` message is an alias for one release. A fighting target is valid while it is alive, in the match, a soldier (not a commander) or entity or structure, within select range (x1.15 once engaged), not cloaked beyond reveal range, and hostile, or a friendly soldier or structure while you hold the Nano Mender (mending is fighting for a friend). It is checked every tick; chain combat then engages the nearest hostile in weapon range and sight (`AUTO_ATTACK.priority`), else combat ends. `inCombat(p)` = engaged, or hurt within `ENGAGE.hurtWindow` (5 s), sent as `snap.me[6]`; the face assist and N.9 read these. Actions take the target the client sends (its aim), else the aim the match knows, else the fighting target, the first that fits; the match re-checks range and line of sight. Pets assist the owner's fighting target, else the owner's aim; "attack my target" uses the aim, else the fight. A cast holds the auto-attack but keeps the fight. Bots engage their own pick each decision with chain on (the next pick replaces a chained target), and the AI-only sim prints engages, switches and chains.

### 16.9 One way to fight: aim, swing, guard, and mark (owner decision 2026-12-23; built)

The owner asked how tab-target combat sits next to swinging and guarding, and chose to remove it completely. It is in the git history
(last in commit `e7ba27d`) should it ever be wanted back.

- **Everyone fights in first person or over the shoulder** (owner decision 2026-12-28: the wheel zooms out to third person, up to 9 m, and back; a match starts in first person), with the same swinging and guarding.
  Attacks always leave the soldier's eye. In third person the ray is turned to meet the crosshair's line at the first thing on it (`client/src/shoulder-aim.js`), so guns and actions hit what the crosshair is on; what stands between the camera and your back never
  counts, and cover right in front of the soldier still stops a shot. Swings go where the body faces, as in first person. Walls and ground push the camera in. The match's rules do not know which view a player uses. The mouse looks, left attacks, right guards, A/D step sideways. There is no
  match option, no mode switch, no auto-attack, no chain combat, no face assist, and no waiting to stand still before a gun fires.
- **What you hit is hit.** No roll for soldiers. Attack rating and DEF change the damage instead: `COMBAT.rating`, between x0.5 and x1.6. Turrets still
  roll, so moving and cover still help against them. The outnumbered DEF bonus went with the rolls.
- **Tab marks, it never attacks.** The first press takes the enemy nearest the crosshair, the next ones go round the others. The mark is used by friendly
  actions and the Nano Mender (a marked friend), by pet orders, and by enemy actions with `directed: true` (Herald: Expose Weakness), as long as
  the target is in range and in sight. All other enemy actions go to what the crosshair is on. With nobody marked: the friend you look at, else yourself; a pet
  takes the enemy you last hit.
- **So marking is the craft of the support and pet professions:** Lifewright, Beastcaller, Dronewright and in part the Herald. Aegis, Ravager and Deadeye
  aim everything themselves.
- **The fight.** The last enemy you attacked is "engaged" for `FIGHT.window` seconds (the red "Fighting" plate); "in combat" also counts being hurt lately.
- **Swing assist** (for people who don't play first-person games; on by default, off in the key-binding screen). While a swing winds up, the view leans at most
  0.9 rad/s toward the enemy it was started at, if that enemy was within 0.85 rad of the view and 0.7 m past reach. That is about half as fast as an enemy circles at arm's
  length, so good footwork still beats it. It is off between swings and gives way when the mouse pulls the other way. `CONTROLS.swingAssist`. It changes only where the player looks: the match's rules are the same for all.
- **Bots** aim with the skill model of `bot-aim.js` (reaction, spread, tracking lag) and swing and guard like people.

**Race balance (X.7, built 2026-12-23).** The §17.8 numbers were tuned with a carbine for everybody. With the weapons soldiers really carry, two-on-two bot
squads (`tools/pair-balance.mjs`) won Graven 65 to 71%, Lumen 67%, Kestrel 43 to 45% against Terran 50%. Two causes, found by changing one number at a time:
- **Health decides even fights.** With equal health Graven and Kestrel fight a Terran evenly. Graven 225 -> 180, Kestrel 135 -> 152 (no race is more than 15% from Terran).
- **Lumen healed inside duels.** Regeneration started 2 s after a hit, less than the gap between two blows. Now 4 s (`regenDelay` in `races.js`), longer than the slowest
  swing. Their pets healed with no delay at all; they follow the same rule.

Pairings: Graven Aegis lost the full-speed Iron Stance, the bigger Second Wind and 15 hp; Lumen Dronewright the drone's extra health and damage; Lumen Aegis takes 45% less
damage in Iron Stance (was 40%); Lumen Lifewright's Renewal +40% (was 25%); Kestrel Deadeye +8% crit (was 4%).
Result (40 seeds, 80 fights a row, about 6 points of noise in a row, 2 in a race): **Graven 57%, Lumen 55%, Kestrel 51%**; core pairs average 59%, niche 54%. In that run 12 of 21 pairs
are inside the §17.8 bands (9 before), and the misses are within a row's noise of them. **One on one** the bodies still differ, because bots fight almost the same way every time: without
pairings and with the light or heavy unit, Graven win about 70%, Lumen about 48%, Kestrel about 36%. Bots make little use of Kestrel speed and jumps or of a Graven's big outline, so playtest before going further.

### 17.11 Lure: a single-mob pulling tool for camps (owner note 2026-12-06; built in N.5c, as-built note at the end)

Problem: early on, a lone soldier cannot clear a Brood camp because walking in to aggro one mob wakes the ring (aggro radii
are 18-30 m against a 7.5 m ring). Camps are meant to be one player's job while the team does other things, so the pull must
be possible from range, one mob at a time. **Assessment: yes, add it, with limits so it removes the "run in and eat the whole
ring" step but not the fight.** The camp stays hard through its reflect boss, the 420 s respawn and spitter range play.

- **What it is:** an action ("Lure", original name, working title) on the action bar for every soldier from the start (no
  tech gate, no cost, so it is available "very early in the game"). Act on the **aim target** (DESIGN §16.8, so build after
  C.2): a Vey **camp mob** (small mob with a camp id) within lure range and line of sight.
- **Effect:** the mob's target becomes the caster for `holdSeconds`; it leaves its slot and walks to the caster; it fights
  alone: no half-ring or assist trigger for its neighbours, and its fight does not provoke the boss unless it is fought within
  `provokeRadius` of the boss (so pull it away from the ring to fight). After the hold it uses normal aggro; if the caster
  dies or gets beyond `dropRange` it returns to its slot (existing leash). Spitters stop at their own range.
- **Limits (the pushback answer):** range 45 m (just outside the 30 m spitter aggro, inside typical weapon range); cooldown
  ~10 s so you cannot chain-pull a whole ring while a mob is on you (while a lured mob is alive and within 25 m the next
  lure is refused with a message); a small chance a pull alerts the mob next to it (`splashAlert` radius 6 m, chance 25%)
  so poor placement still has a cost; **no effect on the boss, on soldiers, aliens outside camps (nest packs, Tyrant),
  structures or pets, and never on the other team** (the server rejects any non-camp target with a reason). It does not touch
  reflect, loot, respawn or any weapon number.
- **Not too easy, by design:** the reflect boss still needs the whole ring dead first; the pull only lets one soldier take
  the ring in pieces; each pulled mob still needs killing in the open (a skitter swarm that slips through the cooldown, a
  spitter kiting you, a carapace tanking), and a solo run takes minutes of the player's time, which is the intended
  trade for leaving the team's other activities. Measure with the AI sim: a lone soldier (starter gear) clears a threat-1
  camp in at least 70% of seeded runs with Lure and in under 30% without; if Lure makes it above ~90%, lower the range or raise
  the cooldown (all numbers in `camps-data.js`).
- **Bots:** the camp party logic (`bot-camps.js`) uses Lure from the stand point, pulls one mob, retreats toward its
  fighting spot, and the AI commander sends a single bot to a threat 1-2 camp (parties of 2-3 only for higher threat), so a
  camp is a one-soldier role for bots too. The sim reports lures, pulled-and-killed mobs, add-pulls and bot deaths per camp.
- **Presentation:** a short tether or pulse from the caster to the mob, a snarl ping on the mob, a cooldown on the bar and a
  refusal message ("only camp creatures can be lured"); look-only, in the VFX system.
- **Nests (owner decision 2026-12-06):** Lure also works on nest pack members (Skitters, Spitters, Carapaces; not the
  Broodmother, which cannot move, and not the centre lair's Tyrant or its pack), with the **same rules for home and flank
  nests**; the difference between them stays in their packs and rewards (17.12). It needs the call-for-help change below.
- **Later (not in this package):** a niche race x profession perk (N.8) such as a faster Lure for a hunter pairing.
- **Files and tests:** numbers in `shared/game/camps-data.js` (`lure`), logic in `systems/camps.js` (+ the alien brain for
  the forced target), action row in `actions-data.js`, client half in `client/src/systems/camps.js`, VFX in `vfx-data.js`;
  `tests/camp-lure.test.js` (only camp mobs, no effect on the other team or boss, cooldown, neighbours stay asleep, the boss
  is not provoked by a far fight, caster death resets the mob) and the sim numbers above. Opus (bots).

**As built (N.5c).** `basic.lure` (a `basic` action every soldier has from the start, on the bar's free F/V/B slots for a
never-touched layout) acts on the aim target through the C.2 engine (range 45 m to the edge and line of sight there, a 10 s
cooldown and the global cooldown). Rules in `shared/game/systems/lure.js` (`match.lure.check/pull`), numbers in
`camps-data.js` `CAMPS.lure` (hold 9 s, busy 25 m, drop 72 m from the mob's slot, provoke radius 22 m, splash alert 6 m /
25%, seeded). The forced target lives in `alien-brain.js` (`alien.lure`). A lured mob counts as the camp's fight only within
22 m of the boss (by the caster's position) and its death far from the boss is a quiet kill (no fight time, no half-ring
wake). Refusals carry a reason (`LURE_TEXT`): not a creature, bosses, a Broodmother, the centre lair, wild Vey, already lured,
walking home, busy. Two camp rules came with it so that the Lure is the difference and not a convenience: **assist** (a ring
mob hit while not lured and still at the ring, within 18 m of the centre, calls its ring mates within 16 m after 0.6 s and
provokes the Warden; a one-shot kill calls no one) and **evade** (a camp creature walking home after its leash takes no
damage). The Warden was eased for one soldier: 1100 hp (was 1500) and 4.8 m/s (was 5.4), so a starter can kite it.
Bots: `bot-camps.js` finds a stand that sees the mob from beyond its own aggro (`seeingSpot`), holds fire on the idle mob and
lures it (`campLure`, `campHold`), fights it at `fightSpot` 52 m out, kites the Warden round the camp (`bossFight`), and the
AI commander sends ONE bot at threat 1-2 (`BOT_CAMPS.party.soloThreat`; `BOT_HUNT.party.home` is 1). Client: the tether
(`ACTION_FX['basic.lure']`, kind `tether`), a "Lured" line on the target's plate and frame for the hold, toasts when a
neighbour noticed or a lured mob went home (client `systems/camps.js`, the `lure` message).

Measured (`node tools/solo-clear.mjs --runs 20`, seeds 1-20, one bot soldier at skill 0.6, 8 minutes, a run counts when the
site is cleared before the first death; early = threat 1, starter carbine and pistol; mid = threat 3, Tier 2-3 rifleman items
and personal level 5):

| Site (20 seeded runs) | Phase | With Lure | Without Lure | Target |
|---|---|---|---|---|
| Camp (threat 1, 4 mobs + Warden) | early | 70% | 70% | >= 70% with, < 30% without |
| Camp (threat 3) | mid | 70% | 50% | - |
| Home nest | early | 70% | 90% | >= 60% |
| Home nest | mid | 60% | 60% | - |
| Flank nest | early | 45% | 50% | 10-25% |
| Flank nest | mid | 35% | 5% | >= 60% |

Read it as: the Lure makes a camp and a home nest one-soldier jobs (those targets met), and it is what makes a mid-game
flank nest possible (35% against 5% without). Not met: (1) a camp without the Lure still clears 70% at threat 1, because the
bots' pre-Lure pull already shoots one ring mob from 60 m and Tier-1 ring mobs (skitter 45 hp) die before they arrive; making
ring mobs more dangerous to separate the two also cut the Lure rate (tried: ring hp x1.8 / dmg x1.4 gave 35% / 30%), so this
is left to a balance pass with human play. (2) Flank nests do not get easier from early to mid: the mid loadout (Tier 2-3
items, personal level 5) adds little against Vey (items mostly raise player-versus-player stats) while the pack grows with
threat, so the 10-25% / >= 60% split needs a gear-versus-Vey stat or a phase-aware flank scale. Home nests without the Lure
clear easily because one starter can out-shoot a threat-1 home pack (3 skitters) even when it all comes.

### 17.12 Nests and camps as one-soldier jobs; Team Locker (owner decisions 2026-12-06; nests and rewards built in N.5c, Team Locker is N.5d)

**Division of labour.** Nests give **alien XP** (boosted; the commander spends it on perk cards); camps give **gear and items**
and **no alien XP**; the **centre lair is a team activity**. Each of the others can be a one-soldier role, so the team assigns
one soldier (or bot) to camps, one to nests, while the rest fight, defend or build.

**Nest call-for-help (gated, not removed).** Today pack members aggro at 34-46 m and call each other, so waking one wakes the
pack. New rule (numbers in `nests.js` / `aliens-data.js`): a pack member that is hit or lured calls only pack members within
`callRadius` of the **fight position** (the pulled mob), after a short `callDelay`. Same radius for home and flank nests at
first (12 m), tunable per kind in data; the Broodmother wakes only when the nest is entered or when damaged, and its Skitter
spawning is unchanged. Pulling a mob away and fighting it far from the nest therefore works like at a camp; fighting at the
nest still brings the pack.

**Solo-ability by phase (the scaling rule).** Home nests: solo-able with starter gear in the early game (target: a lone
starter soldier with Lure clears a threat-1 home nest in at least 60% of seeded sim runs). Flank nests: technically possible
but hard early (target: 10-25% at threat 1-2 with starter gear), rising to at least 60% by mid game with a tier 2-3 loadout and
some personal level. The mid-game ease comes from the player's gear and level, not from weaker packs: pack growth (already per
threat level) must not outrun it. All of it is measured with the AI sim and tuned in data. The centre lair is never targeted by
a solo party (bots and humans are warned; the Tyrant and its pack stay unchanged).

**Rewards.** Nests: alien XP per kill raised (`axpMul` per kind: flank above home); item loot cut to a token share; flank nests
keep the better item tiers they were designed with (Tier 2-3, more at higher threat), home nests mostly Tier 1-2, so a flank
nest is worth the risk. Camps: alien XP 0; item loot as built (17.5). Check as part of this package that the kind-specific
nest loot tiers exist in code; if home/flank nests only use the generic kill drop today, add the per-kind tables.

**Team Locker (sharing gear).** A stronghold service: any soldier can **send an item to the locker** from the inventory at
the stronghold (or from the field with a short channel, optional later), and any teammate can **take items from it in the
loadout window**; bots do the same (the bot services already shop at the stronghold). The commander sees the locker, can
**reserve** an item for a named soldier or a profession, and can set the rule: anyone / reserved only. Taking an item makes it
an ordinary item of that soldier (lost on death as normal inventory rules say). The locker has a cap (data) and an overflow
rule (oldest unreserved item expires). Server-authoritative; messages `lockerput`, `lockertake`, `lockerstate` (registered in the
ARCHITECTURE table); a short design check against the current inventory and Vault rules (`inventory-data.js`) comes first.
Bots: the AI commander assigns reservations by role; bots with the camp role send gear they cannot use to the locker.

**As built (L.1).** The locker has a remappable key, Alt+L (`locker`), that opens or closes the sheet at the services screen or the commander's module panel.

**As built (N.5d).** `locker-data.js`, `systems/locker.js`, `bot-locker.js`; client `systems/locker.js`. Only found pack items go in (equipped or Vault gear cannot); put and take need a living soldier within the services range of their own stronghold; taking gives an ordinary found item. Capacity 12; a put into a full locker expires the oldest unreserved item (refused if all are reserved). Only the commander reserves (for a soldier or a profession) and sets the rule (anyone / reserved). Reservations for a leaver are dropped; the AI commander releases a reservation untouched for 240 s. The sheet opens from a button in the services screen (soldiers) or the module panel (commander). Not built: field channel, key binding.

**As built (N.5c), nests.** `nests.js` `NESTS`: home and flank pack aggro is short like a camp ring (skitter 22, spitter
28, carapace 18 m; the lair keeps its type aggro). `call` per kind: a hit or lured walking member queues one call; after 1.2 s
the idle members within 12 m of the caller's position then join and keep the attacker for 2.5 s (`systems/aliens.js` callHelp,
runCalls); a soldier within the nest radius + 8 m wakes the whole pack, and a hit Broodmother wakes the pack within 55 m (at
most every 2 s); Skitter brood spawning is unchanged; the lair keeps the old alarm. `NESTS.scale.flank`
makes flank Vey hit harder (damage x1.2). Rewards: the `alienXp` reduce hook (perks.js) gives camps 0 and nests x`NESTS.axpMul` (home 1.6,
flank 2.4, lair 1.15; `systems/nest-rewards.js`); the generic kill drop never applied to nests, so token per-kind tables were
added (`NESTS.loot`: home members 4% Tier 1-2, home Broodmother 50% Tier 1-2; flank members 5% Tier 2-3, flank Broodmother
80% Tier 2-3, more Tier 3 from threat 4). Bots hunting a home or flank nest pull it one member at a time like a camp
(`thinkNestLure`); the centre lair is never a solo party.

**Orders (N.10 link).** "Clear camp" and "clear nest" are commands in the N.10 set; the AI commander uses them to assign its
one camp soldier and one nest soldier.

## 15. Open for later

- Trading between players
- Seasons or periodic stash resets
- More alien species and field types per map

## 17. Planned (owner notes, 2026-12-05): professions, melee/ranged, auto-attack modes, stronghold services

Built in Phase N (`docs/ROADMAP.md`), except where a section says otherwise; later sections replace parts of it. Inspired by classic MMO role design (Anarchy Online among
the references); every profession, name, ability and number here is original and must not copy any game's.

### 17.1 Professions

Built in N.1a (data `shared/game/professions-data.js`, system `shared/game/systems/professions.js`; numbers all in the data).

- On top of race, each soldier picks one **profession** at join (`join.profession`) and cannot change it for the match
  (death and respawn keep it). Unknown or missing = the default (Ravager, which has no passives). The roster (welcome
  and `pj`) carries it as `prof`. Bots take one by style (`BOT_PROFESSIONS`): the one their team has fewest of among
  the style's choices, ties by a hash of the id; on top of that (N.1d, `BOT_COMPOSITION`) a team keeps one Lifewright per 4
  bots and one Aegis per 5, and with the pets system loaded one bot per team takes a pet profession.
- Professions are **not** weapon-locked. Each gives passive stats (through `playerStats`), an attack tweak (tank:
  close-range damage and accuracy; Deadeye: accuracy at range) and 2 to 3 signature actions on the action bar (registered
  on the C.2 registry, shown under the perk actions; ids `prof.<profession>.<name>`). Effects are timed statuses owned by the
  system (`EFFECTS`), cleared on death.

| Profession | Role | Passives | Actions |
|---|---|---|---|
| Aegis | tank | +55 hp, -10% damage taken, +2 def, -3% speed; +25% damage and +10% AR within 12 m | *Provoke* (aliens and enemy bots within 25 m attack you for 6 s), *Iron Stance* (-35% damage taken, -15% speed, 10 s), *Second Wind* (heal 30% max hp) |
| Lifewright | healer | +30% healing, +30% regen, +16 hp | *Mending Touch* (1.2 s cast, 40-55 hp, 20 s cooldown), *Renewal* (heal over time on an ally, 4 hp / 1.5 s for 12 s, 24 s cooldown), *Resurrection* (5 s cast, 180 s cooldown: the nearest fallen ally within 18 m returns at you with 50% hp) |
| Herald | support | +4% speed, +10% healing | *Battle Chant* (allies within 20 m: +12% damage, +8% AR, +3% crit, 15 s), *Expose Weakness* (enemy soldier: +20% damage taken, -3 def, 10 s), *Fleetfoot* (allies within 15 m +25% speed, 6 s) |
| Ravager | burst damage (default) | none | *Rend* (2.2x damage, x1.5 more under 35% hp), *Frenzy* (+20% damage, +25% fire rate, +10% speed, +10% damage taken, 8 s) |
| Deadeye | sustained ranged | +10% AR, +4% crit; +8% damage and +12% AR beyond 30 m | *Steady Aim* (+20% AR, +10% crit, 12 s), *Pinpoint* (1.2 s cast, cannot miss, 1.7x damage) |
| Beastcaller | pet | +16 hp, +10% regen | *Call Beast* (1.5 s cast, 30 s cooldown), *Beast Command* (attack my target, else cycle the pet's mode); pets below |
| Dronewright | pet | +3% AR, +10% healing | *Deploy Drone*, *Drone Command*: the same for the drone |

- **Pets** (N.1b; data `shared/game/pets-data.js`, system `shared/game/systems/pets.js`, client `client/src/systems/pets.js`): a pet is a
  match entity (id `k<n>`) owned by a soldier of a pet profession, at most one per owner (a new call replaces the old one). The
  **Ridgeback** (Beastcaller) is a tanky melee companion: 340 hp, 10.5 m/s, bites 15-21 per 0.9 s, walks and follows nav flow fields.
  The **Wisp Drone** (Dronewright) is fragile (95 hp, hard to hit) and hovers 3 m up: it keeps 9-18 m from its target, shoots 6-9 per
  0.5 s in line of sight and mends its owner 6 hp per 1.5 s under 90% hp. Both can be shot, splashed and targeted like any hostile entity
  (turrets, bots, the auto-target, aliens in reach); killing one gives a soldier 25 credits (never a commander) and its owner a 45 s wait
  before the next call. The pet vanishes when its owner dies, leaves or becomes a commander (no wait).
  *Modes*: **assist** (default: attacks the owner's target if within 45 m of the owner, else whatever attacks the owner or the pet,
  otherwise follows), **guard** (holds the owner's spot at the order, or a ground point, and attacks what comes within its aggro, never
  farther than 24 m from the post), **follow** (never attacks). *Beast / Drone Command* with an enemy targeted sends the pet at it for
  20 s whatever the mode; with nothing targeted it cycles the mode. The `petcmd` message does all of it directly (for the HUD).
  Damage a pet deals is dealt through its owner, so kills count for the owner and bots hit back at the owner. The API for the AI work
  package: `match.pets.summon(owner)`, `match.pets.command(owner, order)`.
- Aggro: *Provoke* reuses the targets aliens (`ai.tp`) and bots (`bot.target`, held `BOT.forcedHold`) already honour, re-aimed every
  0.2 s while it lasts (the same mechanism as the Vanguard Taunt perk).
- Bots (N.1d; `shared/game/bot-roles.js`, numbers in `bots-roles-data.js`): every bot plays its profession's role, decided
  on its normal think cadence. *Tanks* fight up close, lead pushes (sprint ahead of allies towards an enemy structure),
  Provoke when 2+ foes are near and an ally is there to shield (or a foe is on an ally healer), hold Iron Stance when
  focused, Second Wind when low, and step between an attacked squishier ally and its attacker. *Healers* trail the group,
  keep 26 m from enemies, Mend the lowest ally (tanks first), put Renewal on allies in a fight before the burst, Resurrect
  a fallen ally when nothing is near and its respawn is still over 5 s off, and fall back when left alone. *Supports* Chant
  before a fight with allies near, Expose the enemy soldier their team focuses, Fleetfoot to disengage. *Ravagers* open
  with Frenzy and Rend low targets (anything while frenzied); *Deadeyes* keep beyond 30 m, stand still to aim, Steady and
  Pinpoint when nothing is on them. *Pet professions* summon when they have no pet and may (`pets.readyAt`), set it to
  follow when retreating or going home, guard when holding a point, assist otherwise; a Beastcaller fights next to its
  beast. Before a cast that moving would break, a bot stands still for a moment first.
- Relationship to personal perks (§16.5): as built, the four perk lines are unchanged and stack with the profession
  (both feed `playerStats`). Decided 2026-12-20 (Track R): the lines go away and the profession's role becomes the
  perk draft's role tag, so each level's role slot offers cards that fit the profession, while the other two slots stay
  open to any build. The perk-card Taunt, Bulwark, Triage and Revive still overlap with Aegis and Lifewright actions on
  purpose: a card is an in-match unlock any profession can draft; the profession has it from the start.

### 17.2 Melee and ranged

Built in N.2a (data `shared/game/melee-data.js`, `combat-data.js`, `data.js`; system `shared/game/systems/melee.js`; client
`client/src/systems/melee.js`, `effects.js swing`, `viewmodel.js`). N.2b (`wp/N.5b-bot-camps-kiting`) added kiting and the stall
detector for bots (below).

*(2026-12-23: the rule that ranged weapons wait until you stand still went with tab-target combat, §16.9. Spitters keep it.)*

- A real mix of melee and ranged weapons and actions. **Ranged weapons cannot be fired while moving.** A soldier counts as moving
  when its server-tracked horizontal speed is above `COMBAT.movingSpeed` (0.8 m/s). The next attack waits until it has stood
  still for the weapon's settle time (`COMBAT.rangedSettle` 0.9 s, or the weapon's own `WEAPON_COMBAT[id].settle`: pistol 0.5,
  scattergun 0.6, carbine 0.9, rail lance and siege launcher 1.5 (B.3); 0 = exempt: the mender and grenades). Auto-attack stays on
  and on target; nothing is spent while it waits and the snapshot says so (`snap.me[5]` = 2) so the target frame shows
  "Settling… (moving)". The same gate stops weapon specials (`moving` error). A system can change the wait with the
  `rangedSettle(seconds, p, weaponId)` hook (the Deadeye's `settleMul` 0.6 uses it). Melee weapons never settle.
- **Who it applies to:** soldiers (people and bots), spitters (`ALIENS.spitter.spit.settle` 0.5 s; the brain stops it before each spit
  instead of strafing while it fires) and pets with ranged attacks, except the **Wisp Drone, which is exempt** (a hovering platform,
  documented in `pets-data.js`). Turrets are structures and keep firing. Melee aliens and the Ridgeback are melee and unaffected.
- **Melee weapons** (primaries, shown in the loadout through `PRIMARIES`): **Arc Blade** (one-handed, Armory, 80 flux: 30-42 per
  1.6 s, AR 14, range 3 m) and **Breaker** (two-handed, Armory + Nanotech Lab, 140: 120-155 per 4.2 s, AR 12, range 3.2 m). No ammo,
  no reload, attack while moving. `WEAPONS[id].melee` is what the rules read (`isMelee`). The client draws a swing arc, a swing of the
  first-person model and a chop of other soldiers' held weapon instead of a tracer.
- **Melee-only actions** (`requires: { melee: true }`, any melee weapon in hand): **Lunge** (`melee.dash`: dash from up to 18 m to
  1.4 m from the target, never through a wall, then a strike at x1.2 damage and x1.25 AR; 8 s cooldown) and **Stagger**
  (`melee.stagger`: a blow that stuns on a hit: Arc Blade 1.2 s, Breaker 2.2 s, x1.4 on aliens; 14 s cooldown; no second stun for
  4 s; the Hive Tyrant, walls, decoys and pets are immune). A stunned soldier moves at 5% speed and cannot attack or use actions;
  a stunned alien does neither. Ranged weapons get no special action in N.2a.
- **Profession bonuses** (professions-data `attack.melee` / `attack.ranged`, applied through the `modifyAttack` hook): Aegis +15%
  damage and +10% AR with melee weapons (on top of its 12 m close-range bonus); Deadeye +5% damage and +10% AR with ranged weapons
  and a ranged settle of 60% of the normal.
- **Bots:** they obey the settle rule automatically. `BOT.standToShoot`: in its range band a bot holding a ranged weapon stops
  strafing and stands to shoot. A share of bots take a melee primary at each loadout choice (`BOT_MELEE`: by profession,
  else style; Aegis 75%, breacher 50%), close in to ~1.5 m (`KEEP`, `BOT.meleeBand`) and use Lunge and Stagger
  (`BOT_ACTIONS`).
- **Bot kiting (N.2b, `BOT_KITE` in `bots-data.js`, `bots.js kiteStep / watchStall`):** a bot holding a ranged weapon whose foe is
  a melee fighter it can outrun (a soldier with a melee weapon in hand, a Carapace, the Brood Warden, the Tyrant; not a Skitter:
  foes slower than 70% of its sprint) closer than a per-weapon range (pistol 7, carbine 8, launcher 10, rail 12 m; the
  scattergun never kites) disengages: it sprints away for up to 2.4 s or until 16 m off, choosing among 7 directions within
  ±75° of straight away the one that is partly hidden from the foe (the cover rule of combat.js, tested with line of sight at
  head, chest and feet height) and walkable straight, then stands at least 1.8 s to settle and shoot before it may run again.
  **Stall detector:** a bot moving with a ranged weapon and its target in range and sight that has not fired for 2.2 s while
  the gap grew less than 3 m (backing off from a foe that follows) stands 2.2 s to shoot. Melee bots keep closing in and
  circling; a hurt melee fighter (under 45% hp) draws its pistol on a ranged foe it cannot close on (farther than 22 m).
  Role movement (N.1d) is unchanged: the Deadeye stands still in range, healers trail. `tools/sim.mjs` prints a kiting line
  (disengages, how many to cover, stalls broken and the ranged stall seconds).
- Profession and gear numbers are data; `tools/sim.mjs` prints a melee/ranged line (melee soldiers, swings, hits, lunges,
  staggers, stuns, ranged attacks held back).

### 17.3 Auto-attack modes

Replaced by §16.8 (C.2). Persistent auto-attack is gone (Tab never changes the fight, so there is nothing to persist), and
auto-target closest became the one setting **Chain combat**: when the fighting target dies or becomes invalid, the nearest
hostile in range and line of sight is engaged (soldiers, then aliens, then structures; deliberately no smart priority) and
combat continues. It is an intent flag in the shared sim (bots use it) and a client setting; an old save with either
option on turns it on.

### 17.4 Stronghold services

- Soldiers can **enter the stronghold** to change loadout: a doorway that is safe inside, opens the loadout and
  inventory UI (equipment from the pack and brought gear), and keeps the soldier protected while inside.
- Within a short radius of own stronghold, soldiers **auto-heal** (data: rate and radius in `data.js`). The heal is
  **disabled while an enemy (soldier or alien) is within a proximity radius**, so it cannot be used to out-sustain a
  siege.
- Bots return to the stronghold to heal and re-equip when low or after looting (N.1d, `BOT_SERVICES`): below 35% hp (or
  with better looted gear in the pack), out of a fight and with no enemy within 45 m, a bot not in a hunting party or a
  raid defence walks home (only fighting back on the way), buys the best affordable loadout its tech allows
  (`match.services.requestSwap`, melee bots stay melee), equips its pack gear and waits in the heal zone until 80% hp or 15 s,
  then returns to the front. Also (`BOT_RECALL`): with a defend order while the base is hit, bots more than 120 m from home
  stop attacking enemy structures and come back, unless their stronghold is clearly healthier than the enemy's.

### 17.5 Brood camps (owner note, 2026-12-06)

The equivalent of a "camp" of small mobs around one stronger boss mob, inspired by MMO world camps but with our own
names and rules. Nests (§9, the existing nest loot) stay as they are; camps are a second, mobile-feeling source of loot
placed out in the open land.

- **Layout:** a camp is 4 to 8 small Vey (skitter and spitter types, a few carapaces in late camps) standing in a ring
  around one **camp boss** (a Broodmother-class alien, or a named variant, stronger than a normal alien, much weaker
  than the Hive Tyrant). Sites come from the seed (`mulberry32`), mirrored fairly, away from the bases and nests,
  using open ground or outpost surrounds (V.2d) so camps and abandoned outposts reinforce each other.
- **Aggro:** small mobs aggro individually (pulling one or two at a time is possible and is the point); the boss only
  aggroes when hurt or when half the ring is dead, or if someone walks within its leash. Mobs leash back and
  re-form after a while; a cleared camp respawns after a long, data-driven delay.
- **Boss shield (owner note, 2026-12-06): damage reflect.** While any of its small mobs are alive the camp boss has a
  **high damage reflect** (a fraction of the damage it takes is returned to the attacker, data-driven, e.g. 60%+ at a
  full ring, with a cap so one hit can't kill the attacker outright). **Each small mob that dies lowers the reflect**
  in equal steps (reflect = base x alive mobs / starting mobs), so the reflect is **zero once the ring is dead**. This
  forces "clear the ring, then kill the boss". Implement as a damage-modifier hook (the systems hook for damage
  modifiers) in `systems/camps.js`, applying to soldiers, bots, structures and every weapon, with the reflect shown to
  the player (a shield aura on the boss that shrinks, plus a nameplate note such as "Reflect 40%"). Bots must read the
  same state: clear the ring first, never melee/shoot a fully reflecting boss. A leash reset that re-forms the ring
  restores the reflect to its proper value. Tests: reflect scales with living mobs, is exactly 0 with none, and is
  applied to every damage source.
- **Loot (the camp is an item source):**
  - Small mobs drop **cheap items**: mostly Tier 1, rarely Tier 2, at a modest drop chance per kill.
  - The **camp boss** has a **chance** (data-driven, not guaranteed) at a **higher-tier item** (Tier 3, rarely Tier 4),
    plus a better-than-mob Tier 1-2 drop. Camp tier and size scale a little with the match threat level (§9).
  - Items use the existing inventory loot rules (crates via `match.inventory.spawnCrate`, seeded rolls with
    `rollItem`, so results are deterministic per match).
- **Bots and the AI commander:** bots treat camps as a hunting target (alongside nests and outposts): small parties pull
  mobs one at a time, avoid the boss when under-levelled, and pick up the crates. The AI commander may send a party.
  An AI-only `npm run sim` must show camp kills and drops.
- **Implementation sketch:** `shared/game/camps-data.js` (sizes, mob mix, loot tables, aggro and leash numbers, respawn
  delay), `shared/game/systems/camps.js` (placement from the map seed, spawn through the aliens system, link mob kills
  to loot), a client half for markers on the minimap, and tests in `tests/camps.test.js`.

**Roles of camps and nests (owner decisions 2026-12-06; built in N.5c, see 17.11-17.12).** Camps are the **gear and item source**
and are meant to be cleared by one soldier (Lure, 17.11). **Camp kills give no alien XP** (the camps system cancels the team
alien XP of mob and boss kills; data flag `axp: 0`). Loot found at camps can be **shared through the Team Locker** (17.12).
Nests are the alien XP source (7.2), so the two jobs give different rewards and the team can assign one soldier to each.

**Camp creatures (Q.7b).** Camps are wild beasts of the open land, not Vey; nests keep the Vey. Each camp type copies the numbers
of the Vey it replaced (`camp: true` and `stands` in `aliens-data.js`), so camp balance did not change; only names and models did.
- **Sporecap** (the small fast biter, was Skitter): a spined fungus-beast that scuttles out of the grass in packs of a few. Model: Ultimate Monsters Blob Mushnub_Evolved.
- **Gloomtoad** (the ranged spitter): a dusk-yellow marsh toad that lobs gouts of venom from the edge of the ring. Model: Big Frog.
- **Gravelmaw** (the heavy melee brute, late camps): a stone-toothed digger that shrugs off blows from the front. Model: Big Fish, tinted stone grey.
- **Hoarfur** (the camp boss, was the Brood Warden): an ancient shaggy alpha that rules the camp and shares its hurts with its pack through the reflect. Model: Big Yeti.

**As built (N.5, `wp/N.5-camps`).** Numbers are in `shared/game/camps-data.js`; the system is `systems/camps.js`.
- 6 to 10 camps by arena size (8 at the 520 m arena): mirrored pairs from the seed, the first two pairs 32-42 m from an
  abandoned outpost, the rest in open dry ground at least 150 m from a base, 75 m from a nest and 95 m from each other.
  A camp is a Brood Warden (alien type `warden`, 1100 hp, 44 melee damage; replaced by Hoarfur in Q.7b, see below)
  and 4 mobs at threat 1 (+1 per two threat levels, up to 8; carapaces from threat 4, at most two) at 7.5 m.
- Aggro: skitters 22 m, spitters 30 m, carapaces 18 m (nest packs use 34-46 and call each other; camps do not).
  The boss sleeps (16 m zone) until it is hit (from any range), until half the ring is dead while the fight goes on, or
  until someone walks into its zone; it then hunts within 75 m of itself for 12 s after the last trigger. A mob or the
  boss farther than 50 / 55 m from the camp walks back to its slot and heals. A cleared camp (boss and ring) refills
  after 420 s, waiting while a soldier stands within 35 m.
- Reflect: 60% x alive mobs / starting mobs (four mobs: 60, 45, 30, 15, 0%). A reflected hit is capped at 30% of the
  victim's max hp and 90 hp, and never takes the victim below 1 hp. The reflect goes back to the pet or turret that hit
  when there was one, else to the soldier; a source with nobody to hit back (a commander power) is not reflected.
- Loot: a mob kill drops one item with 10% (88% Tier 1, 12% Tier 2); the boss always drops a Tier 1-2 item (65% Tier 2)
  and has a 40% chance at a second one of Tier 3 (88%) or Tier 4 (12%). Items go in crates of kind `crate` that lie
  300 s, rolled from a stream seeded by the camp and its kill index (`match.camps.dropFor`).
- **Bots and the AI commander (N.5b, `shared/game/bot-camps.js`, numbers in `bots-camps-data.js`).** When it has no nest
  party out, from 150 s and every 75 s at most, the AI commander sends a camp party of 2-3 fit soldiers (a non-splash weapon
  of 60 m+ range, the pistol counts, not a medic, 60%+ hp, personal level 1 + 0.5 per mob beyond 4) to the camp near its base that its free
  soldiers are nearest (own half preferred), keeping two on the attack; idle bots of a team with a human commander form one
  themselves. The party walks to a stand point outside the ring and never cuts through the camp (it walks round it). It pulls
  the mob nearest its side: it stands on the ray through that mob, 24 m beyond it and farther out until every other mob is
  out of aggro, shoots it, and the mob comes alone; once the next kill would wake the boss (half the ring dead) it stands past
  the boss's reach (66 m) and shoots the rest from there. With the ring dead (reflect 0) it fights the boss within 30 m of
  the camp, the boss's target circling it when too close, then picks up the crates and goes back to its orders (170 s at
  most). **Every bot:** a camp boss whose reflect is above 5% is never a target and splash weapons are not used next to it;
  one going for a bot (or a resting one it is about to walk up to) sends it running 70 m out (past its leash), or until the boss lets go of it; a boss busy with something else is left alone. Bots not hunting a camp ignore its mobs
  unless one attacks them or a teammate, and walk round live camps (the inward part of their wish turns sideways within
  62 m, fully at 42 m). `tools/sim.mjs` prints a bot camps line (hunts, mobs pulled, camps cleared by parties, camp kills
  by bots, crates looted, reflect flees and bot deaths right after a reflected hit).

### 17.6 Vey colour: green, not purple (owner note, 2026-12-06)

The native aliens (the Vey) change from purple and magenta to **green**. Chitin, hide and plate move to a deep to mid
green range (bio-luminous accents stay). Because the world is already grassland, the Vey must still read against it:
use darker, more saturated and more blue-leaning greens for bodies with pale bone spikes and **warm accents** (the
existing amber/orange eyes and acid-lime glow stay; core and nest glow move away from magenta), so a Vey is never lost
against the grass. Check legibility on the minimap, nameplates and at distance (the LOD impostor `pip` colour too).
Nests, mounds and the lair follow the same palette change. This is a look change only; no stat or rules change.

### 17.7 Deeper resource economy and workers (owner note, 2026-12-06)

Goal: make resource gathering a **strategic choice for soldiers** (not only fighting) and make the commander an
economic manager, not just a builder.

- **Resource gathering as a role.** Beyond the passive flux income of strongholds and extractors, resources must be
  physically gathered and delivered, so that some players choose to gather for the commander to spend instead of going
  to battle. Needs a design pass before building: gatherable deposits on the map (flux wells and new node types, placed
  from the seed, some in contested ground and near camps/outposts), carry capacity, a delivery point (stronghold or a
  depot structure), a risk and time cost (the carrier is exposed and slowed), and a clear payoff to the team's treasury
  that the commander spends. The existing kill/extractor income is rebalanced so gathering matters but nothing is
  mandatory. Soldiers get a gather action (and, per N.1, professions can have gathering advantages).
- **Hired workers.** The commander spends resources to **hire autonomous workers** (data: cost, cap, upkeep or none,
  hp, speed, carry). Workers are entities with their own AI, controlled **directly by the commander** (select and
  order: gather at a node, build or repair a structure, return, hold, follow) and they auto-gather when idle at a node.
  They can be killed (the other team and the Vey target them), so escorts and placement matter. Also a bot-side
  equivalent: the AI commander hires and orders workers, bots may gather by style.
- **Construction becomes an action.** Today structures build automatically after placement. Change: placing a
  structure creates a **construction site** that only progresses while a worker (or a soldier with a build action,
  data-driven rate) is building it; more builders make it faster up to a cap; an abandoned site stalls (and can be
  repaired or recalled). The commander's powers, build times (data) and the AI commander's build planner must all adapt
  (the AI commander hires workers first and queues builds on them). This is a large, cross-cutting rules change
  (placement, build progress, repair, spawn structures, outposts, tests that assume auto-build), so it should be split:
  R.1 resource nodes and carrying (soldiers) + delivery and treasury, R.2 workers (entity, AI, commander orders, hire
  UI), R.3 construction sites and builder actions (including the AI commander), R.4 rebalance (income vs costs, match
  length 20 to 30 min) and bots. Everything stays server-authoritative, deterministic from the seed, and bot-capable;
  the AI-only sim must show gathering, hiring and construction by workers.


**Proposal (design pass, 2026-12-06; the owner approved building it; N6a-N6d built, see the as-built notes below).** Today flux comes only from the
stronghold (2/s), extractors on flux wells (1.6/s each, 120 flux, 18 s build) and kills; structures build on their own
from their `time`. Start flux is 450, so a match is spent early and then trickles. The proposal keeps that trickle as a
floor and adds a gathered income that is worth more than it, so gathering is a real but optional job.

1. **Nodes (R.1).** New *ore seams* (name TBD, original) placed from the seed in mirrored pairs: 2 safe near each base,
   2 on the flanks, 2 near camps/outposts (richer, guarded by Vey). Each holds a finite stock that regrows slowly.
   Flux wells stay as they are (extractors). All numbers in `economy-data.js`.
2. **Carrying.** A soldier uses a *gather* action at a seam (about 4 s channel, interrupted by damage), carries up to a
   capacity (e.g. 60 flux of ore), is slowed 15% and cannot sprint while full, and drops it on death (the enemy can pick
   it up). Delivery at the stronghold or a new cheap *Depot* structure pays the team's flux. Payoff target: a 3-minute
   gather loop earns about what 2 extractors earn in the same time, more at risky seams. Professions may get small
   gathering perks via the N.8 table (a Terran Quartermaster-style niche, original names).
3. **Workers (R.2).** The commander hires Haulers/Builders (cost about 90 flux, cap 6, hp 150, no upkeep) from the
   stronghold. Workers are entities with simple state AI (idle, goto, gather, deliver, build, repair, flee), ordered from
   the commander's view (select, right-click a seam or site), auto-gather when idle near a seam, and can be killed by
   enemies and Vey (a flee-to-stronghold reflex when attacked). Server-authoritative; snapshots carry id, pos, state only.
4. **Construction sites (R.3).** Placing a structure creates a site (flux is spent up front, refunded 50% if cancelled)
   that progresses only while builders are in range: rate = sum of builders x data rate, diminishing past 3. Workers build;
   a soldier with a build action (hold use at a site) builds at half rate. Stalled sites are visible and cancelable. The
   stronghold and map-spawned outposts keep their current rules. Migration: the opening base is pre-built so a match
   still starts playable; the AI commander hires 2 workers first and queues builds on them.
5. **Rebalance and bots (R.4).** Passive income drops (stronghold 2 to 1.2/s, extractor 1.6 to 1.0/s) once gathering
   pays; target match length stays 20-30 min. Bots with the gather style (a new role weight in `bots-roles-data.js`)
   gather and deliver when the team is poor; the AI commander hires, orders and rebuilds workers. The AI-only sim
   reports ore gathered, delivered, lost, workers hired/killed and sites built.
6. **Order of work and risk.** R.1 and R.2 are additive and can ship behind a match option (`economy: 'classic' |
   'gathered'`); R.3 is the cross-cutting risk (placement, outposts, repair, tests that assume auto-build) and is done
   last, also behind the option, so classic matches keep working until R.4 proves the balance. Roughly four agent
   packages in sequence, R.3 on Opus (AI commander changes). Default stays `classic` for Release 0.
7. **Questions for the owner.** (a) Is the `classic`/`gathered` match option acceptable, with `gathered` becoming the
   default after balance? (b) Should soldiers be able to build sites, or workers only? (c) Should carried ore drop
   on death for the enemy to take (adds risk, proposed yes)? (d) Is a flux-only economy right, or a second resource?

**As built (N6a, soldier gathering).** `shared/game/economy-data.js` (all numbers and texts, the `item.gather` record), `economy.js` (pure: `generateSeams`,
amounts, regrowth), `systems/gathering.js` (`match.gathering`), `bot-gather.js` (weights in `bots-roles-data.js` `BOT_GATHER`); client
`systems/gathering.js`; tests `tests/gathering.test.js`; the sim prints a `gathering (N.6a)` line and `--expect-end` needs a bot delivery. Choices where
the open questions stayed open (proposal defaults): (a) match option `settings.economy` `'gathered'` (default, N6a) or `'classic'` (no seams, no action); passive
income is NOT reduced yet (N6d). (b) Soldiers only gather; building by soldiers is for N6c. (c) Carried ore drops on death for anyone to take (yes). (d) Flux only.
Numbers: seams are `safe` (stock 600, chunk 25, regrow 0.9/s, two per side near the base), `flank` (800, 32, 0.8/s, two per side) and `camp` (1200, 45, 0.7/s,
two per side beside the nearest team-side camps, then outposts, 17-22 m from their centre, so inside a camp's aggro); the stock is in flux-worth of ore, so ore
delivered = flux paid, 1:1. Gather: item.gather, a 4 s cast within 5 m of a seam, broken by moving or any damage (the system also cancels on hits under the
action engine's 10 hp limit); it takes min(chunk, stock, room). Carry 100 (about 4 safe gathers); full = speed x0.85 (`playerStats`) and no sprint (the
`canSprint` hook: the system sits before `stamina` in `SYSTEMS` so bots obey it, the client gate reads `game.carryFull`). Delivery is automatic when within 8 m of
the own stronghold's edge. A death drops the load (lives 90 s, picked up by walking within 2.6 m, 40 live drops at most); the picker may be the enemy and pays their
own team. Payoff check (a safe loop of about 34 s per 100 ore): roughly 5 loads in 3 minutes, about 530 flux, against 2 extractors' 576 in the same time; a
risky camp seam pays more per trip (45 per gather). Seams use their own seed stream (`seed ^ ECONOMY.seedSalt`), validated for dry, flat ground and clearance from
bases, wells, nests, outposts and each other, and mirrored through the centre; they never move wells, nests, camps or outposts and add no flats to the terrain.
Bots: a poor team (flux below 330, after 40 s) sends up to 2 volunteers (a fixed roll on the bot id against role + style weights: supports and medics most,
tanks and breachers rarely) to the nearest safe or flank seam with no enemy within 38 m; a threat ends the job, a loaded bot heads home; guarded camp seams stay a
human choice. Sim, seed 3, 12 min: 88 gathers, 2035 ore delivered (170 flux/min) by 2 bots, none lost. Not built in N6a: the Depot structure (it needs a
structure kit, a build-menu entry, an AI placement rule and client models; the stronghold is the only drop-off, a candidate for N6d), a match-menu control for the
option (set `settings.economy` by hand for now), professions' gathering perks, and ore on the AI commander's plan. Seam stock regrowth is told to clients every 2 s.

**As built (N6b, hired workers).** `shared/game/workers-data.js` (numbers, state and order lists, texts, `BOT_WORKERS`), `systems/workers.js` (`match.workers`), the AI
commander's hiring in `commander.js`; client `systems/workers.js` (+ css), the `hire` / `wcmd` / `wk` messages (ARCHITECTURE table); tests `tests/workers.test.js`; the sim prints a
`workers (N.6b)` line and `--expect-end` needs a worker delivery (`--no-workers` switches them off for comparisons); smoke scenario `workers`. Only the Hauler exists (the
Builder of the proposal is the same body in N6c: `build` and `repair` are states of the machine and `buildRate` / `repairRate` are in the data, unused until then).
Numbers: hire 90 flux (no upkeep), cap 6 per team, 2.5 s between hires, hp 150, speed 6.4 m/s (a soldier jogs 8.5), carry 80, a 5 s gather per chunk at a seam within
4 m. A worker is a match entity `h<n>` (shots, splash, turrets and bots treat the other team's as enemies; bots see them like decoys). States: idle, goto, gather,
deliver, flee, build, repair. Orders (`wcmd`): auto (none: idle workers pick the nearest own-side safe or flank seam with stock >= 20 and no enemy soldier or Vey within 38
m, at most 3 per seam, so the guarded rich seams are never an auto choice), gather a seam (any seam, guarded included), goto (then holds), return (deliver, then hold),
hold, follow one of the team's soldiers (holds when it dies). Delivery: walking within 8 m of the stronghold's edge pays the carried ore as flux, as for soldiers; ore
gathered by workers uses the same seam stock (`match.gathering.seams`) and a killed worker's load drops as an ordinary drop (`gathering.drop`). Flee reflex: any
enemy hit sends the worker to the stronghold at x1.2 speed; it waits there until 4 s have passed without a hit and no enemy soldier or Vey is within 30 m, then resumes its
order. Vey: the alien brain does not know workers, so (like pets) aliens within reach hit them (`contact`, x0.8 damage; spitters at 18 m). A kill by a soldier pays that
soldier 15 credits. Fog: snapshots carry `[num, x, z, state]` rows only (hp comes as `wk hp` events to the own team); enemy rows go to a client only while its team sees the
worker (`match.vision.canSee`), soldiers get enemy rows within 240 m. Workers are not vision sources (a candidate for N6c). The AI commander (`BOT_WORKERS`): once its
opening has done 2 build steps and it has an own seam with stock, it keeps 2 workers, waits 8 s after a loss, and while a hire is due the build order saves 90 + 30 flux
for it first; it leaves them on auto (flee reflex included). Sim, seed 3, 12 min: 4 hired, 198 gathers, 3840 ore delivered (320 flux/min for both teams: about 80
flux/min per worker, below an extractor's 96); full matches at seeds 3 and 7 end at 20.8 and 21.1 min (without workers 21.3 and 26.4). Not built in N6b: workers
building or repairing, a Builder variant, box selection (click, shift-click, the panel and V select), Depots, worker upkeep, workers as vision sources, an escort command.

**As built (N6c, construction sites).** `shared/game/construction-data.js` (numbers, the Build action record, `BOT_SITES`, `BOT_BUILD`, texts), `construction.js` (pure: `builderRate`, reach and stand point), `systems/construction.js` (`match.construction`), the workers' build and repair work in `systems/workers.js`, the AI commander's planner in `commander.js`, `bot-build.js`; client `systems/construction.js` (labels, soldier prompt, selection-box buttons); tests `tests/construction.test.js`; the sim prints a `construction sites (N.6c)` line and `--expect-end` needs a site finished by workers (`--construction auto` runs the old rule); smoke scenario `construction`. Two small match hooks: `onPlaced(s, cost)` in `match.build` and `if (s.site) continue` in `updateStructures` (a site never advances by itself). Choices: (a) match option `settings.construction` `'sites'` (default) or `'auto'` (old automatic build, no pre-built opening); sites need workers, so with workers off or a classic economy the mode is `'auto'`. (b) Soldiers can build too: the Build action (`item.build`, listed within 5 m of an own site, a 2.5 s cast that repeats while the key is held, moving or a hit breaks it) counts as a builder at rate 0.5. (c) The stronghold, map outposts and anything added with `addStructure` stay as they were. Numbers: a site's progress per second is `sum(builder rates) / buildTime` (a worker's rate is 1, so one worker takes the structure's `time`); the first 3 builders count fully, each further one 0.55, at most 6 count; a worker works within 5 m of the edge and walks to 2.6 m; a site starts with 30% hp (rising to full), cancelling pays back 50% of what was paid (`s.paid`, through the `demolish` message or `construction.cancel`); no builder for 3 s = stalled (`site` events to the own team, the client shows "Needs a builder" and a bar). Repair: workers in the repair state restore 1.2% of max hp per second each (diminishing sum), free of charge. Orders: `wcmd` `build` / `repair` take a structure id (one order: a site is built, a damaged structure repaired, then the worker is auto again); idle workers on auto help the nearest own site (up to 4 per site, none with a hostile near, ore delivered first) and repair structures below 85% hp (one worker each, finished once started). The opening base (an extractor and a sentry, complete and paid for) is pre-built at the start and the AI commander's build order skips those two steps. The AI commander hires first (target 3 workers with sites, re-hire 8 s after a loss), queues a build only while open sites < living workers (1 to 4; none alive means none queued), keeps one worker gathering on an explicit order while it has 3 and flux is below 500, sends the nearest free workers (2 per site) to open sites oldest first, then 1 to structures below 70% hp, stays 150 s away from the spot of a site that was destroyed unfinished, and cancels a site that has had no builder for 120 s when it has no worker and cannot afford a hire. Bots: volunteers by a fixed roll on the id (supports, sappers, tanks a little; `BOT_BUILD`) help a site that has stood without a worker for 12 s, within 150 m, nothing hostile within 38 m, at most 2 bots per team. Sim (seeds 7 and 11, full matches): 26.8 and 26.4 min; seed 7: 113 sites placed, 83 finished (76 by workers, 7 by soldiers), workers still gather (211 gathers, 155 flux/min); seed 11: 139 placed, 69 finished. A Nano Mender still adds progress to a site directly (a soldier's tool, not the commander's), and structure territory still counts unfinished sites. Not built: a worker cap per site UI, builders shown in the site label by name, charging flux for repairs, Depots (N6d).

**As built (V.22, soldiers repair with E; owner request 2026-12-29).** The action `item.repair` is listed beside an own finished structure under `CONSTRUCTION.repair.below` of its health (stronghold included) when no site is in reach. It is held like Build (2.5 s casts that repeat; moving or a hit stops it) and repairs at `repair.soldier` = 1 worker's rate (1.2% of max health a second, with the shared diminishing rule), for the same flux as a worker; with no flux nothing is repaired. It ends by itself at full health. Repaired hp is reported once a second like the Nano Mender's, so it counts for contribution, feats and perk XP; it pays no credits. Where E also opens something (services, relay map, Vault) a press shorter than `CONSTRUCTION.tap` opens it and a longer one repairs (`game.constructionUi.shareKey`). Bots that volunteer to build also repair structures under 70% that nobody repairs, while the team has 60 flux. The speed and price are first guesses, not playtested.

**Owner decision 2026-12-11 (C.1): one economy, one construction mode.** The `classic`/`gathered` and `auto`/`sites` options are removed, with every setting, env var (`ECONOMY`, `CONSTRUCTION`), menu toggle, lobby field and sim flag that selected them. Match: **gathered** economy (seams, workers, `MATCH.strongholdIncome` 1.2, extractor income 1.0, `MATCH.startFlux` 560, now plain constants in `data.js`) and **construction sites** only (every structure a commander or the AI places is a site built by workers or soldiers; the stronghold and map outposts are not sites; the instant/auto build and the "no workers falls back to auto" rule are gone). Old clients that still send `economy`/`construction` in a create message are tolerated (`RETIRED_SETTINGS` in `server/lobby-data.js`: accepted and dropped); stale `starfall.economy`/`starfall.construction` localStorage values are never read. Tests that wanted instant structures use `opening: false` (a bare start) or `tests/helpers/sites.js` `finishSites(match)`; smoke uses an in-page `finishSites` that completes open sites. The notes below describe the options as they were built.

**As built (work animations, 2026-12-28).** Mining, building and repairing are seen on the soldier, not only on the cast bar: a pick that comes down once a second and
knocks chips off the seam, an arc welder led along the site in two seams, and the Nano Mender worked along the damage. The same moves run on every body, bots included, and on
the own hands in first person. `systems/work.js` puts who works and where in the snapshot (fog applies); nothing about the rules changed. Looks in `client/src/work-look-data.js`.

**As built (N6d, rebalance and bots; N.6 is complete).** Numbers in `economy-data.js` (INCOME, DEPOT, BOT_ORE, MATCH_OPTIONS), `data.js` STRUCTURES.depot, `bots-roles-data.js` BOT_GATHER (`minVolunteers`, `camp`), `construction-data.js` (`repair.fluxPerHp`, `rate.mender`, `mender.window`), `workers-data.js` (`auto.tripWeight`), `synergies-data.js` (the Terran entries); logic in `systems/gathering.js` (teamIncome, drop-offs, income and delivery stats), `systems/workers.js` (`goDrop`), `bot-gather.js`, `commander.js` (`workerTarget`, `orePlan`, `placeDepot`, `moveGatherers`), `systems/construction.js` (`assist`, repair cost), `rules.js` (depot placement, sites claim no territory); client `client/src/match-options.js`, the depot models in `structures.js`, key 0 in the build bar; server `ECONOMY` / `CONSTRUCTION`; tests `tests/economy-balance.test.js`, `tests/depot.test.js`; smoke `economy-depot`. Choices: (1) **Income.** In a gathered economy the stronghold earns 1.2 flux/s and an extractor 1.0/s (the gathering system scales `teamIncome`, so modules and perks still multiply on top) and a team starts with 560 flux instead of 450, so the opening (pre-built extractor and sentry, two hires, a first build) is no slower than a classic one; `classic` keeps 2 / 1.6 / 450 and has no seams, depots or workers. (2) **Ore Depot / Scrap Cache** (80 flux, 700 hp, 14 s, radius 3.2, max 3 per team, key 0, no territory of its own): it must stand within 32 m of an ore seam and then ignores the territory rule (any seam; the AI uses its own side's). A finished own depot is a drop-off like the stronghold (6 m from its edge): soldiers deliver on arrival, loaded workers and gathering bots walk to the nearest drop-off; a worker's auto seam choice weighs the loaded walk (`tripWeight` 0.5), so a depot beside a flank seam pulls workers there. (3) **Menu.** Economy (Gathered / Classic) and Construction (Sites / Auto) toggles under the solo options (remembered; Classic forces Auto); online the server reads `ECONOMY` and `CONSTRUCTION`. (4) **Bots.** Every team has at least 2 gather volunteers (its bots with the highest weight over their roll), which removes the "one team gathers nothing" cases of N6a-c. A gatherer may take a rich camp seam once the camp beside it is cleared and it can bring 1-2 escorts (idle team bots within 90 m whose second fixed roll is under their escort weight, tanks and damage most); escorts stand 7 m off the seam, fight (they do not ignore targets like a carrier) and leave when the gatherer's job ends. A gatherer walking its load to the stronghold may use a Recall Beacon like a trip home. **The AI commander's ore plan:** worker target 3 (sites) plus 1 while its flux is under 260 plus 1 per finished depot, at most 5; every 5 s it moves a worker on a gather order off a seam with an enemy soldier within 40 m, and after 5 build steps it places a depot (one per 45 s, within its open-site allowance) beside the nearest own flank or camp seam that is more than 120 m from its stronghold, has no drop-off within 70 m, no living camp within 50 m and nothing hostile within 45 m (a fixed sweep of spots, nearest the stronghold first). **Professions' gathering perk:** the N.8 table gives every Terran pairing `item.gather` cast 3.2 s (4 s base), the "quartermaster" niche; other pairings have none. (5) **N6c leftovers fixed:** a Nano Mender hit (beam or the mending action) on an own site makes its holder a builder at rate 0.5 for 1.2 s, counted with the other builders (diminishing returns), instead of adding progress directly (Nano Surge only heals hp, as before); an unfinished site (`s.site` with progress < 1) claims no territory (the client marks own unfinished structures as sites for its ghost); worker repairs cost 0.02 flux per hp (1000 hp = 20 flux; a broke team's workers wait). Sim (full matches, `--expect-end` now also needs a depot delivery): seeds 3 / 7 / 11 end at 25.6 / 26.1 / 26.1 min (before N6d: 22.8 / 25.5 / 27.0); gathered ore is 39-52% of a team's flux (passive 46-61%), workers deliver comparably on both sides (seed 3: 5268 / 4960; 7: 3216 / 4701; 11: 5286 / 5192), depots took 132-1885 soldier ore and 3771-4636 worker ore a match; repairs cost 410-422 flux a match. Escorted camp-seam jobs are rare (none on these three seeds in the final run, one with 200 ore on seed 7 in a tuning run; the unit test drives one): camps are seldom cleared near a poor team's idle bots. `--economy classic` (seed 7) ends at 21.1 min and `--construction auto` at 21.2 min. Not built: depots placed by soldiers (only the commander and the AI commander place them), a worker carry upgrade, a visible delivery ring around depots, per-profession (rather than per-race) gathering perks, a soldier gather order from the commander, the online menu choosing the server's economy (the server's settings decide).

### 17.8 Race x profession synergies (owner note, 2026-12-06; built in N.8)

**Review (code as of ed31818):** race and profession do not know about each other. Race gives body numbers (hp, speed,
jump, gravity, regen, size via `raceDef`, Terran `raceAr`) and a few stamina mods; professions give passives and actions
from `professions-data.js`. The only crossing is `mend.boost.lumen` (Lumen heal 1.5x) and the stamina tables. So every
pair plays as "race body + profession kit", and no pairing is obviously right or wrong (Graven Aegis is not better than
Terran Aegis in any way a player can feel; pets ignore race entirely).

**Design.** A data table `shared/game/synergies-data.js` keyed `race.profession`, each entry `{ tier, stats, tweaks }`,
applied through the existing `playerStats` hook and per-action parameters (no new rules engine). Three tiers:

- **Core (the obvious choices, always on, about +10% effectiveness in the profession's job):**
  Graven Aegis ("Immovable": the size penalty `raceDef` is waived and Iron Stance costs no speed, Second Wind heals more
  from the bigger frame); Lumen Beastcaller and Lumen Dronewright ("Link": the pet shares the owner's regen, summon cast
  is shorter, the drone mends as fast as a Nano Mender in Lumen hands); Kestrel Ravager ("Pounce": Frenzy speed bonus
  doubled, Rend reaches farther); Kestrel Deadeye ("Skirmisher": the ranged settle time is shorter, so it repositions and
  fires faster). Lumen Lifewright is core (owner decision): "Wired healer", the existing 1.5x Mending Touch boost moves into this table
  and Renewal also ticks 15% stronger.
- **Niche (hidden, conditional, rewards knowledge, up to about +20% when exploited, flat or slightly negative when played
  naively):** examples to tune, not a final list:
  Graven Ravager (rage: Frenzy trades the extra damage taken for damage scaled by missing hp); Graven Herald (a huge
  banner: Battle Chant radius +50%); Graven Lifewright (a tanky caster: heals and Resurrection are not broken by
  damage, only by stun); Graven Deadeye (entrenched: AR grows the longer it stands still, penalised while moving);
  Lumen Aegis (nano plate: regen doubles during Iron Stance, so it out-sustains between camp pulls); Lumen Herald
  (chants last longer); Lumen Ravager and Lumen Deadeye (overclock: ability cooldowns shorten as hp stays full);
  Kestrel Aegis (a kiting tank: Provoke range and leash, Iron Stance without the slow, but less hp); Kestrel Herald
  (pathfinder: Fleetfoot also doubles on the caster and its radius grows); Kestrel Lifewright (owner: rapid healer, "Quickhands":
  Mending Touch cast 1.2 s to 0.7 s and cooldown 20 s to 14 s, Renewal ticks every 1.1 s instead of 1.5 s, but each heal
  is about 20% smaller and Kestrel hp is low, so it needs constant movement and target switching to out-heal a
  Lumen or Terran Lifewright; heals while sprinting); Kestrel Beastcaller and Dronewright (the pet moves with the owner's
  speed). Each niche pair gets exactly one signature trick plus at most one small cost.
- **Terran (always a good, neutral, balanced option):** every Terran pairing gets a small flat bonus (about +3%
  profession effectiveness, e.g. 5% shorter profession cooldowns) and no trick and no cost. Terran is never the best
  pick for any role and never the worst; spread across all seven professions stays within about +/-5% of the field.

**Skill-gated, not hidden (owner decision):** every synergy, core and niche, is written out in numbers (the picker shows
the pairing's effects when a race and profession are selected, the player's stat sheet repeats them, the README lists
them), so players know a niche option exists and what it does. Core pairings are marked "natural fit". Niche ones are
not marked as good or bad: they are strong only when the trick is exploited (positioning, timing, movement, resource
management) and merely average when played like any other pair, so picking one is a skill statement. Numbers are
shown as plain deltas ("Mending Touch cast 0.7 s, heals 20% less").

**Bots and sim:** bots choose race by profession (core fit about 60%, niche about 25%, Terran or random the rest) via a
table in `bots-roles-data.js`; niche tricks must be passive or automatic so bots benefit without special AI. The AI-only
sim prints win rate and damage/heal share per race x profession pair; the target is core pairs +8 to +12% over Terran,
niche pairs -5 to +15% depending on use, Terran in the middle.

**Owner decisions (2026-12-06):** Lumen Lifewright is core; Kestrel Lifewright is a niche rapid-healer pairing; niche
synergies are visible and explained in numbers, not hidden. **Mismatch warnings (owner: yes):** the picker
warns on clear mismatches (for example Graven Deadeye, Graven Dronewright, Kestrel Aegis if it tests weak) with a short
line naming the cost in numbers ("slower than the field: -8% speed, hitbox +0.7 m, easier to hit"). The warning is
generated from the same table: an entry flagged `mismatch` in `synergies-data.js` carries its `warn` text, and a
balance test requires every flagged pair to measure clearly below Terran in the sim and every unflagged pair not to.

**As built (N.8a, data + rules + tests).** `shared/game/synergies-data.js` holds all 28 entries (`tier`, `name`, `stats`, `tweaks`, `text`, `trick`/`cost`, `mismatch`/`warn`); `shared/game/synergies.js` has the pure rules; the professions system applies them through `playerStats`, `actionCooldown`, the new generic `actionParam` hook (range, cast, cast break; wired in `actions.js`), `rangedSettle` and `modifyAttack`, and the pets system through `petMods` (copied onto the pet when it is called). The old `mend.boost.lumen` is gone: Lumen Lifewright is the table entry `fx.mendHeal: 1.5` (identical behaviour). Core: Graven Aegis, Lumen Beastcaller, Lumen Dronewright, Lumen Lifewright, Kestrel Ravager, Kestrel Deadeye. Niche (15): Graven Lifewright, Herald, Ravager, Deadeye (mismatch), Beastcaller, Dronewright (mismatch); Lumen Aegis, Herald, Ravager, Deadeye; Kestrel Aegis (mismatch), Herald, Lifewright, Beastcaller, Dronewright. Terran: 7 neutral entries, profession cooldowns x0.95. The `bonus` field (0.10 core, 0.03 Terran) is the design target the picker may show; the real effects are the tweaks. Deviations: Kestrel Herald's Fleetfoot grows in radius (21 m) and duration (8 s) rather than doubling on the caster; Lumen Ravager and Deadeye share Overclock (cooldowns x0.8 when used at 90% hp or more); Graven Aegis waives the size penalty as +2.5 DEF. N.8b (client): the menu Pairing panel, the in-match panel behind the profession badge and the action bar's effective cast, cooldown and range are built (`client/src/pairing-view.js`, `action-effective.js`). Not yet: the sim win-rate-per-pair table and the balance requirement on flagged pairs are N.8c.

**As built (N.8c, bots and balance).** Bots pick the profession first, then a race from `BOT_RACE` in `bots-roles-data.js`
(`pickBotRace`, one seeded roll: 60% a natural fit, 25% a specialist race that is not a mismatch, 10% Terran, 5% any race;
Herald has no core race and gives that share to its specialists). `tools/pair-balance.mjs` is the win-rate table: a squad
mirror on the duel arena (the subject plus a Terran Ravager against the same pair with a Terran of the subject's
profession, 24 seeds x 2 sides, about 3 minutes on 4 cores) prints win%, the difference to Terran, hp edge, damage,
kills and healing per pair, the race means, each pair's synergy share (win% minus its race's mean) and the targets;
`--matches N` runs full AI matches with races assigned round-robin (per pair: win%, kills/min, damage and healing share;
far too noisy per pair at a minute a match). Last squad table after the balance pass (win% over Terran; a row's standard
error is about 7 points): core Graven Aegis +12, Lumen Lifewright +17, Lumen Beastcaller +2, Lumen Dronewright 0, Kestrel
Ravager -6, Kestrel Deadeye -1; niche Graven Lifewright -7..-12, Herald +10, Ravager +17, Deadeye +22, Beastcaller +12,
Dronewright +10, Lumen Aegis +2, Herald -4, Ravager +2, Deadeye 0, Kestrel Lifewright +6, Herald -6, Beastcaller +4,
Dronewright -10; mismatch Kestrel Aegis -15. Race means: Graven 61%, Lumen 53%, Kestrel 46% (Terran 50 by construction).
The targets are only roughly met: the race bodies (`races.js`: Graven 225 hp, Kestrel 135 hp) move every pair of a race
by more than the synergies do, and the measurement noise is wider than the target bands, so tuning stopped there. A
race-body pass is the follow-up (outside the synergy table). In full matches (8 seeds) Kestrel is not behind (kills/min
Terran 0.04, Graven 0.11, Lumen 0.13, Kestrel 0.12), so the squad fight overweights hp. Balance changes (all in
`synergies-data.js`, texts and README regenerated): Lumen Lifewright Renewal x1.25 (was 1.15) and Mending Touch cooldown
18 s; Lumen Beastcaller bite x1.2; Lumen Dronewright drone hp x1.5 and shots x1.3; Kestrel Ravager +12% damage to soldiers,
+5% crit, Frenzy without its extra damage taken; Kestrel Deadeye settle x0.7, +10% AR, +4% crit; Graven Ravager Rage up to
+22% (was 30%); Graven Deadeye Entrenched +2%/s up to +5% (was 3%/s to 15%), -15% moving; Graven Lifewright cost 21 s (was
23 s); Lumen Aegis regen x1.35 always and Iron Stance 40% damage cut; Kestrel Herald Battle Chant x1.2 duration; Kestrel
Beastcaller and Dronewright lost their costs and gained pet damage (and drone hp). **Mismatch flags follow the
measurement**: Graven Deadeye and Graven Dronewright measure above Terran (the Graven body), so the flag is off for them;
only Kestrel Aegis stays flagged. `tests/pair-balance.test.js` checks the flag rule and a small fixed-seed sample (Kestrel
Aegis below its mirror, Graven Aegis and Kestrel Lifewright not); the full rule over all 21 pairs is the tool's check. The
Lumen Herald recall exception now lives in the table as `tricks.recallInCombat: { channel: 9, damageBelow: 12 }`
(`recall-data.js` derives `combatPairs` / `pairTricks` from it; a test enforces exactly one carrier); N.10's auto-focus
flag will be another `tricks` entry. Bot Recall Beacon (`BOT_RECALL`): buy with 600 spare credits (was 250), use from 55 m
(was 90) when below 95% hp (was 55%) with no enemy within 25 m (was 45). Purchases fell (18 to 3-15 a match by seed) but
uses stay at 1-6: a bot carrying one is "in combat" (damage in the last 8 s) about two thirds of the time, so the beacon
mostly dies with it; a reserve of 800-900 leaves some seeds with no recall at all (the sim gate needs one). Matching
purchases to uses needs a bot that disengages to recall, a behaviour change left for later.

### 17.9 Recall scroll: a consumable return to the stronghold (owner note, 2026-12-06; built in N.9)

- **What:** a loadout consumable ("Recall Beacon") chosen in the deploy/loadout window like grenades or the mender, one
  charge per life, listed with its price. On use (key or action-bar slot, `item.recall`), a 6 s channel starts and then
  the soldier is moved to their stronghold spawn (a visible ring and a rising column at the start and the end, audible to
  nearby enemies; the channel is shown as a cast bar). Data in `shared/game/recall-data.js`, a system `systems/recall.js`
  with a client half; all rules in `shared/`, validated on the server.
- **Not in combat:** use is refused with a reason while "in combat": the soldier took or dealt damage (to a soldier, alien,
  camp mob or structure) in the last 8 s, or is stunned. The channel is cancelled by taking any damage, a stun, death,
  or using another cast; moving does not cancel it. A cancelled channel does not consume the charge. The numbers (delay,
  combat window, cancel rules) are in the data file.
- **Price:** fairly expensive in the loadout window so it is not a routine early-game buy: about 180 flux (grenade 40,
  carbine 60, rail 160, launcher 200 for reference) and it needs the Nano Lab tier, so it appears around the mid-game.
  Bots and the AI commander budget treat it as a luxury (bots buy it only with spare budget).
- **One unique exception (owner): a race x profession combination may use it in combat** ("in combination" confirmed by the owner to mean "in combat"). Owner confirmed: **Lumen Herald** ("Beacon": the recall may be started in combat and is not cancelled by
  damage below a threshold, but the channel is 9 s instead of 6 s, and it takes the Herald's allies within 10 m with it
  only if they ask: no). It lives as a flag in the N.8 synergy table (`tricks.recallInCombat`), so it is one more niche
  synergy shown in numbers in the picker; exactly one entry may carry it (a test enforces it).
- **Bots:** a bot uses it when hurt and out of combat and its stronghold is far (the existing recall-home behaviour in
  `bot-roles.js`: `BOT_RECALL`), replacing the long walk; a Lumen Herald bot also uses it in combat when it would die.
  The AI-only sim prints recalls used, cancelled and refused.
- **Tests:** `tests/recall.test.js`: refused in combat and when stunned, window expiry, cancel on damage keeps the charge,
  arrival at the spawn, price and tech gating in the loadout, the single combat-exception rule, bot use.

### 17.10 Team communication, orders, field commanders and focus marks (owner note, 2026-12-06; built)

Original design (names and wording are Starfall's own). It extends today's commander order (`order`: attack, defend, move,
clear; `match.teams[i].order`, read by `bots.js`) and team chat (`chat` with `team: 1`).

**1. Callouts (bots and the AI commander talk).** A system `systems/comms.js` with `shared/game/comms-data.js` (phrase
tables per intent and per style, cooldowns, spam caps; deterministic from the match rng, no `Math.random`). Bots and the
AI commander post short team-chat lines when they commit to something: "Pushing the east well", "Falling back to heal",
"Camp pull at the ridge, need two", "Raid at the north gate, defending", "Need a healer". Rules: one line per bot per 20 s,
a team-wide cap, no line for routine movement, lines carry a tag (`intent`) so the client can filter them (chat tab
setting: all / orders only / off). Bots hear each other: a call for help, a rally or a defend raises the chance that
nearby bots join (a small, data-driven weight on their goal choice), so the lines are also the AI's coordination channel,
not only flavour.

**2. Commands people can give.** A fixed set, each a small intent `{ t: 'cmd', k, x, z, id }` validated on the server:
`attack` (a place or a target), `defend` (a place or structure), `rally` (gather here), `retreat` (fall back to the
stronghold), `hold`, `follow` (me), `focus` (see 4), `need` (help, heal). Humans issue them by a radial/quick menu key and
a ping on the map or minimap, and by typed chat phrases (`/attack`, `/rally`); bots and the AI commander can emit the same
commands (a field commander bot calls a rally), shown to the team as a marker, a toast, and a chat line. The existing
team order becomes the commander-level command and is kept.

**3. Following orders, and conflicts.** Bots (and AI team mates) usually obey a command from a human with their team's
permission: a data-driven obedience chance per style and profession (default about 85%, higher for the AI commander's
squad, lower for a bot mid-fight, below 30% hp, or already locked on a camp), and a bot that declines may say why in chat
("Can't, low on hp"). Conflicts: every command has a priority `commander > field commander > player > bot` and a
timestamp; a team keeps one *active command per scope* (a global order, plus one per squad/area); a new command of equal
or higher priority replaces the old one only after a short lock (about 6 s, so two people cannot flip it every second),
a lower priority one is ignored while a higher one is active and the sender gets "Commander order is active". Two humans
at equal priority: the later wins after the lock, and both see who gave it (name on the marker). Bots never override a
human command with their own; they only add to the call-outs.

**4. Field commanders and who may command.** The commander (human or AI) may appoint zero or more **field commanders**
(a command-bar panel or a per-player button on the scoreboard; AI commander appoints its best bot by rating); a field
commander can emit commands (their area/squad scope and a distinct marker colour) and keeps the role through death, until
the commander revokes it, they leave, or the match ends. The commander also sets the **command permission**: *everyone*, *field
commanders only*, or *nobody but the commander* (default: everyone). The setting and the field commander list are team
state (small, sent as events), validated on the server; commands from players without permission are refused with a reason.

**5. Focus marks (see an enemy others should fight).** Any player allowed to command (or any player, in "everyone" mode) can
**mark a focus target**: a hostile soldier, alien, camp boss or structure, by a key on the current target (Tab/click then
the mark key) or by the `focus` command. The mark is a visual identifier that follows the entity: a coloured chevron and a
ring above it with the marker's name, visible to the whole team through walls at range, a minimap blip, and one
active mark per marker, a team cap of 3, expiring after about 20 s or on death. Marks are server state (entity id, owner,
expiry; sent as `mark` events, not per snapshot). Teammates see it; bots with the target in sight and obedience pass
prefer it in their target choice (a data-driven weight in `bots.js` / `auto-attack.js`).
**Unique race x profession exception (like the in-combat recall):** exactly one pair automatically re-targets onto the
team's focus mark: **Kestrel Deadeye** (owner confirmed) (the spotter-sniper: fast reposition, long range), via a flag in the N.8
table (`tricks.followFocus`): their combat target switches to the marked enemy whenever it is in range and line of sight
(and the auto-attack option is on); everyone else sees the mark and must Tab/click it themselves. A test enforces that only
one pair has the flag. (Alternatives if the owner prefers: Terran Herald; Lumen Herald already carries the recall exception.)

**6. Protocol and files.** New messages (register in the ARCHITECTURE table): `cmd` (client to server: k, x, z, id),
`cmdinfo` (server to team: active command and its owner, an event), `mark` (client to server: id; server to team: id,
owner, until), `fcmd` (commander: appoint/revoke field commander, set permission), `team` extension for permission and
field commanders. Files: `shared/game/comms-data.js`, `systems/comms.js`, `shared/game/commands.js` (pure: priority, lock,
obedience), `bot-comms.js` (the bot half, Opus), client `systems/comms.js` with `comms.css`, the radial menu, markers and
the focus chevron in `client/src/systems/`; tests `tests/comms.test.js`, `tests/commands.test.js`, `tests/focus-mark.test.js`.
The AI-only sim prints call-outs sent, commands issued and obeyed or declined, conflicts resolved and marks used.

**7. Split.** N.10a data + pure command rules + permissions and field commanders + server validation + tests; N.10b
chat call-outs and the bot/AI commander half (Opus); N.10c client: quick command menu, pings and markers, command-bar
panel for appointing, chat filter; N.10d focus marks (server state, client chevron, bot target weight, the Kestrel Deadeye
flag after N.8a). Owner decisions: default permission is "everyone"; Kestrel Deadeye is the auto-focus pair (confirmed); audio cues for
commands are wanted later, as part of the audio package.

**As built (N.10a).** `comms-data.js` (command table, priorities, `lockSeconds` 6, expiry 90 s, max 2 field commanders, rate limits, obedience and
AI field-commander numbers), `commands.js` (pure: permission, shape check, conflict, rate window, seeded obedience roll), `systems/comms.js` (`cmd`,
`fcmd`, `cmdinfo`, welcome data, `match.comms` API with stats). Decisions: one active command per team for now (squad scopes later);
a higher priority replaces the active command at once, only equal priority waits for the lock; `focus` needs an enemy id (the mark itself is
N.10d), `follow` a living teammate soldier, clear camp / clear nest an explicit x, z (not yet checked against camp or nest sites); the existing
`order` message and `team.order` are untouched (bots read them), so commander commands are not yet mirrored into `team.order` (N.10b);
the AI commander appoints its best-rated bot (kills, assists, deaths, damage weights) and keeps the `everyone` permission; field commanders keep the
role through death and lose it when they leave. Bots issue none until N.10b; `npm run sim` prints a `comms` line.

**As built (N.10c).** Client only (plus the typed-id fix in `systems/comms.js`). `client/src/systems/comms.js` with `command-ui.js` (pure: phrase parsing,
menu choice to `cmd`, marker fade, chat filter, log lines; `tests/command-ui.test.js`) and `command-ui-data.js` (menu table, key, colours, labels).
Decisions: (1) the menu key is **hold `` ` ``** (`Backquote`, left hand; remappable as `commandMenu`; moved from `;` on owner request 2026-12-07, the soldier scoreboard took `;`): every letter key is already taken; digits 1-9 pick while it is
open, hovering and releasing also picks, and the point and aim are captured when it opens. (2) **Typed ids** fix the player/structure id clash found in
N.10b: `cmd.id` is `p3` / `s12` / an entity's own string id (or a number with `kind`); records and `cmdinfo` carry `idk`; `bot-comms` reads it so a bot
attacks the structure it was told to. (3) Minimap ping: command key held + click = Rally, right-click = Attack. (4) One world marker per scope
(team, and a dashed one for a direct command to me) following its target; while one is shown the older team-order marker steps aside. (5) The chat
filter hides bot lines by `kind` with CSS (`#chat-log[data-hide]`); people's lines always show; saved in `localStorage` `starfall.chatfilter`. (6) The commander's
panel opens from the "Commands: ..." chip above the chat (everyone sees the chip); soldiers see a diamond on field commanders in nameplates and the
scoreboard. (7) Audio cue hook: a `starfall:commandHeard` event on `document`.

**As built (N.10b).** `comms-lines-data.js` (line templates with a few variants each, team-relative place words, rate limits, answer and
call numbers, the AI commander's order mirror), `bot-comms.js` (pure-ish bot half: line fill and pick by the seeded comms rng, place
words, obedience answer with a decline reason, what an accepted command does, `cmdGoal` read first by `bots.js goal()`) and
`systems/bot-comms.js` (after `comms`; `match.botComms = { say, clear, stats }`). Lines are team `chat` with `kind` `callout` / `order` /
`ack` (one call-out per bot per 20 s, 3 call-outs and 6 lines per team per 10 s, acks skip the per-bot limit). Call-outs: camp, nest,
raid guard, retreat, recall, trip home, pushing a structure of its own choosing. Decisions: (1) **scopes** added to `systems/comms.js`:
a `to` field makes a *direct* command with its own slot per receiver (the team slot is untouched); a plain bot's command is a *call*
kept per sender and heard only by bots nearby (so bots never replace anyone's command, as §3 says); field-commander bots use the team
slot only while it is free. (2) The AI commander issues as role `ai`, priority 0.5 (above bots, below every person), so in solo play
a person can command the bots over the AI's standing order; its order changes (defend/move/attack) become team commands (`defend`,
`rally`, `attack`) and it gives its camp soldier `clearcamp` and its nest party `clearnest` as direct commands (the N.5b/N.5c
assignment code still picks them; the command is the announcement and an ack). (3) A person's team command: every living bot rolls
obedience; obeying bots leave their camp, hunt or raid guard and follow it (`bot.cmd`, for `BOT_COMMS.hold[k]` s at most, until
replaced, reached for a rally or retreat, or the one to follow is gone); two ack, one decliner says why (hurt, fight, camp). A direct
command is always answered. A *person commander's* command is also mirrored into `team.order` (rally → move, hold → defend there,
retreat → defend at the stronghold). The AI commander's own team commands are not rolled (bots follow `team.order` already).
(4) Bots call `need` (hurt in a fight with a medic on the team; medics nearby answer first) and `rally` (pushing an enemy structure
nearly alone); nearby bots get +0.1 and at most two join. `focus` is acknowledged but does nothing until N.10d. Typed `/attack`
phrases are left to the client (N.10c sends `cmd`). The sim prints a `bot comms` line.

**As built (N.10d).** `focus-data.js`, `focus.js` (pure), `systems/focus-mark.js`; client `systems/focus-marks.js`, `focus-ui.js`. (1) Mark key is **Alt+Q** (`markFocus`; bare letters are taken, Shift+Q is sprint); it marks the aim or fighting target, again clears. (2) A valid `cmd` focus places the same mark even when a higher-priority command holds the team slot (no refusal). (3) Bots add +45 to the marked target's score after one seeded obedience roll per bot and mark, and place their own marks (chance 0.35, cooldown 25 s). (4) Kestrel Deadeye (`tricks.followFocus`, one carrier enforced by test) switches its fighting target to the nearest mark in range and line of sight when chain combat is on, with a 4 s grace after leaving a mark by hand. (5) Ring has no depth test; the chevron is a DOM overlay. Not built: commander command-bar marking, AI commander marks. Sim seed 7: 70 marks, 19 targets killed, 51 expired (consider a lower bot chance); 0 auto-focus switches (no Deadeye on the roster).

**As built (L.1, K.1).** The human commander marks from the top-down view with Alt+Q or the Mark enemy button (the enemy under the cursor, else the last one clicked; again clears). The AI commander marks too (`CommanderAI.markThink`; numbers in `FOCUS.ai`: cooldown 30 s, none while the team holds 2, front range 60 m, base range 75 m), counted in the sim marks line. K.1: the command key is tap or hold for soldiers (`PRESS` in `command-ui-data.js`, tap under 0.25 s): a tap attacks the fighting target when in combat, else rallies at the soldier's position; a hold opens the menu, whose point commands use the soldier's own position (Attack, Defend, Follow and Focus still use the aim); the minimap ping and typed phrases are unchanged; the commander is unchanged. Commander keys: A/D turn the camera, Z/C strafe, Q/X powers, E clears the order.

### 17.13 Vision beacons and the fog of war (owner note 2026-12-08; built: server B.1, client B.2, AI B.3, exploration U.4)

**Owner note.** "The commander should not be able to see the whole map. Add an item that soldiers can place on the map that
reveals the map and events occurring on the map to the team. The enemy can destroy these items, so gameplay involves trying
to place them in trees, shrubs, etc. hidden from the enemy. Soldiers and commanders should see the general shape of the map,
but player indicators and events occurring should only be revealed if there is one of these items within range."

**1. What everyone always knows (the map shape).** The terrain, both strongholds (their place is part of the map), flux
wells, camp and nest sites, abandoned outposts. Global info stays global: scores and the scoreboard (kills, deaths:
`die` still reaches everyone, but without weapon or place when unseen), the roster, the match end, chat, threat level, perk
picks, alerts the game announces to all (the Tyrant waking). Own team info is never filtered: own soldiers, structures,
beacons, pets, team state (`team` with its order, flux, cooldowns), commands and marks. The enemy's `team` message loses its
`order` (the rest of it, tech and flux, stays as before: a later decision whether enemy tech should be hidden).

**2. Vision sources (what a team sees without any beacon).** A point is in a team's vision when it is within the radius of one
of its living sources (flat distance; no line of sight, so the test is cheap and predictable):

| Source | Radius | Why |
|---|---|---|
| Each living soldier | 80 m | about a carbine's reach plus a margin: a fight in front of you is always visible |
| Each living pet | 40 m | pets scout a little |
| Stronghold | 140 m | past its 75 m territory: the base is never blind |
| Field Relay (structure `beacon`) | 70 m | forward spawns see their surroundings |
| Turrets (sentry, cannon) | range + 15 m (55 / 83 m) | a turret always sees what it shoots |
| Any other own structure | 50 m | building or complete |
| Scout Beacon | 90 m | the item below |

Structures count as seen when the edge of their placement radius is in vision. **The commander has no sources of their own**:
the top-down view and the minimap show exactly what the team's sources show. Dead soldiers see nothing.

**3. Fighting gives you away.** An attacker (soldier, turret, pet attack via the attack hooks; any damage to a soldier or
structure) is revealed to its victim's team, and the victim to the attacker's team, for 3 s after each attack, wherever they
are (so a rail sniper at 120 m is seen while firing, and no one is shot by an invisible enemy).

**4. What is hidden outside vision (the filter).** The server filters per receiver team; the client never gets hidden data.
Snapshots keep only the enemy soldiers, aliens, enemy pets, enemy structure updates and turret aims in vision. Events: shots,
mends, action and ability effects, lunges, recall rings, projectiles and their explosions (an explosion of a projectile the
team was told about always follows it), commander powers of the enemy, heal zones, enemy spawns, pet arrivals and attacks,
alien attacks and hits, lures: dropped when unseen. Enemy structures: **known once seen** (sent as `sadd` then; the
enemy stronghold is known from the start); their hp and progress only while in vision; a known structure destroyed out of
sight stays as a ghost until its spot is seen again (then `sdel` with `boom: false`). Aliens: known once seen (`alienadd`
with its current hp); positions only while in vision. **Deferred events**: camp state (`camp`), nest state (`nest`) and loot
crates (`loot`) about unseen places are held and told when the place is next seen (the latest per camp, nest or crate).
Welcome: unseen enemies come with `pos: null, alive: false, hid: 1`; only known enemy structures and seen aliens and pets.
Not filtered yet (small leaks, see open questions): the camp and nest rows in the welcome (state at join), `alienwake`,
`petdel`, people's `target` answers by id.

**5. The Scout Beacon (the item).** Original name; a small dark spike with a faint lens.

| Number | Value | Note |
|---|---|---|
| Price | 35 credits per charge | cheap: vision is basic; no tech needed |
| Carried | 2 charges | lost on death (planted beacons stay) |
| Buying | at the stronghold services at once, or ticked in the loadout window (bought at the next spawn) | like the Recall Beacon |
| Planting | action `item.scout`, 1.2 s channel, broken by a hit of 10+ hp (the charge is kept); a ground point within 3 m (2 m drift allowed) or the soldier's feet | the hotbar shows it while a charge is carried |
| Placement | dry ground, no solid there, 30 m from the arena edge, 18 m from another beacon of the team | |
| Hit points | 60 | a few hits; splash (grenades, launcher, strikes) hurts it even unfound |
| Vision | 90 m around it | |
| Limits | 2 planted per soldier (a third replaces that soldier's oldest), 8 per team (refused beyond) | |
| Life | 300 s, then it burns out | 0 = no expiry |
| Destroying one | 15 credits to the soldier | |
| Leaving | a leaver's beacons go with them | |

**Low signature.** Planting is quiet (no `act` event to the enemy). The enemy finds a beacon only: any living enemy soldier
within 14 m; within 32 m with a clear line from the eye (1.6 m) to its top (terrain, structures and outposts hide it); an
enemy turret within its range with a clear line. Once found it stays known to that team for 4 s after the last sighting.
Only a team that has found it can aim at it (chain combat, turrets and bots too); splash still hurts it. So placing it behind a
ridge, in a hollow or behind ruins keeps it alive; trees and shrubs are client-side decoration today, so they do not hide it
yet (see open questions).

**6. Bots and the AI commander.** Bots perceive through the same filter (`bots.js perceive`: enemy soldiers, decoys,
aliens and structures must be visible to the bot's team; found enemy beacons within 40 m become targets). B.1 gives bots a
trivial default: a bot buys one charge at spawn with 250 credits to spare, and plants it on the approach, 110-260 m from its
stronghold toward the centre, when no team beacon is within 18 m. The AI commander still reads full state (B.3). The sim
prints a `vision` line.

**7. Settings.** `VISION.enabled` (data, default true); a match setting `settings.vision` (true / false) overrides it; the solo
match has the same fog (`VISION.sandbox`, true since U.4). With the fog off nothing is filtered and the item still works.

**8. Protocol.** `scout { op: 'want', on }` (client → match); `scout { k: 'state', want, n }` (own, on change); `vis { k: 'add',
b: [row] }`, `vis { k: 'del', id, why, by? }` (why: destroyed, expired, replaced, left, lost = the enemy no longer sees it),
`vis { k: 'hp', id, hp }`, beacon row `{ id ('v<n>'), team, x, y, z, hp, max, by (planter id), until (match time or null) }`:
own team always, the enemy only while it has found the beacon; `welcome.sys.vision = { on, r: { soldier, pet, beacon,
structure: { [type]: m } }, pad, scout: { cost, carry, channel, placeRange, hp, life, perSoldier, perTeam }, beacons: [row],
state: { want, n } }`. The client draws the fog from its own team's sources (own soldiers from snapshots, own structures,
beacons, pets) and these radii; an enemy, alien or pet missing from a snapshot is out of vision (hide it, or keep a faded
last-known marker). No per-tick vision data.

**Open questions for the owner.** (1) Numbers: 80 m soldier vision, 90 m beacon, 35 credits, 2 carried, 5 min life. (2) Should
trees and shrubs hide a beacon? That needs the tree placement in shared code (today `client/src/trees.js` and `flora.js` are
client-only, seeded); then "within 2 m of a trunk" could halve the enemy's sight range. (3) Hide enemy tech in the `team`
message too? (4) Should the commander's own top-down camera reveal anything (a small radius around the camera, or nothing as
built)? (5) Should a found beacon show on the enemy minimap (as built: yes, while found)? (6) Line of sight for soldier vision
(a cliff blocks it) is more realistic but costs ray casts every tick; as built it is radius only.

**As built (B.1).** `shared/game/vision-data.js` (all numbers and texts, the `item.scout` record), `vision.js` (pure: radii,
sources, point test, beacon detection, placement, buying), `systems/vision.js` (`match.vision = { on, visibleTo, canSee, seenId,
sources, beacons, detected, beaconById, place, plant, plantError, buy, want, n, stats }`), a generic match hook `filterMessage`
(every broadcast, welcome and snapshot per receiver), the bots' perception filter and default use in `bots.js` and
`systems/vision.js`, `tests/vision.test.js`. Client (fog drawing, beacon model and placement, loadout entry) is B.2; the AI
plan (where to plant, hunting beacons, the AI commander under fog) is B.3.

**As built (B.3, the AI half).** The AI never reads hidden state. `shared/game/ai-vision.js` keeps one team memory (enemy structures
as last seen with confidence falling linearly, destroyed-unseen structures stay as ghosts, soldiers and found beacons forgotten after
a while, camps remembered from the last sighting, an unseen camp assumed alive with 6 mobs); `systems/ai-vision.js` refreshes it every
0.5 s, gives the AI commander one flank scout per side, and drives bots: buy Scout Beacons at spawn (team cap on planted + carried),
plant at scored spots (low ground, rocks or ruins beside it, away from the lane, remembered turrets and camps; rewards new vision),
and hunt found enemy beacons. The AI commander counts only seen raiders, takes wave targets from memory, needs confidence >= 0.55 for
a strike (except the late stronghold strike) and sends the nearest free bot 45 m short of a target not seen for 70 s (`ai.scoutTrip`).
`bots.js`, `bot-camps.js` and `bot-comms.js` go through the fog or memory. `combat.js` refuses aiming at or engaging an enemy the
team cannot see with `'invalid'` (counted in `combat.stats.blind`). Numbers in `ai-vision-data.js`; API
`match.aiVision = { intel, goal, botState, errand, planted, stats }`; tests `tests/vision-ai.test.js`; `sim` prints an `ai vision (B.3)`
line. Trees and bushes are not in shared data, so "cover" means low ground plus nearby rocks or ruins. Bot recall buy reserve is
450 (was 600) because bots earn less under the fog.

**As built (U.4, exploration; owner reports 2026-12-11).** What a team knows of the map is a per-team **discovered set**. A location
(Brood camp, alien nest, Control Field, abandoned outpost, ore seam, flux well; the enemy stronghold and other enemy structures through
`known`/`sadd`) is discovered the first time its centre is in the team's vision (a soldier, structure, pet or beacon radius, plus the
location's own radius and `VISION.discover.pad`) and then stays a **remembered mark**: dimmed on the minimap, with no live state (a camp
is not "alive" or "cleared", a field has no holder or progress, a seam no stock, a nest no alive or dead look). The **live layer**
(positions, hp, holders, camp and nest state, ore stock, enemy dots) shows only inside current vision or a beacon, as before; the
news of a remembered place waits until it is seen (`camp`, `nest`, `ore stock`, and the holder of a field as a silent `fld { k: 'own' }`).
At the start a team knows its base area (the stronghold sees 140 m), so the minimap shows that and a faint shade elsewhere; the **explored
shade** is a 30 m grid of cells the team has had in vision (`VISION.discover.cell`), drawn into the same fog image the commander's terrain
uses (unexplored 0.86 fog, explored but out of vision 0.72, in vision clear).
**Server:** `match.vision.knows(team, kind, id)`, `.state()` ('live' | 'mem' | null), `.discovered(team)`, `.explored(team)`, `.discoverAll()`
(tests and tools); the welcome and `filterMessage` cut the camp, nest, field and seam rows to the discovered ones, `disc` events carry
new discoveries (rows only for what needs server data), `welcome.sys.vision.disc` carries the set and the explored cells (hex) for a
reconnect. The enemy stronghold is no longer known from the start (`VISION.discover.knownEnemyStronghold` restores it).
**Solo:** `VISION.sandbox` is now `true`: solo vs AI runs the same fog, the same filter in the in-page match and the same exploration;
that one switch (or `settings.vision = false` for one match) gives a fully visible solo map to tests and tools.
**AI:** bots and the AI commander plan only against discovered locations (`knows()` in `ai-vision.js`: camps, nests, fields, seams,
wells; `TeamIntel.enemyBase()` for the stronghold). Until the stronghold is found the wave and idle bots **search**: they walk to
`AI_VISION.commander.search.shares` of the way from their stronghold to the far side of the map (the map's direction is known, like the
minimap's fixed orientation; the base itself is not). The sim prints a `discovery (U.4)` line (discovered and explored share per team per
minute). Cost: first contact between AI teams comes later (first damage on seed 11 at 689 s, was 322 s).
**Known limits:** the client still derives the terrain and the seed-made map (wells, nests, outposts, fields, camp sites) from the seed,
so a modified client can compute where sites are (and the terrain flattens at them); what it cannot get is any server data about them
(rows, state) before discovery. The 3D pieces of undiscovered outposts are not hidden in the commander's view (undiscovered wells are); the `alert` banner text of a Control Field window names the field.

### 17.14 Redeploy at any spawn point (owner request 2026-12-08; R.1 built)

**Owner request.** "You should be able to enter stronghold and respawn at any valid spawn point. Similarly, there should be commander built forward spawn points that you can enter and respawn back at the stronghold."

**Rule.** A living soldier standing next to one of their team's spawn structures (the stronghold or a finished Field Relay) may redeploy: pick any other finished spawn structure of the team (stronghold from a relay, a relay from the stronghold, or between relays) and, after a short channel, they are moved there. It is a move, not a respawn: loadout, ammo, gear, hp and the Recall Beacon charge are kept and there is no respawn timer. Dead soldiers keep choosing a spawn point on the respawn sheet as before.

**Numbers** (all in `shared/game/redeploy-data.js`):

| What | Value | Why |
|---|---|---|
| Entry range | 10 m from the structure's edge | Same as the services screen. |
| Price | ¤ 25, paid on arrival (a cancelled channel is free) | Cheap, but not free: it is a shortcut worth about half a minute of walking, and bots need budget. |
| Channel | 4 s standing still | Short enough to use, long enough that a fight at the relay ends it. |
| Cooldown | 20 s after an arrival | Stops hopping back and forth to dodge a fight or farm the heal zone. |
| Not allowed | engaged on a target, or hurt or dealing damage within 6 s; stunned; casting; recalling | Same spirit as the Recall Beacon. |
| Cancelled by | damage, a stun, another cast, walking more than 1.5 m, death, the target or the origin being destroyed | |
| Not listed | spawn points closer than 40 m to where you stand, unfinished or destroyed ones | Walking is as good. |

**AI.** The AI commander already builds Field Relays (build order and cap 3 in `commander.js`; the sim shows how many were finished). Bots (`bot-redeploy.js`, called from the bots' slow think): a bot standing at a spawn structure (after a services trip, or when a new order arrives while it idles at base), out of combat, with the credits to spare, redeploys to the spawn point nearest its goal when that is at least 70 m nearer than its own position. It stands still while channelling.

**Client.** Alt+E (or plain E next to a relay; at the stronghold E stays the services screen) opens a small destination sheet; a bar shows the channel; a ring and column mark both ends. Protocol in `docs/ARCHITECTURE.md` (`rdp`). Tests `tests/redeploy.test.js`; `npm run sim` prints a `redeploy (R.1)` line.

### 17.15 HUD layout and movable windows (owner request 2026-12-11; built in U.1 and U.2, see the ROADMAP as-built notes)

**Problem.** Each HUD element positions itself with its own fixed offsets, so any new or tall panel collides with something (seen: Control Fields list over the target frame and the chat, combat log over the hotbar and the Control Fields list). The bottom row (action bar and weapon box, from x 168 across at 1280 wide) leaves no free space under the chat.

**Plan.**
1. **Regions, not offsets.** The HUD is laid out in named regions: top-left (target frame), left column (fields list, then log, then chat, stacked by flow, not by pixel), right column (kill feed, team window, minimap), top-centre (banners, score), bottom-centre (vitals, action bar, weapon box, never shared), centre (prompts). Panels are placed into a region and stack in order, so two panels cannot overlap; a region that runs out of room collapses its lowest-priority panel to its title bar.
2. **Movable windows.** The optional windows (combat log, team window, Control Fields list, chat, kill feed, stronghold sheets that are not modal) get a title-bar handle: drag to move, snap to the viewport, region edges and **other windows** (edges and corners attach with a small snap distance and gap so windows tile cleanly; a guide line shows the snap while dragging; holding Alt disables snapping; owner request 2026-12-11), clamp inside the viewport and away from the bottom-centre block, collapse button, optional resize for the log and chat. Positions are saved per profile and per viewport class (desktop, phone landscape, phone portrait). A "Reset layout" button sits in the Controls screen; on touch devices windows move only after an explicit unlock so a swipe never drags one.
3. **A test that fails on overlap.** `tools/hud-overlap.mjs` opens every optional window at the listed viewport sizes and fails if any two visible HUD boxes intersect or one leaves the viewport; it runs in smoke (U.3) so the next panel cannot regress this.
4. **Rules for new panels.** A new panel declares its region and priority in one place (`hud-layout.js`), never its own `position: absolute` coordinates.

### 17.16 Ready-made character base and sci-fi gear (owner request 2026-12-11; superseded by our own soldier models, ROADMAP V.9)

The owner dislikes the generated race models and prefers existing assets. Direction: Quaternius Universal Base Characters (CC0 per the pack page) plus the Universal Animation Library on one humanoid rig, with our own sci-fi armour, helmets, packs and weapons added as bone-attached parts (procedural or Blender-modelled). Races differ by body proportions (the base ships Superhero, Regular and Teen proportions), scale and armour; factions by palette and trim. Open points the spike answers: separate body parts or one mesh (hiding skin under plates), bone names and sockets, triangle and file budget, quality of the clips for melee and death, and whether the Graven and Kestrel silhouettes work on a human rig. Licence: only CC0 assets may be committed to the public repo; Quaternius Asset Licence v1.0 assets (no redistribution as assets) are fetched by script and kept out of git, and the built game files that incorporate them are a Product (allowed). Record every asset's source and licence in `docs/ASSETS.md`.

Other ready-made art, all found on Quaternius pack pages (CC0, glTF) unless noted: **vegetation** from Stylized Nature MegaKit (116 models, 40 trees; decided, Q.6); **creatures** from Ultimate Monsters (50 animated) and the Sci-Fi Essentials Kit enemies (eye drone, quad shell, trilobite) (Q.7); **guns** from Sci-Fi Modular Gun Pack (78 modular parts and assembled guns) and the Essentials Kit guns (pistol, revolver, rifle, sniper) (Q.8), mapped by weapon id to parts and sockets in data; **melee** from CC0 packs on itch.io and the Quaternius Modular Weapons Pack (medieval; Blender conversion to glTF), with the sci-fi energy edge added in code because no free sci-fi blade pack exists (Q.9); **props and pickups** from the Essentials Kit (crates, barrels, lockers, grenade, mine, health pack) (Q.10). The Modular Sci-Fi MegaKit (277 grid-based interior pieces) is for corridors and rooms and does not suit outdoor base building. Buildings and the stronghold stay procedural for now: no ready-made set matches our structure types. Gameplay data (hit boxes, stats, timings) never changes because of a model swap.

### 17.17 Aim mode: first-person shooting beside tab-target (owner request 2026-12-12; built in Track A)

*Since 2026-12-23 this is the only way to fight (§16.9): the match option, the switch and its delay, and everything about mixed modes below are gone. Shot
validation, lag compensation, hit feedback and the bots' aim still work as described.*

Tab-target (§16) stays the base combat model. **Aim mode** adds a true first-person shooter way to fight next to it.
Each player picks their mode and can switch during a match. Aim mode takes more skill, so its hits deal a little more damage.

**Owner decisions (2026-12-12):**
- **Damage bonus +10%** on aim-mode hits (`AIM.damageBonus = 1.10` in `aim-data.js`; tuned later from playtests).
- **First person only.** Aim mode always uses the first-person camera. The narrower view of the field is part of the trade.
- **No hit roll** in aim mode to start with: a shot hits whatever `match.trace()` hits, and a miss is the player's own miss.
- **Per-match option** `settings.combat`: `'choice'` (default: each player picks and may switch), `'tab'` (tab-target only) or
  `'aim'` (aim mode only). Solo and the lobby's match settings expose it like the other options (§5).

**Rules.**
- **Keys (owner 2026-12-12):** the toggle defaults to **Alt+`** (beside the command menu, which stays on `` ` ``); both go into the
  rebindable key table (`keybinds.js`; the command key is hardcoded in `command-ui-data.js` today). In aim mode **A/D strafe** and the
  mouse turns (standard shooter layout, mouse-look always on under pointer lock); tab mode keeps A/D turning and Z/C strafing.
- **Switching:** the toggle key works when `settings.combat` is `'choice'`. A switch takes `AIM.switchDelay`
  (about 2.5 s, no firing or casts during it) and cannot start during a cast. This stops players flipping modes shot by shot.
  Switching from tab keeps the aim target (§16.8) as a highlight. Switching from aim leaves combat.
- **Firing:** in aim mode the left mouse button fires the held weapon at its normal attack interval, ammo and reload. The client sends
  `shot { o, d, ts }` (origin, unit direction, client time). The server checks the origin is near the player's eye (`AIM.originSlack`),
  the weapon's attack interval and ammo, and `d` is a unit vector. It then rewinds soldiers and creatures to the shot's time
  (lag compensation, at most `AIM.maxRewind`, about 250 ms) and calls `match.trace()`.
- **Damage:** a hit deals the weapon's normal damage roll × `AIM.damageBonus` × the usual multipliers and mitigation. A head hit (the
  `head` flag `trace()` already reports) is a crit at the normal crit damage. Aim-mode shots skip the AR/DEF hit-chance roll and the DEF
  movement and cover bonuses, because aiming already pays for those (a running target is harder to aim at and cover blocks the ray).
- **Mixed fights:** the attacker's mode decides. A tab player attacking an aim player rolls as in §16.3; an aim player's shot at a tab
  player uses the ray.
- **Weapons:** scatter fires `AIM.scatterPellets` rays in a cone, each carrying a share of the damage. Launcher and grenades fire their
  projectile along the aim direction and splash where it lands. The Nano Mender heals the friendly under the crosshair. Melee swings hit
  the first target in a short cone in front (`AIM.meleeCone`, range from the weapon).
- **Action bar:** works unchanged. Targeted actions take what is under the crosshair (within the action's range), else the aim target.
  Rail *Aimed Shot* and similar casts fire along the crosshair when the cast ends.
- **Structures** are hit by the ray like anything else (they are never "missed" in tab mode either).
- **HUD:** pointer lock, a crosshair, hit markers (hit, head, kill), and a mode indicator next to the Combat button. Phones default
  to tab; aim mode on touch is allowed but not tuned.

**Bots.** Bots can use aim mode (codebase rule: every mechanic works for bots). A bot in aim mode fires real `shot`s through the same
server path, with a skill model in data (`AIM_BOT`: reaction time, aim spread growing with range and target speed, tracking lag, head
aim share). Bots choose a mode by a fixed roll on their id (`AIM_BOT.share`) when the match allows a choice. The AI-only sim prints
damage per mode, so the bonus can be compared with tab play.

**Risks.**
- **Cheating:** browser aimbots are easy to write and the bonus rewards them. The server validates every shot, rate-limits, and logs
  accuracy and head-hit rates per player (`AIM.flag` thresholds) for review. Keep the bonus modest.
- **Balance needs humans:** bots are not people, so the sim only checks that aim mode works and is in range. The bonus is tuned from playtests.
  Rough comparison: tab expected damage = hit chance × damage; aim = accuracy × damage × 1.10.
- **Netcode:** without rewind the game feels wrong (other soldiers are drawn about 100 ms in the past at 20 Hz snapshots). The position
  history is about 1 s per soldier and creature, kept on the server only.

**As built (A.1).** Aim-mode actions also skip the hit roll and get x1.10, not only shots. Aim mode ignores the ranged settle rule.
A cloaked soldier beyond reveal range is a miss. An `action` message may carry the aim direction `d`, and the server picks the target
under the ray. The switch completes on a timer and leaves combat in both directions, keeping the aim target. Per-player accuracy is in
`match.aim.stats` and `report()`.

**Owner decision 2026-12-13:** bots' aim mode is spread evenly per team and across professions (same aiming count per team, round-robin
over professions), replacing the per-id roll (A.3b).

**As built (A.3).** Bots aim with a skill model (`bot-aim.js`, `AIM_BOT`): reaction time, flick error, tracking lag, spread by range and
speed, head share; 40% of bots aim, rolled once on their id. At default skill aim bots deal about the same damage as tab bots (sim
ratio 1.06 to 1.15), hitting about 20% of shots against tab's ~70% roll.

**Protocol (to register in ARCHITECTURE when built):** client `aimmode { on }`, `shot { o, d, ts }`; server `aimmode { id, on, at }`
(mode change event, so other clients can show it), shot results through the existing `hit` event with a `head` flag.

### 17.18 Gear overhaul: body slots, item art and a paper-doll window (owner request 2026-12-14; built in Track G)

The owner's view after playtesting: the draft window doesn't say what an item is (armor, program, implant ...). The whole gear
experience needs an overhaul: a better-designed gear window, more armor pieces mapped to parts of the body, a body
silhouette with items placed where they are worn, distinct artwork for every item, and armor that visibly changes the
character. Owner decisions (2026-12-14): **6 armor pieces**, **implants in fixed body sockets**, and **item art rendered
from 3D models for armor plus hand-authored SVG for everything else** (free tools only, no AI images).

**Slots (replaces §3.3's single armor slot and two free implant slots).**

| Group | Slots | Notes |
|---|---|---|
| Armor | head, shoulders, chest, hands, legs, feet | Each armor item is one piece with a `piece` field. A full set of one tier gives about what one armor gives today: each piece's stats are its share (`ARMOR_SHARE` in data, e.g. chest 0.30, legs 0.20, head 0.15, shoulders 0.15, hands 0.10, feet 0.10). Today's 8 armor bases become 8 armor **families** (Weave, Aegis, Scrap Mail, Rig, Graven, Kestrel, Lumen, Sapper), each with all 6 pieces. Mixed sets are allowed; an optional set bonus at 4 and 6 pieces of one family is a data knob (off by default). |
| Implant | cortex (head), optic (eyes), spine (back) | Every implant names one socket. The current 10 implants are assigned to sockets in data (3–4 each); a third implant raises power, so implant values get a trim factor in data, set by the balance pass. |
| Weapon mod | 2 | Unchanged, shown under the weapons they fit. |
| Program | 1 | Unchanged. |
| Utility | 1 | Unchanged. |
| Pack | 6 | Unchanged. |

**Gear rating and budgets.** Armor piece rating = the tier rating × its share, rounded in data so a full set rates about
what one armor rated. Match budgets (§5) stay comparable. Bots' generated gear (§5) fills pieces and sockets up to the
budget, matching their style.

**Old items.** A migration turns each stored armor item into the chest piece of its family (same tier and traits, stats
re-scaled to the chest share). Each stored implant gets its family's socket. Nobody loses an item.

**Item art.** Every item base has its own icon.
- Armor icons are rendered from the piece's own 3D model (the same parts the character wears) by a build script into a
  committed icon atlas.
- Implants, programs, mods and utilities get hand-authored SVG icons (own work, in code), one per base.
- Tier shows as frame colour plus a pip count. Faction shows as a corner badge.
- Icons are used everywhere an item appears: gear window, pack, draft, locker, vault, workshop, loot crate prompt, kill
  feed of drops.

**Gear window (paper doll).**
- The centre holds a body silhouette of your race. The 6 armor slots sit on the head, shoulders, chest, hands, legs and
  feet, and the 3 implant sockets show as small nodes on the head, eyes and spine.
- The right column holds weapons, each with its fitted mod slots, then program and utility. The pack grid is below.
- Hover or tap shows a card: icon, name, kind and slot ("Armor · Legs", "Implant · Optic"), tier, faction, traits with
  values, gear rating, the weapon it fits, and a comparison with what is worn in that slot.
- Drag or click to equip, with the tier and zone rules of §4.
- Phone layout: the silhouette above, the lists below.

**Draft and other item lists.** Every card shows the icon, kind and slot, tier, traits, rating and an "upgrade / sidegrade"
hint against what you wear. The same card component is used in draft, locker, vault, workshop and loot prompts.

**Armor on the character.**
- Each worn piece swaps the plates of its body part (Q.3 sockets) for that family's shape: Graven heavy, Kestrel fins,
  Lumen glow lines, and so on.
- Tier changes trim and emissive (Q.5).
- An empty slot shows the bodysuit.
- Other players see your worn pieces: equip changes go out as an event, and the welcome carries them. They are not in
  snapshots.
- Bots wear what they have.

**Camp farming (owner request 2026-12-14).** More gear slots need more drops, and the owner wants them to come mostly
from the camps, so farming camps becomes a profitable activity. Nests stay objectives, not loot sources. All numbers
live in `camps-data.js`; the starting values below are for the balance pass to tune.
- **More and better drops.**
  - Small mobs: the drop chance rises from 10% to about 30%.
  - Camp boss: always 2 items (one at Tier 1–2 and one at Tier 2–3), plus the existing chance at Tier 3–4.
  - Armor pieces get extra weight in camp loot, since there are now 6 slots to fill.
- **Camp signature.** Each camp gets a seeded armor family and two favoured pieces (for example "Kestrel: legs and
  feet"). Its loot leans toward them, and the map marker's tooltip shows them, so players can plan routes to finish a
  set. Mirrored camps get the same signature, so neither team is favoured.
- **Camp tiers.**
  - Camps farther from both strongholds have higher threat and better tier weights.
  - The camps by an outpost are tier 2, and the open-land camps far from both bases are tier 3.
  - The tier shows on the marker.
- **Faster respawn.** 420 s becomes about 240 s, so a route of 3–4 camps loops.
- **Clear streak.** Each time one team clears the same camp again in a row, the boss's chance at Tier 3+ rises by a
  step, up to a cap. The streak resets when the other team clears that camp. This rewards holding a farming route and
  makes contested camps worth fighting over.
- **Separate budget.** Camp items have their own per-match cap in each budget band, so camp loot does not eat the kill
  and supply drops. Fresh matches get the most camp loot and Veteran the least but best (the §5 logic).
- **Bots farm.** Bot camp interest (`bot-camps.js`) weighs the signature against the bot's empty or weak slots, the
  camp tier and its distance. The AI commander may send a farming squad when the team's gear rating is behind. An
  AI-only sim reports camp clears and camp items per team.

**Balance pass (G.5, 2026-12-17).**
- **Full sets vs single armor:** `ARMOR_SHARE` (`0.30 / 0.20 / 0.15 / 0.15 / 0.10 / 0.10`) reproduces the old single-armor stats (`v ** share` / `v * share`) and gear rating within 0.1 across tiers.
- **Implant trim:** `IMPLANT_TRIM` tuned from `0.85` to `0.75` (`3 × 0.75 = 2.25×`, +12.5% over the old 2-slot cap instead of +27.5%).
- **Set bonus:** `ARMOR_SET_BONUS.enabled` remains `false` so mixed sets from different camp signatures stay viable without adding power creep.
- **Camp vs supply share:** `CAMPS.loot.mob.chance` raised `0.30 → 0.35`, `boss.chance` `0.40 → 0.50`, and supply crate intervals paced (`150 / 180 / 210 / 240 s`, Fresh `items: [1, 2]`). Sims (`seed 7`) across Fresh (`0`), Skirmish (`8`), and Veteran (`24`) yield 23, 34, and 24 camp items (5–7 camps cleared) and keep bots near budget (`8.2`, `11.4–13.3`, `23.3–27.0` avg rating).

### 17.19 Melee duels and frame progression (owner request 2026-12-22; A, B, C, D and F built; E replaced by §17.20)

The owner wants the arc and the melee of Savage XR: a quick, weak starting body; a stronger one when the commander's tech allows;
a slow, powerful one late; duels decided by blocking; ranged weapons that matter without taking over. Rules and feel only: names,
art and numbers here are our own.

**What the reference does** (official unit, weapon and gameplay pages; community wiki; older S2 Games unit page)

| | Tier 1 | Tier 2 | Tier 3 |
|---|---|---|---|
| Player price (gold) | free | 2500 | 4000 |
| Needs | nothing | stronghold level 2 + research | stronghold level 3 + research |
| Health (wiki, XR) | 250 | 400 | 550 |
| Health (S2 page, original game) | 250 | 500 | 1000 |
| Damage / attack speed rating (S2 page) | 50 / 7 | 80 / 5 | 120 / 3 |
| Ranged weapon price at that tier | free | 250 | 500 |

- All three human bodies have the **same speed rating** (7/10) on the S2 page. The heavy one is slow in its *swing*, not its legs; its swing is wide.
- The middle body has the best melee damage over time; the heavy one trades that for health and reach.
- A block stops the hit and **briefly stuns the attacker**; the blocker cannot walk meanwhile. Exact timings: not found.
- Everyone always carries a melee weapon, plus at most one ranged weapon, with limited ammo.
- The upgraded body costs about ten times the upgraded gun, and is lost on death.
- Free bodies stay useful: they build and mine best, and a skilled one can beat a heavy ("not easy, but doable").

**Where Starfall differs** (measured 2026-12-22 on `fe008c6`)

1. **No defence to time.** Nothing blocks or parries. Stagger is a rolled stun on a 14 s cooldown.
2. **A hit means little.** `COMBAT.pvpDamage` 0.22 leaves an Arc Blade hit at 5% of a Terran's health: 21 landed hits to kill.
3. **Melee loses on paper.** Sustained auto-attack damage on a soldier per second: Service Blade 2.7, Arc Blade 4.2, Breaker 5.8;
   free pistol 4.9, carbine 7.0. (Melee specials narrow this in real duels.)
4. **Melee replaces the gun.** It uses the primary slot, so a rifleman has no answer up close.
5. **Tech is over early.** AI matches (seeds 7, 11, 23) run 24 to 30 min; Armory, Nanotech Lab and Siege Foundry are all up by 3:51 to 5:14.
6. **No body tier.** Health comes from race (135 to 225) and profession, fixed at join. Later power is private (perks, gear) and hard to read on an enemy.
7. **Soldiers rarely fight soldiers.** Same three matches: 204 of 249 soldier deaths (82%) were to the Vey, 37 (15%) to enemy soldiers.

**A. Guard and committed swings** (new system `guard`, extends `melee`)
- Every melee swing has a visible **windup**, then lands on whoever is in reach and in front at that moment. No hit roll for melee
  in either combat mode: guarding and footwork are the defence. AR against DEF becomes a small damage modifier (at most ±15%).
- **Guard** (hold a key): covers a 120° front arc, stops you walking, drains stamina. A guarded swing does 15% damage and
  **staggers the attacker**, opening a counter-hit. Sides and back are open. A guard held over 1.2 s still reduces damage but no
  longer staggers, so it must be timed, not held.
- Guarding also halves frontal ranged damage, at a stamina cost per hit.
- Lunge stays the gap closer and the way round a guard. Stagger becomes a **guard break**: slow, obvious, beats a held guard, loses to a swing.
- **Latency:** the server rewinds a guard press by up to `AIM.maxRewind`, as aim shots already do. The shortest windup is 0.45 s, or online players could not react.
- Vey melee attacks use the same windup and guard, so fighting creatures teaches duelling.

**B. A melee weapon for everyone.** Pistol, one optional ranged primary, and the frame's own melee weapon, on a one-key swap.
Service Blade, Arc Blade and Breaker become the Light, Medium and Heavy melee weapons. The Breach Ram stays a bought primary.

**C. Three frames, chosen at each deploy, paid in credits, lost on death**

| Starting values (Terran) | Light | Medium | Heavy |
|---|---|---|---|
| Unlock | always | Stronghold II | Stronghold III |
| Price (credits) | 0 | 150 | 350 |
| Health | 160 | 220 | 290 |
| Damage to a soldier per melee hit | 28 | 38 | 54 |
| Windup / interval (s) | 0.45 / 1.3 | 0.55 / 1.6 | 0.8 / 2.4 |
| Stagger suffered when guarded (s) | 0.9 | 1.1 | 1.5 |
| Jog speed | 100% | 97% | 90% |
| Sprint cost | x1 | x1.1 | x1.4 |
| Special | gathers and builds 25% faster, captures normally | best melee damage over time | wide swing hits several; cannot hit what hugs it |

- **Race** becomes a modifier of about ±10% health instead of 135 to 225; Graven would otherwise be a free Medium. **Profession** is unchanged and works in any frame.
- Perks and gear together are capped at +25% health and +25% damage, below one frame step, so the frame is what you read on an enemy.
- Frames must be recognisable by silhouette at 40 m, with the frame shown on the target plate and team window.
- A kill pays a bounty of 25% of the victim's frame price, so feeding Heavies costs the team.

**D. Commander tech that lasts the match**

| Step | Cost (flux) | Needs | Target time | Opens |
|---|---|---|---|---|
| Stronghold II | 600, 60 s | Armory | 6 to 8 min | Medium, Scattergun, Breach Ram, Siege Launcher |
| Stronghold III | 1200, 90 s | II + Nanotech Lab or Siege Foundry | 13 to 16 min | Heavy, Rail Lance, Bastion Cannon |

Lost tech buildings close what they opened for *new* deploys only. Tier II should tempt a commander away from turrets and wells;
if everyone always rushes it, the price is wrong. Announce it to both teams: the enemy's next tier is a threat to answer.

**D as built (2026-12-29).** The tiers are research at the stronghold (`hold2`, `hold3` in `production-data.js`), at the costs and times
above; the team's tech set carries them and the `req` lists name them. The second unit needs II and an Armory, the top unit III and an
Armory, the Breach Ram II, the Bastion Cannon III (both also the Siege Foundry). **The guns are not tied to tiers:** since §17.20 the
Scattergun, Rail Lance and Siege Launcher belong to profession ranks, and stay on buildings and ranks. `tier` messages and the parts in
`client/src/stronghold-tiers.js` show each stronghold's tier to everyone. The AI commander saves for both (`commander-war-data.js`).
Measured on 8 AI matches (seeds 3, 5, 7, 11, 13, 17, 23, 31): II up at 6 to 11 min (median 8), III at 13 to 22 (median 16), all
matches ended, mean length 30 min (33 before, same seeds).

**E. Ranged keeps its place.** Keep the settle rule. Add **limited reserve ammo** (about 3 magazines, refilled at the stronghold,
relays, Vault and from kills). Raise ranged damage to soldiers about 25% (0.22 to 0.28) so a volley matters, with prices of 0, 60
and 120 credits by tier. Intended rule: ranged wins beyond about 20 m or with a teammate in front; melee wins once it arrives.

**F. Bring soldiers together.** Target: at least half of soldier deaths to enemy soldiers in the AI sim. Fewer creatures near the lanes,
lower Vey damage to soldiers, more bots sent to open fields. Do this after A to C, or players meet more often in fights that are not yet fun.

**F as built (M.4, 2026-12-23).** The owner raised the target: 75 to 80% of soldier deaths to enemy soldiers, the rest to camp bosses, not
their adds. Creatures and camps are weak and unsocial: a place to build charge and find gear before an assault. Older creature, camp and
nest numbers elsewhere in this document are superseded by the data files.
- *Creatures* (`aliens-data.js`, `nests.js`, `camps-data.js`): less health, far less damage to soldiers (structure damage kept through
  `structMul`), shorter aggro, 5% per threat step instead of 12%, help only from a mate within 5 m. The camp boss wakes when hit, when its
  whole ring is dead, or up close; its reflect is unchanged, so the ring still has to be cleared. Creature kills pay 12 charge, bosses 40.
- *Assaults* (`commander.js`, `ASSAULT` and `WAVE` in `bots-data.js`): from 7:00 and every 3.5 min the AI commander gathers everyone but a home
  guard at a rally point and pushes together. Members leave fields, ore and camps. The fallen do not trickle after it.
- *Home alarm* (`HOME_ALARM`): two enemies seen at the base, or one hitting it, call everyone home, also from fields, camps and an assault;
  defenders go at the attacker they see. Without it two assaults passed each other and a base fell at 11 minutes.
- *Measured* (12 AI matches, 5 soldiers a side): 77% of soldier deaths to enemy soldiers (51 to 89% a match; 5 to 22% before), 7% to camp
  bosses, about 16% to everything else; matches 20 to 26 min.
- *Fields:* every second window is the centre field (`WINDOWS.centreEvery`); bots answer fields up to 700 m away.
- *Bots that never arrived:* bots got stuck on their own gate walls (now exact in `nav.js`; gate gap 7 m), took camp creatures for raids on
  the base, and froze beside camps (`campAvoid`).
- *Units:* `UNIT_CAP` and `BOUNTY` in `units-data.js`, applied in `systems/units.js`.
- *Hive Surge:* structures take +1.5 per 90 s step instead of +0.75, because soldiers fighting each other lengthened matches.

**Paper check.** A simple model of A and C (4000 fights each; guard read chance 30% average, 55% skilled; no movement, races, perks or gear):
equal fights last 11 / 13 / 18 s of contact (Light / Medium / Heavy). An average Light beats an average Medium 15% and an average Heavy 2%;
a *skilled* Light 41% and 17%; two average Lights beat an average Heavy 63%. Steeper steps (health x1.6 / x2.2, as in the reference)
gave a skilled Light only 8% against a Heavy, hence the flatter ones here. A skilled Light against two average Lights wins about 1%:
below the §16.7 goal, to be fixed by movement or a longer stagger. The model says the numbers are a sane start, not that it is fun.

**Order**

| Package | Contents | Done when |
|---|---|---|
| M.1 | A and B for Light only, bots that guard by skill, a solo **Duel Yard** (1v1 against a bot, five skill levels) | the owner enjoys ten duels in a row |
| M.2 | C and D, AI commander researches tiers, bots buy frames | sim: II at 6 to 8 min, III at 13 to 16 min, all frames fielded, matches still end |
| M.3 | E | duels at 5, 20 and 40 m favour melee, neither, ranged |
| M.4 | F, cap on perks and gear, bounty | 75 to 80% of soldier deaths are to soldiers |

M.1 is the gate: if the duel is not fun, the rest will not save it.

**M.1 as built (2026-12-22, prototype).** Lives behind the match setting `guard`, which only the Duel Yard turns on: the normal
game is unchanged. Numbers are in `guard-data.js` and `duel-data.js`; they win over the sketch above. What measuring changed:

- Quick swing 28 damage, 0.5 s windup, one per 1.35 s; guard up in 0.05 s. A shorter windup could not be guarded on sight.
- Guard break 18 damage, 0.8 s windup; beats a guard, and is stopped by any hit during its windup. Lunge ends in an ordinary swing.
- A guard lets 15% through. Raised less than 1.2 s before the blow it also staggers the attacker 0.9 s: long enough for one sure counter.
- Bots against bots (60 duels a pair, `node tools/duel-yard.mjs`): median duel 12 to 17 s. Level 2 beats 1 by 51 to 9, 3 beats 2 by 55
  to 5, 4 beats 3 by 42 to 18, 5 beats 4 by 33 to 26. Scripted stand-ins for people say little about fun: only playing does.

Looks (2026-12-22, after the owner's first playtest: fun, difficulty scales well, visuals too basic): moves are authored poses in
`client/src/blade-moves-data.js` (body and first person), played by `blade-moves.js` and timed to the match's windup, so the blade is on
the target when the blow falls. Quick swings alternate forehand and backhand; guard, guard break, Lunge and stagger have their own poses.
Each pose says where grip and blade are;
`tools/blade-solve.mjs` finds arm joints a real arm can hold it with, and the move plays those joints as one curve, hips first and wrist last, at
nearly full speed when the blow falls (2026-12-28; `tests/blade-arms.test.js` holds the limits on every body). `blade-fx.js` draws the trail along the blade's real path, the lit edge of a windup and the guard's ward, whose rim burns down while it
can still stagger.

**M.2 as built (2026-12-23, owner request: "different units within each race, each unit uses a different weapon attached to a different play
style, the first quick to attack and block with weaker attacks, the top slower but stronger").** `units-data.js` holds every number and wins
over sketch C. Frames are called **units** and have names per race.

| | First, Quick | Second, Steady | Top, Crushing |
|---|---|---|---|
| Weapon | blade | arcblade | breaker |
| Price, needs | free | 150, Armory | 350, Armory + Nanotech Lab |
| Health on top of the race, speed | +0, 100% | +60, 97% | +130, 90% |
| Quick swing: damage, windup / interval (s) | 19, 0.4 / 0.8 | 38, 0.6 / 1.65 | 56, 0.85 / 2.4 |
| Guard: up in, counts as timed for the first (s), lets through | 0.05, 1.1, 20% | 0.08, 1.5, 8% | 0.18, 0.8, 30% |
| Of its own | can swing again almost at once | widest guard; the swing after a timed guard does x1.3 | hits up to three in a wide arc; 35% always passes a guard |
| A timed guard staggers the attacker for (s) | 1.55: two swings | 1.1: one swing | 0.6: none |

- **Melee weapons are not sold.** The unit brings its weapon; a gun is a separate purchase, and the Breach Ram stays one. A remembered loadout with a bought melee weapon becomes the unit that carries it.
- **Guard and committed swings run in every match**, in both combat modes, against soldiers, creatures and structures; a guard softens creature bites. Melee has no hit roll any more, so AR and DEF no longer decide it.
- **Bots** buy units by role and credits (melee fighters the best they can pay for, others a gun first; all keep a small reserve) and guard by skill.
- **Looks:** each unit has its own move set in `BLADE_SETS`: alternating cuts, a rising cut and a cleave, two-handed sweeps, so the unit you face can be read from its stance.
- **Measured** in the Duel Yard (after the owner's second note, 2026-12-23: a quicker first unit, and blocks that open for two, one and no swings): first against
  first takes 14 to 17 s (median). At equal skill the higher unit nearly always wins; skill turns it: a level 5 first unit beats a level 2 second unit
  48 to 12 and takes 20 of 60 from a level 2 top unit. Holding the attack button keeps swinging at the unit's pace, in both combat modes. AI matches
  on seeds 5, 7, 11 and 23 all end, in 17 to 28 min, with all three units fielded.
- **Left out** (Stronghold II and III came later, D): sprint cost and faster gathering per unit, the
  flatter race health (Graven keep their lead), kill bounty, and lag compensation for swings, so guarding online costs you your ping.

**Later (owner direction 2026-12-22): extra combat per profession.** Melee stays the base for everyone. As the match progresses each profession
opens one further kind of combat of its own: one gets the ranged weapons of today, pet professions get pets, the doctor better poisons, the
tank something still to be designed. Designed in §17.20, together with the ranged balance; it replaces part E above.

Limits of M.1, lifted by M.2 except for lag compensation and race: swings hit soldiers only (not structures or creatures); no lag compensation, so solo only; aim mode only; both
sides have equal health and speed and no regeneration whatever their race.

**Owner decisions needed** (as asked before M.2; what was built is above)**:** (1) melee drops its hit roll in tab-target too (changes §16.3); (2) race health flattens to ±10%;
(3) contact time falls from 20 to 30 s (§16.7) to about 11 to 18 s, with approach and disengaging on top; (4) both factions get guard and Lunge.
The reference gives one side block and the other leap; that could come later as faction flavour.

### 17.20 Extra combat per profession, with the ranged balance (owner direction 2026-12-22; built 2026-12-23)

Melee stays the base for everyone. As the match goes on, each profession opens **one more way to fight** on top of it. Replaces part E of
§17.19 and most of its package M.3. All numbers are starting values for the data files.

**What the references do.** From guides read on 2026-12-23; marked (m) where only a machine summary of the page was available.
- *Savage*: everyone has melee and guard; ranged weapons, items and traps come on top and run on **limited ammo or mana** (m for mana).
  A guard stuns the attacker; the other side leaps, which costs stamina. Items (m): slowing traps, mines, sensors, splash immunity, demolition charges.
- *Anarchy Online*: tanks taunt and return damage (m); doctors poison and **slow attack speed**; engineers have a robot plus defensive and
  offensive auras; meta-physicists have pets that attack, heal or confuse; bureaucrats charm, root and calm (m); shades strike from behind and
  drain life (m); agents deliver aimed shots from concealment.

**What we measured** (2026-12-23)

| Question | Answer | So |
|---|---|---|
| What does more damage buy in an even duel? (Duel Yard, first units, 120 rounds each) | +10% wins 72% at level 3, 53% at level 5; +20% wins 74% and 71%; +50% wins 93% and 76% | an extra may not be a constant bonus; it must be spent, seen and answered |
| Real damage pace of an even duel | 160 health in about 15 s: 10.7 per second | 1 health per second of anything is worth about +10% |
| Today's pets against a soldier, every hit landing | Ridgeback 4.4 per second (+41%), Wisp Drone 3.3 (+31%) | both far too strong in a duel; halve them against soldiers |
| Carbine on someone crossing 40 m (about 2.5 s of fire, 80% hits) | about 29 health, 18% of a Terran | already worth about as much as +20% damage: **do not raise ranged damage** (§17.19 E proposed +25%) |
| Who breaks structures? (AI matches, seeds 7, 11, 23) | soldiers' own weapons deal 11 to 17%; the launcher at most 1% | taking guns from most soldiers does not endanger the end of a match |
| When are levels reached? (median soldier, same matches) | level 3 at 3 to 6 min, 8 at 8 to 14, 13 at 13 to 22 | personal level can pace this; buildings cannot (all up by about 5 min) |

**A. Rules for every extra**

1. **Melee pays for it.** Extras cost **charge** (0 to 100, 40 at deploy). Charge comes only from fighting hand to hand: a landed quick swing
   gives 7 / 13 / 19 by unit (the same per second), a timed guard 15, a creature killed in melee 8. None comes back by waiting.
   The Deadeye uses ammo instead, and gets rounds back the same way.
2. **Everything has an answer** that a melee fighter always has: guard it, sidestep it, interrupt it or break it. Each has a visible tell of
   at least 0.4 s, the shortest windup in the game.
3. **Three ranks.** Rank I at personal level 3 with an Armory, rank II at level 8 with a Nanotech Lab, rank III at level 13. Ranks last
   for the match, through death. Losing the building closes nothing already opened. Before rank I everyone fights with the blade alone.
4. **Two new buttons at most.** Rank I opens the first, rank II the second, rank III changes how they work. Today's profession actions stay
   (same ids, so the race synergies of §17.8 keep working) except where the table says otherwise.
5. **Smaller than a unit.** Target win rate in an even duel against someone with no extra: rank I at most 60%, II 65%, III 70%. The next
   unit up wins about 95%, so the body and the blade stay the big decisions. Two professions of equal rank stay within 40 to 60%.

**B. The seven**

| Profession | Extra | Rank I | Rank II | Rank III | Answer |
|---|---|---|---|---|---|
| **Aegis** (tank) | **Retaliation:** guarding is its weapon; a timed guard gives 25 charge, not 15 | **Shockwave** (50): slam, 0.7 s tell, 6 m cone, 12 damage, 0.6 s stagger, passes a guard | **Chain** (40): hook thrown 14 m, 0.5 s tell, drags the target to 3 m | **Bastion:** its guard also covers allies within 3 m behind it, and 30% of a guarded shot flies back | jump or step out of the cone; guard stops the hook; go round the guard |
| **Lifewright** (doctor) | **Toxins:** wins slowly, by lasting | **Envenom** (30): for 8 s landed swings leave a dose, up to 3; each 0.6 health per second for 5 s | **Lethargy** (45): vial thrown 12 m, 3 m cloud; swings (windup and interval) 15% slower in it and 4 s after | **Contagion:** doses jump to enemies within 6 m when the victim dies; a third of the poison's damage heals the Lifewright and the nearest ally | a guarded swing leaves no dose; back off until doses fade; leave the cloud |
| **Herald** (support) | **Command:** controls the ground and who stands on it | **Standard** (50): banner for 12 s, 10 m; allies near it gain charge and stamina 50% faster | **Hold** (45): roots one enemy at 15 m for 1.5 s, 0.6 s tell; they can still guard and swing | **Compel:** Hold on a creature under half health makes it fight for you for 45 s; one at a time, no bosses | knock the banner over (60 health); break sight during the tell; kill the creature |
| **Ravager** (burst) | **Ambush:** gets behind you | **Vault** (30): leaps over a foe within 8 m, lands behind, can swing 0.35 s after landing | **Veil** (60): 4 s as a faint shimmer, unseen beyond 8 m; ends on attacking or being hit | **Bloodletting:** swings from behind or on a staggered foe do +25%, half of the added damage heals | turn as it lands; back to a wall; any hit ends the Veil |
| **Deadeye** (ranged) | **Marksmanship: today's guns, for this profession only** | Pulse Pistol, plus Assault Carbine or Scattergun for credits | Rail Lance for credits | **Dead Rest:** after 2 s standing still the next shot is a sure critical hit | guard halves shots; cover; close in: the gun needs 0.6 s to put away |
| **Beastcaller** (pet) | **The Beast** (nothing before rank I) | **Call Beast:** young Ridgeback, 200 health, half damage to soldiers | **Pounce** (40): 0.6 s crouch, then it leaps and pins for 0.8 s | full-grown (340 health), plus a **Shrieker** whose cry (1 s tell, every 12 s) stops guards going up for 1 s within 6 m | guard blunts bites and stops the Pounce; a timed guard staggers the beast; kill it: 45 s wait |
| **Dronewright** (pet) | **The Workshop** (nothing before rank I) | **Wisp Drone:** as now, half damage to soldiers, hovers at 2 m so blades reach it | **Tripwire** (40): mine, arms in 2 s, seen within 10 m, 20 damage and 0.5 s stagger; three at most | **Siege Rig:** the drone can carry the Siege Launcher, against structures only | swat the drone; walk round the mine or throw something at it |

- *Provoke* finally means something to people: for its 6 s, enemy soldiers in reach deal 25% less to anyone but the Aegis.
- A landed swing by a pet's owner also mends the pet by 5% of its health, so the owner fights beside it rather than behind it.
- Poison check: 3 doses are 1.8 health per second, about +17% while full; at half the time full, about +8%.

**C. Ranged balance**

- **Only the Deadeye has guns.** Everyone else gives up the Pulse Pistol and the primaries. All keep two Frag Grenades (credits) as the
  one thing to throw. The Breach Ram stays for everyone; the Siege Launcher moves to the Dronewright; the Nano Mender to the Lifewright and Dronewright.
- Damage to soldiers stays at 0.22, the settle rule stays, a gun still costs credits that could have bought a better unit.
- **Reserve ammo:** three magazines. Refilled at the stronghold, relays and the Vault; a landed swing returns a tenth of a magazine.
- Target, Deadeye against a first unit of equal skill, starting at 40 / 20 / 5 m: Deadeye wins 65% / 50% / 35%.
- Ranged perk cards are offered only to the Deadeye; each other profession gets two or three cards for its own extra in their place.

**D. Bots.** Each button gets a use rule beside the profession rules in `bot-roles.js`, and answers scale with skill as guarding does (`GUARD_BOT`).
Bots take the extra that fits their role; without guns the bot styles `rifleman` and `marksman` need new weapons or new names. A ranged bot
survives only as a Deadeye, at most one per four soldiers. The sim must show every button used, by every profession, in every seed.

**E. How it is built.** One new system, `systems/extras.js`, owns charge, ranks and gates; numbers and texts in `extras-data.js`; the buttons are
ordinary actions on the C.2 registry (`extra.<profession>.<name>`), pets stay in `systems/pets.js`. Charge is one number in the soldier's
own snapshot; a rank opening, a banner, a mine and a dose count are events.

| Package | Contents | Done when |
|---|---|---|
| X.1 | Charge, ranks, the bar on the HUD; **Aegis and Lifewright**; the Duel Yard picks profession and rank for both sides | the owner enjoys both; win rates inside rule 5 |
| X.2 | **Deadeye**: guns gated, reserve ammo, no pistol for others, bots re-armed; the yard gets a start distance | the three distances of C; AI matches still end |
| X.3 | **Ravager and Herald** | as X.1; every button used in the sim |
| X.4 | **Beastcaller and Dronewright**; launcher moved | as X.1; a pet duel stays inside rule 5 |
| X.5 | Perk cards, race synergies, all 21 pairings at every rank, full matches | all pairings within 40 to 60% |

X.1 comes first because it holds the two newest ideas, one that attacks by guarding and one that wins by waiting, and needs no change to normal
matches while it is tried in the Duel Yard.

**Risks.** (1) Guns disappear for six professions of seven: a big change to how a match looks and to people who like shooting. (2) A soldier
without a gun cannot answer a turret or someone on a wall except with grenades, the Ram or the Chain; watch it in X.2. (3) Stagger from many sources could
chain: after any stagger, 1.5 s without another from an extra. (4) The yard measures bots, which answer by numbers; whether a tell can be
read is for people to say.

**As built (2026-12-23).** `extras-data.js`, `arms-data.js` and `PET_RANKS` hold the live numbers. What differs from the tables above, after
measuring bot against bot:
- Rank III opens at personal level 11, not 13: AI matches end after 18 to 34 minutes, and at 13 most soldiers saw it only at the very end.
- Shockwave 14 damage, 0.9 s stagger, 0.6 s tell. Poison 0.52 per dose and second; a quarter of it heals. Veil hides beyond 6 m.
- The Standard also quickens swings, by 10%, and by 12.5% from rank III. Hold costs 35 and held soldiers take 25% more from blades.
- Pounce costs 55 and also takes creatures. The Shrieker rides on the great beast's back. The drone fires the launcher by itself, at structures.
- Pets deal 10 to 16% of their damage to soldiers, not half.
- The Deadeye changes between gun and blade in 0.6 / 0.35 / 0.25 s by rank, and its shots hurt soldiers 15% more at rank II, 35% at rank III: the
  Rail Lance alone was weaker up close than the Carbine it replaces.
- Bots: in a battle they pick one opened move at random to save charge for, so dear moves are seen too.

Shares of wins in the yard (`tools/duel-yard.mjs --pairings <rank>`, levels 3 and 5 together, 12 m apart, two runs of 400 rounds averaged): every pairing lies between
about 39 and 61%. Against someone with no extra: rank I 49 to 60%, II 53 to 66%, III 55 to 70%. The Deadeye from 40 / 20 / 5 m (200 rounds a level):
rank I 50 / 53 / 61%, II 55 / 48 / 49%, III 65 / 56 / 50%, against the 65 / 50 / 35% aimed for: its blade is as good as anyone's, so it is not weak up close. In eight AI matches (seeds 3, 5, 7, 11, 13, 17, 23, 31) every match
ended and every move was used in at least three of them; a move is missing from a match where nobody plays its profession, or its rank opens late.
Not measured: people against people, and whether every tell can be read.

**Owner decisions** (taken as recommended while the owner was away; easy to turn back in `arms-data.js` and `extras-data.js`). (1) Do all others really lose the pistol? Recommended: yes, or the pistol stays the default answer to
everything. (2) Pets only from rank I, about 3 to 6 minutes in? Recommended: yes, as everyone starts with the blade. (3) Does the launcher
move to the Dronewright, or stay with the Deadeye? Recommended: Dronewright.

### 17.21 The commander's war room: economy, tech, war (owner request 2026-12-24; built 2026-12-24)

The owner: the commander must not sit and watch. Early on the seat is about resources, then the tech tree, and late about outposts and
assaults on the stronghold, with units it controls directly. Numbers: `production-data.js`, `warband-data.js`, `starfall-data.js`,
`assault-data.js`, and `commander-war-data.js` for the AI.

**The rule behind it.** Soldiers stay the main force and win the match. Everything the commander gets either feeds them, shows them something
or opens a door for them, and every layer needs ground that soldiers hold.

**Early: starfalls.** At 2:20 and then every 190 s a mirrored pair of meteors lands, announced 25 s ahead to both teams, for 160 s. The first
two showers fall on each team's own side (320 ore each), later ones near the middle (480 each), where either team can take both. Haulers and
soldiers mine them like a seam, a Hauler fills up in one gather. So the choice is how many builders to pull off the base, and who covers them.

**Middle: production and the tech tree.** Select a finished structure to queue up to 5 jobs in it: paid at once, cancelled for a full refund,
half refunded when the structure falls.
- *Research*, once per team: Deep Bores, Cargo Frames, Forward Command (stronghold), Composite Plating, Field Drills (armory), Long Optics,
  Nanite Seams (lab), Shaped Charges, Blackout Array (siege foundry).
- *Doctrine*, one of three after Forward Command: **Industry** (income, two more Haulers, faster building), **Vanguard** (supply, faster
  training, stronger assaults) or **Breach** (cheaper powers, longer crawler reach).
- *Mark II* for one structure: extractor +50% flux, relay to **Forward Base** (double health, +2 supply, heals, quicker assaults), sentry, cannon.

**The Warband.** The **Machine Works** (170 flux) trains three kinds, each with one job:

| Unit | Cost, supply | Job | Weakness |
|---|---|---|---|
| Skimmer / Scrap Hornet | 70, 1 | scouts, hunts Haulers, spots for crawlers | dies to anything |
| Warden / Junk Brute | 130, 2 | escorts Haulers, outposts, crawlers; soaks hits | slow to kill |
| Siege Crawler / Wreck Crawler | 280, 3 (siege foundry) | outranges every turret (78 m) | structures only, only what the team sees, helpless within 20 m |

Supply starts at 2 and comes from the works, relays, Forward Bases, held Control Fields and research, 16 at most: holding ground makes the army.
Orders: advance (fight on the way), move, attack, escort, hold; an idle unit guards its spot and does not chase beyond 26 m. Units obey the fog.

**Late: assaults.** From a finished relay or field structure at least 95 m from home the commander calls an assault (160 flux). The team has 35 s
to gather (20 s at a Forward Base) and respawns faster meanwhile. When it goes in, everyone within 38 m gets 75 s of extra damage to structures:
10%, plus 6% per soldier and 3% per unit present, 45% at most (Vanguard adds 10%). The fallen lose it. The enemy hears the horns.
**Deep Scan** (60 flux, needs the lab) shows 45 m for 12 s, enough for crawlers to fire. **Blackout** (220, researched) stops turrets within 28 m for 10 s.

**The advisor.** A panel names the phase and up to three things worth doing now; each is a button that takes the first step.

**The AI commander** plays all of it: a job plan tied to its build order (it holds the order back at most 40 s to save), Hauler crews with a
Warden sent to starfalls, skimmers that scout, hunt and spot, crawlers that go in with the wave, and its waves gather at the most forward outpost
and call the assault when half have arrived.

**Not measured:** people playing it. Watch whether three unit kinds are enough, whether the assault bonus decides matches by itself, and
whether the commander's attention is stretched too thin early.

### 17.22 The front door and the training match (owner request 2026-12-25; built 2026-12-25)

**The menu** is a landing page: Play, Soldier, Gear, How to play, What's new, Settings, and the account at the top right. Play and Soldier fit
one screen; the others scroll. What's new is `CHANGELOG.md` itself, with a dot on the tab when this browser has seen an older release.

**The training match** is a solo match with its own system (`systems/training.js`, numbers in `training-data.js`) and 14 steps: walk, sprint,
strike, guard, break a guard, win a fight, take loot, take the chair, hire a Hauler, build an Armory, give an order, leave the chair, deploy
at the front, destroy the stronghold.

- **It teaches the real game.** Every step is done with the ordinary keys, buttons and screens and is judged by the ordinary rules. There are no
  practice versions of anything. The card on screen says what to do, a light shows where, and the button it is about glows.
- **Nobody can fail.** Neither you nor the sparring partner drops below a floor of health until the fight you are meant to win. No timer. F8
  finishes a step for you.
- **Both seats.** The step between them is the real deploy screen, where the chair is offered, so a beginner learns where to find it.
- **It ends in a win.** The enemy stronghold is weak and your team has a Field Relay in front of it.
- **Always the same map** (`TRAINING.seed`), without lanes, camps in the way, or an AI commander on either side.

**First visit.** A browser with no trace of the game gets one question: training or the menu. Whoever played before is not asked. The Play page
recommends training until it was finished once. The older tips card (R0.4) shows in the first real battle only if training was not finished.

**Not measured:** a real beginner. Watch where they press F8, whether guarding is learnt from two blows, and whether the commander half is too short.

### 17.23 Spectators (owner request 2026-12-25; built 2026-12-25)

Anyone may watch a match without taking a seat. A spectator sees everything (both teams, no fog of war), so the rules are about keeping that
out of the battle. Numbers: `SPECTATE` in `server/lobby-data.js`; code: `server/spectate.js`.

**What keeps it fair.** Two limits, because each covers what the other cannot.

- **The picture is 60 s old.** The server holds it back; the client never has anything newer. This is the limit that works against a friend on
  voice chat, a second account or a VPN: positions and plans are stale by the time they are told. What stays useful after a minute is where
  buildings stand and roughly what a team is teching towards.
- **Who has watched a battle cannot play in it.** The lock is on the account and on the address, starts with the first moment they see, and ends
  with that battle. The reverse holds too: whoever has a seat cannot watch.
- A match with only bots has nobody to protect: it is shown live and leaves no lock. When the first person takes a seat, the picture stands
  still until it is 60 s behind.
- Team chat, orders' notes and alerts sent to one team never reach a spectator, and players see only how many watch.
- **Spectators may write in the open chat** (owner decision 2026-12-26), never to one team. The server marks the line, and every client shows a
  **Spectator** tag before the name, so no name can hide it. Both teams read it at once; what they answer reaches spectators with the picture, 60 s
  later. What a spectator can give away is old by then, and both sides read it. A few lines at once, then one every 4 s.
- At most 8 people watch one match. They take no player's seat. The list shows how many are watching.

**The known price.** Guests are recognised by address, so two people in one household cannot have one play and the other watch the same match. A
host who wants that sets `SPECTATE_ADDRESS_LOCK=0`; accounts are still checked and the delay still holds.

**The view.** Behind a player, in third person: the camera swings round with them, the mouse turns it, and it goes back behind them when the mouse
rests. Arrow keys, mouse buttons, number keys or a click on the lists change player; F keeps to one team. When a player falls the camera waits
with them until they are back. Space lets the camera fly free anywhere over the map; a click on the minimap takes it there. Commanders are not on the field and
cannot be followed; the free camera is the way to look at their work.

**Solo.** Watch a battle on the Play page (`?watch`) is a battle of bots in the page, live. It is also the easiest way to look at bot behaviour.

### 17.24 Replays and balance figures (owner request 2026-12-26; built 2026-12-26)

A battle can be watched again from its start, with the spectator's cameras, at any speed from a quarter to eight times, and with jumps. Numbers:
`shared/game/replay-data.js`; code: `shared/game/replay.js`.

- **What is saved** is what a spectator is sent (messages, not inputs), five snapshots a second; playback draws the way between them. So a replay
  still plays, and still shows what happened, after the balance has changed. About 1 MB per 8 minutes. A file from before a change to the messages
  themselves may not draw right; the format number then goes up and old files are refused with a sentence.
- **What people type is never saved.** Callsigns are, as every player and spectator saw them.
- **On the server** every battle a person played is kept once it is over, the newest 40, and offered to anybody on the Replays page. Nothing is offered
  while the battle is on, so a replay is no way round the spectators' delay. Unfinished battles and those under two minutes are dropped.
- **Solo**, the last battle is there until the page is closed (end screen, Replays page) and can be saved to a file and sent to somebody.
- **For balance work** each saved battle has its figures beside it (`shared/game/match-digest.js`: per soldier race, profession and score, per weapon
  kills and time in hand, buildings, a line a minute; no names). `npm run balance` plays a set of bots' battles, saves them, and adds them up;
  `--before DIR` compares two sets; `npm run balance -- report data/replays` reads the battles people played. The report gives the
  likely range of a win rate, because a dozen battles cannot show a difference of a few per cent.

### 17.25 Watching a teammate while down (built 2026-12-26)

While you wait to respawn, a button on the deploy sheet (or V) folds the sheet away and puts the camera behind a living soldier of your team. The card
says who it is and when you can deploy; Space deploys as before. Arrow keys or a click change teammate, dragging turns the view. When they fall the view goes on
to another. It stays on for your next deaths in the battle until you press V again.

It gives away nothing: you see what your team sees, with the fog of war as it is. The match is told whom you watch (`view`) only to send you the
creatures near them instead of those near your body. It is off in the Duel Yard and in training. Bots have no use for it.

### 17.26 Lodestones (owner request 2026-12-26; built 2026-12-26)

Falling stars used to be something the commander's economy waited for. A lodestone makes the next one a weapon that somebody has to carry. Numbers:
`shared/game/lodestone-data.js`; code: `systems/lodestone.js`.

- **Where it comes from.** Every rock that lands (§17.21 D) leaves a lodestone 11 m beside it; at most three lie in the world.
- **Carrying.** E takes it (1.2 s). The carrier walks 12% slower and cannot sprint. E again throws it 15 m ahead. It falls where its carrier falls, and
  anybody of either side may take it up. A stone that was carried and lies about for 40 s with no star coming goes dead.
- **The pull.** Once a shower is announced (25 s ahead), each star is caught by the nearest live stone within 330 m, and its landing point moves
  toward that stone at 11 m a second. 2.5 s before the landing it stops: the last chance to run, for everybody.
- **The landing** of a caught star hurts both sides alike within 14 m: 130 to soldiers, 1500 to buildings, 30% of that to a stronghold, which it can never finish (§7.4). The
  ore lies where it struck, so the attacker may have paid the enemy's Haulers. The stone burns up with it.
- **Who knows what.** Before the announcement only the carrier's own team sees where a carried stone is. During the warning everybody sees the carrier, the
  stone and the star it drags. A defender's answers: kill the carrier, pick the stone up and run, or stand clear.
- **Bots** (until the Hive Surge, when everything goes at the strongholds) fetch one when a shower is near, wait short of the target until the star is announced, bring it in and throw it. Defenders carry it off.

### 17.27 Feints and Echoes (owner request 2026-12-26; built 2026-12-26)

A bluff only works if it looks like the truth, so the fake attack is made of real ones. Numbers: `shared/game/feint-data.js`; code: `systems/feint.js`.

- **Recording.** The match keeps the path of every soldier who came within 55 m of an enemy building: the last ten runs a side, bots' and people's.
- **The feint** (commander, J, 70 flux, 110 s cooldown, at least 3 runs recorded). After 6 s the enemy hears the same war horns as for an assault (§17.21 E), and up to
  6 **Echoes** walk recorded runs, each with the look, name and weapon of the soldier whose run it is.
- **The tell.** An Echo never shoots, guards or looks round. Turrets stay silent at it: a base whose guns do not fire is being lied to. One good hit
  bursts it. An enemy soldier within 15 m with a clear view for 1.2 s sees through all of them, and their whole team is told.
- **The use.** Horns call defenders to the front of the base. Send the feint on one side and the assault on the other, or cry wolf so often that nobody answers the real one.
- **AI.** The AI commander bluffs from minute 5: in quiet times, or 5 s after its own assault went in. Its bots answer war horns
  with 2 soldiers or about a third of the team; they cannot tell real from false until somebody gets close.

### 17.28 Wiretaps (owner request 2026-12-26; built 2026-12-26)

A Field Relay carries the commander's voice, so it can be listened to. Numbers: `shared/game/wiretap-data.js`; code: `systems/wiretap.js`.

- **Planting.** E at a finished enemy relay, a 4 s channel that moving breaks and being hit does not. Pays 60 credits. Two taps a team, each for 260 s or until the relay falls.
- **What it hears,** 9 s late: the enemy commander's team orders and where they point, what is placed and where, research and units queued, and
  where an assault gathers. A feint sounds exactly like an assault on the wire. It does not hear chat or orders to single soldiers.
- **Finding it.** A soldier of the relay's owner within 2.6 m for a second finds it. E cuts it (2 s, 50 credits).
- **Or leave it in.** While a found tap stands, the commander may give a **false order** (K, then a click on the ground): for 45 s the listeners hear
  that and none of the real ones. The listeners are never told that their tap was found.
- **AI.** Bots tap relays that no gun they know of covers, and cut or leave the ones they find; the AI commander feeds about half of them false orders. Under a commander who is a
  person they leave a found tap alone for 45 s, so there is time to use it.
  When a tap hears an attack on an own building, two bots go there early.

### 17.29 Last Stand (owner request 2026-12-26; built 2026-12-26)

The loser of a siege gets one more decision, and it costs something. Numbers: `shared/game/laststand-data.js`; code: `systems/laststand.js`.

- **When.** The stronghold falls to 66%, and again at 33%. Its shield goes up at once, and the commander has 6 s to say what pays for it, for the
  rest of the battle; then the match chooses. No blow carries past such a stage while the team has something left to give: a Breach Ram late in the surge
  hits for more than a whole stronghold, and without this rule most battles ended before anybody could choose.
- **What.** *Turret power*: every turret of the team goes dark (needs two finished turrets). *Reserves*: every respawn takes 5 s longer. *The top unit*:
  nobody can deploy as it again (needs to have been unlocked). Each can be given once, so by the second stage the best answer may be gone.
- **For it.** A shield over the stronghold for 7 s that lets half of all damage through: long enough for the defenders to come back, not enough to stop an overwhelming assault.
- **The enemy hears what was given up,** their next assault is ready at once, and they should change its plan: walk in where the guns are dark, or trade lives when reinforcements are slow.
- **AI.** Its soldiers all come home and stay until 30 s after the shield. The AI commander gives up what is worth least at that moment: turrets by number and place, the top unit by who can field it.

### 17.30 The brood's scent

Status: **built 2026-12-27** (owner request: the Vey should end stalemates only, and there should be some strategy to using them). Code:
`shared/game/systems/scent.js`, `scent-data.js`, `client/src/systems/scent.js`; raid timing in `systems/escalation.js`.

- **The gland.** A nest's Broodmother killed from threat 4 on, and the last creature of a raid whoever kills it, leave a brood gland. Anyone may
  take it (E, 1.2 s). It dries out after 200 s on the ground. Its carrier drops it when they fall; raiding Vey ignore them while they hold it.
- **Smear it** on an enemy building (E, 2.5 s, 80 credits). The next raid comes for that building with half as many creatures again, and
  leaves the side that laid the scent alone, soldiers and buildings, until one of them shoots it (then that creature turns on them).
- **After the Breach** any smeared building sends the raid at that team's stronghold.
- **Against it.** The owners smell it when one of them comes within 9 m, or when the raid is announced 30 s ahead. They have until it comes to scrub
  it off (E, 3 s, 60 credits). Beating the raid leaves a gland: send the next one back.
- **Both sides at once:** the raid splits up.
- **On screen.** Everyone sees 30 s ahead whom the raid will hit; a haze over the smeared building and a ring on the minimap for those who know of it.
- **Bots** fetch glands, smear the nearest building they know of (rather one without turrets about it) and scrub their own. The AI commander starts
  an assault up to 45 s before its raid, to go in with it.
