// Match systems: self-contained game mechanics plugged into the Match through hooks, so a
// new mechanic (items, aliens, control fields, the vault...) lives in its own file instead
// of being spread through match.js. Each module default-exports a factory:
//
//   export default function mySystem(match) {
//     // set up state; match is fully built (map, terrain, teams, strongholds, bots)
//     return {
//       id: 'mySystem',                       // unique; also the key of its data on the wire
//       tick(dt) {},                          // every simulation tick, after structures update
//       onJoin(p, joinMsg) {},                // a person joined (p.client is set)
//       onLeave(p) {},                        // player p (person or bot) was removed from the match: drop state keyed by p
//       onSpawn(p) {},                        // a soldier (bot or person) just spawned
//       onKill(victim, killer, weapon, structure) {}, // a soldier died (not on silent removals)
//       onStructureDestroyed(s, by) {},
//       afterMove(dt) {},                     // every tick after soldiers have moved (bots) and before combat runs: sample positions (lag compensation)
//       beforeAttack(p, weapon) {},           // soldier p's shot is about to spend a round (set up weapon cadence)
//       modifyAttack(info, attacker, targetId) { return info; }, // before an attack's damage is worked out (soldier or turret; also
//                                             // C.2 actions). info = { weapon, source ('aim' | 'guard' | 'turret' | an action
//                                             // id), dmg [min, max], dmgMul, arMul, critAdd }; return the
//                                             // new info (change dmgMul, arMul, critAdd).
//       onAttack(attacker, targetId, result, info) {}, // an attack resolved: result = { r (0 miss, 1 hit, 2 crit),
//                                             // n (damage or healing) }; attacker is a soldier or a turret
//                                             // (structure); a Nano Mender tick passes info.heal = true.
//       onHeal(healer, target, amount) {},    // a Nano Mender beam restored `amount` hp to soldier target
//       projectileImpact(taken, pr, at, hit) { return taken; }, // a projectile touched a soldier,
//                                             // structure, entity or the ground (hit = the trace result,
//                                             // null for ground). Return true to absorb it: no explosion
//                                             // (a grenade does not bounce either). Setting pr.stuck = true
//                                             // freezes it until its fuse; the system may move pr.pos.
//       onExplode(pr, at, owner) {},          // a projectile exploded at `at`; owner = soldier or null
//       canSprint(ok, p) { return ok; },      // bots only, called every tick for each living bot (N.7): false = jog instead of sprint
//       moveCheck(ok, p, msg, dist, dt) { return ok; }, // a person's `s` movement report passed the teleport check (N.7):
//                                             // msg = the raw report, dist = horizontal metres since the last accepted one, dt =
//                                             // seconds between them. Return false to reject it (the client gets `correct`).
//       onEnding(winner) {},                  // the match is about to end: last messages to send before `end`
//       onFinish(over) {},                    // the match ended; over = { winner, time, stats }
//       tickOver(dt) {},                      // every tick AFTER the match ended (tick() no longer runs): the end-of-match draft's clock (P5.3)
//       onFieldFlip(field, from, to) {},      // system-to-system (called by the fields system): a Control Field changed hands
//                                             // (field = a view from match.fields.get(n); from = the old owner -1 | 0 | 1, to = the new team)
//       onDominance(n, team, points) {},      // system-to-system (dominance system, each tick): field n made `points` dominance for its holder
//       onPerkPick(p, cardId) {},             // system-to-system (perks system): commander p picked a card themselves (not an auto-pick)
//       onPetKilled(pet, killer, team) {},   // system-to-system (called by the pets system): a pet was killed; killer = an
//                                             // enemy soldier or null, team = the killer's team or null
//       onPlaced(s, cost) {},                 // a commander or the AI commander placed structure s through match.build (flux paid: cost, s.progress 0);
//                                             // not called for the stronghold, the map's outposts or addStructure calls. N.6c: construction.js makes it a site
//       onSiteFinished(s, work) {},           // system-to-system (called by the construction system, N.6c): construction site s was finished; work = { worker, soldier } shares
//       onWorkerKilled(worker, killer, team) {}, // system-to-system (called by the workers system, N.6b): a hired worker was
//                                             // killed; killer = an enemy soldier or null, team = the killer's team or null
//       onAlienKilled(alien, killer, team) {}, // system-to-system (called by the aliens system): an alien died;
//                                             // killer = soldier or null, team = the killer's team or null
//       modifyPlayerDamage(dmg, victim, attacker, weapon, structure) { return dmg; },
//       modifyStructureDamage(dmg, s, attacker, source) { return dmg; }, // source: 'strike' (Orbital Lance), 'star' (a lodestone's star), 'vey' (a creature) or null
//       teamTech(tech, team) { return tech; }, // the Set of what a team has unlocked (its finished structures' types); may be changed. Call match.refreshTech(team) when the answer changes
//       onOrder(team, order) {},              // a commander (person or AI) gave or cleared (null) the team's order
//       onStarfall(shower, rocks) {},         // a starfall came down (systems/starfall.js): shower = { at, middle, spots, pulled }
//       onMuster(team, x, z, phase, fake) {}, // system-to-system: an assault gathers at (x, z) ('gather') or goes in ('horns') (systems/assault.js); fake: a feint does (systems/feint.js)
//       modifyEntityDamage(dmg, e, attacker, weapon) { return dmg; }, // every hit on a match entity (aliens, pets, walls),
//                                             // whatever its source: soldier attacks and actions, pets, turrets, splash (match.blast).
//                                             // attacker = soldier or null; weapon = a weapon id, a pet (entity) or a turret
//                                             // (structure) object. Return the damage the entity takes (0 = none); a system may also
//                                             // hurt someone else here (the camp boss's reflect, systems/camps.js).
//       respawnDelay(seconds, p) { return seconds; }, // seconds until soldier p respawns after dying (at least 1 s)
//       playerStats(stats, p) { return stats; }, // change a soldier's stats (see ../stats.js):
//                                             // speed, jump, fireRate, reload, magazine, maxHp (added),
//                                             // dmgPlayers, dmgStructures, dmgTaken, spread, regen, heal, ar, def, crit, critMul.
//                                             // Read on spawn; call match.refreshStats(p) when what
//                                             // you return for p changes (e.g. after equipping).
//       // Economy, structures and powers (reduce-style: return the new value; commander modules use them):
//       structureCost(cost, team, type) { return cost; },   // flux to build; read via match.structureCost(team, type)
//       buildTime(seconds, team, type) { return seconds; }, // fixed at placement as s.buildTime
//       structureMaxHp(hp, team, type) { return hp; },      // fixed at placement as s.maxHp
//       demolishRefund(refund, s) { return refund; },      // flux back when the commander demolishes s
//       teamIncome(amount, team, s) { return amount; },    // flux s (stronghold/extractor) earns this tick
//       turretRange(range, s) { return range; },           // targeting and firing; read via match.turretRange(s)
//       turretActive(ok, s) { return ok; },                // false: turret s neither targets nor fires this tick
//       turretTargets(list, s) { return list; },           // turret s picking a target (every 0.3 s): list of
//                                             // { q, d2, score } (q a soldier or a targetable entity,
//                                             // d2 the squared distance); filter, add, or change score
//                                             // (lowest first; default d2). Line of sight checked after.
//       powerCheck(why, team, kind) { return why; },       // a text refuses the power (§17.21: its structure or research is missing)
//       workerStats(stats, team) { return stats; },        // { carry, speed } of the team's haulers (added / multiplier); workerCap(cap, team): how many it may employ
//       powerCost(cost, team, kind) { return cost; },      // power flux cost; read via match.powerCost(team, kind)
//       powerCast(cast, team) { return cast; },            // reshape a power before it resolves. cast =
//                                             // { kind, x, z, cooldown, strikes?, radius?, heal?, repair? }:
//                                             // strike: strikes = [{ x, z, delay, scale, radius }] (scale
//                                             //   multiplies damage; one entry at x, z by default);
//                                             // surge: radius, heal (soldiers), repair (structures).
//       onPower(team, kind, x, z) {},         // after a power was cast (a strike's hits land later)
//       swingTime(mul, p) { return mul; },    // x the windup and interval of p's melee swings (guard.js)
//       onBlow(p, targetId, result, swing) {}, // a melee swing of p landed: hit | guard | held | break (guard.js)
//       actionCooldown(seconds, p, actionId) { return seconds; }, // cooldown a soldier's action starts with (C.2 actions)
//       alienXp(xp, alien, team) { return xp; },          // team alien XP of an alien kill before catch-up and perks (N.5c: camps 0, nests boosted)
//       petMods(mods, owner) { return mods; }, // a pet's multipliers when soldier owner calls it ({ hpMul, dmgMul, speedMul, repairMul, regenShare }; personal perks)
//       actionParam(value, p, actionId, key) { return value; }, // an action's `range`, `cast` (seconds) or `castBreak` for soldier p (synergies, DESIGN §17.8)
//       messages: { mytype(p, msg, client) {} }, // client → match messages this system owns
//       observe: true,                        // spectators get this system's welcome and snapshot data too. Only for data about
//                                             // the world both teams share: the hooks are then also called with a stand-in
//                                             // player { team: null, role: 'spectator' } without a position (Match.addObserver)
//       welcome(p) { return data; },          // sent once on join as welcome.sys[id]
//       snapshot(p) { return data; },         // per client, every tick, as snap.sys[id] (omit if undefined)
//       filterMessage(msg, p) { return msg; }, // every broadcast, welcome and snapshot on its way to p's client (not direct
//                                             // client.send calls): return msg, a trimmed copy (never change msg itself: other
//                                             // clients get it too), or null to send p nothing (B.1: the vision system's fog).
//                                             // A welcome must not be dropped.
//     };
//   }
//
// Systems that place things in the world others can shoot (a decoy, a deployed wall) register
// them with match.addEntity(e) / match.removeEntity(e) (see Match.addEntity): traces, turrets,
// attacks (match.combat) and match.blast(at, def, { team, owner, weapon }) (splash damage) then include them.
//
// All hooks are optional. Systems run in the order listed below. Message types a system
// owns must not clash with the built-in ones in Match.message(). The client side of a
// system lives in client/src/systems/ (see the index there).

