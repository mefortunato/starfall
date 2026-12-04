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
//       onSpawn(p) {},                        // a soldier (bot or person) just spawned
//       onKill(victim, killer, weapon, structure) {}, // a soldier died (not on silent removals)
//       onStructureDestroyed(s, by) {},
//       onFinish(over) {},                    // the match ended; over = { winner, time, stats }
//       modifyPlayerDamage(dmg, victim, attacker, weapon, structure) { return dmg; },
//       modifyStructureDamage(dmg, s, attacker) { return dmg; },
//       playerStats(stats, p) { return stats; }, // change a soldier's stats (see ../stats.js):
//                                             // speed, jump, fireRate, reload, magazine, maxHp (added),
//                                             // dmgPlayers, dmgStructures, dmgTaken, spread, regen, heal.
//                                             // Read on spawn; call match.refreshStats(p) when what
//                                             // you return for p changes (e.g. after equipping).
//       messages: { mytype(p, msg, client) {} }, // client → match messages this system owns
//       welcome(p) { return data; },          // sent once on join as welcome.sys[id]
//       snapshot(p) { return data; },         // per client, every tick, as snap.sys[id] (omit if undefined)
//     };
//   }
//
// All hooks are optional. Systems run in the order listed below. Message types a system
// owns must not clash with the built-in ones in Match.message(). The client side of a
// system lives in client/src/systems/ (see the index there).

import inventory from './inventory.js';
import overtime from './overtime.js';
import loot from './loot.js';

export const SYSTEMS = [inventory, loot, overtime];