import inventory from './inventory.js';
import abilities from './abilities.js';
import escalation from './escalation.js';
import loot from './loot.js';
import modules from './modules.js';
import weaponMods from './weapon-mods.js';
import actions from './actions.js';
import aliens from './aliens.js';
import perks from './perks.js';
import tamer from './tamer.js';
import requisition from './requisition.js';
import blitz from './blitz.js';
import personalPerks from './personal-perks.js';
import outposts from './outposts.js';
import services from './services.js';
import locker from './locker.js';
import vault from './vault.js';
import professions from './professions.js';
import pets from './pets.js';
import melee from './melee.js';
import camps from './camps.js';
import gathering from './gathering.js';
import workers from './workers.js';
import construction from './construction.js';
import soldierDepot from './soldier-depot.js';
import stamina from './stamina.js';
import recall from './recall.js';
import nestRewards from './nest-rewards.js';
import lure from './lure.js';
import comms from './comms.js';
import botComms from './bot-comms.js';
import focusMark from './focus-mark.js';
import squads from './squads.js';
import vision from './vision.js';
import aiVision from './ai-vision.js';
import redeploy from './redeploy.js';
import fields from './fields.js';
import fieldOutposts from './field-outposts.js';
import dominance from './dominance.js';
import feats from './feats.js';
import draft from './draft.js';
import aim from './aim.js';
import lanes from './lanes.js';
import guard from './guard.js';
import units from './units.js';
import extras from './extras.js';
import production from './production.js';
import tiers from './tiers.js';
import warband from './warband.js';
import starfall from './starfall.js';
import assault from './assault.js';
import lodestone from './lodestone.js';
import feint from './feint.js';
import wiretap from './wiretap.js';
import laststand from './laststand.js';
import scent from './scent.js';
import work from './work.js';
import report from './report.js';

export const SYSTEMS = [lanes, inventory, abilities, weaponMods, aim, actions, loot, modules, aliens, perks, tamer, requisition, blitz, personalPerks, professions, melee, pets, escalation, scent, outposts, services, locker, vault, camps, gathering, starfall, lodestone, workers, production, tiers, warband, assault, feint, wiretap, laststand, construction, soldierDepot, stamina, recall, nestRewards, lure, comms, botComms, squads, focusMark, vision, aiVision, redeploy, fields, fieldOutposts, dominance, feats, draft, units, extras, guard, work, report];
