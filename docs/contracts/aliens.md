ALIENS CONTRACT (P2.1 simulation, P2.2 nests, P2.3 client; later P2.4 XP, P2.5 escalation, P2.6 Tyrant, P2.8 AI)

Alien types (ids, in this order; index = type number on the wire): ['skitter', 'spitter', 'carapace', 'broodmother', 'tyrant']
  Stats (hp, speed, damage, ranges, attack rates, radius/height, XP value) live in shared/game/aliens-data.js (P2.1).
  'tyrant' is defined there with placeholder stats; its behaviour comes in P2.6.

Nests (P2.2, pure; shared/game/nests.js):
  map.nests = [{ id: 'n0'…, x, z, kind: 'home'|'flank'|'lair', side: 0|1|null (team whose half it is on; null for the lair),
                 radius }]  — 7 nest sites (decision recorded in DESIGN §2): 4 'home' (2 near each base, outside
                 its territory, mirrored), 2 'flank' (a mirrored pair on the flanks), 1 'lair' at the centre (side null).
  Each nest also adds a flat to map.flats (flattened ground) so P2.2 touches map.js. Nests are drawn from the seed AFTER the
  existing wells so existing well positions don't move.
  NESTS data (shared/game/nests.js or nests-data section): regrowSeconds (180), pack composition per kind and threat level:
    nestPack(kind, threat) → [{ type, count }]   (always includes 1 broodmother for home/flank; the lair gets a tyrant (P2.6)
                                                   plus a pack)
  Exports: generateNests(map, rng) (called inside generateMap), nestPack(kind, threat), NESTS.

Alien simulation (P2.1; shared/game/systems/aliens.js, id 'aliens'):
  - Each alien is a match entity (match.addEntity; see the doc comment above addEntity in match.js):
      { id: 'a<n>', team: 2 (ALIEN_TEAM, exported from aliens-data.js), kind: 'alien', type, pos, vel, radius, height,
        targetable: true, hp, maxHp, nest: nestId|null, damage(dmg, attacker, weapon) }
    so shots (trace), splash (match.blast), turrets (turretTargets adds targetable enemy entities) and abilities already
    hit them. Aliens attack soldiers of both teams and structures (nearest / most threatening), using match.nav for paths
    (or simple steering near the target), terrain height for y.
  - Spawning: if match.map.nests exists, each nest spawns nestPack(kind, threat) at match start and regrows NESTS.regrowSeconds
    after its broodmother dies (stronger at the current threat). Threat: match.threat ?? 1 (P2.5 sets match.threat later).
    Without map.nests: no aliens (but the API still works for tests and for P2.5 raids).
  - API: match.aliens = { spawn(type, x, z, { nest, threat }) → alien, list() → [alien], nests() → [{ id, kind, alive,
        regrowAt }], byId(id), kill(alien, killer) }
  - Hook for other systems (called with match.hook, no match.js change): onAlienKilled(alien, killerPlayer|null, team|null)
    (team = killer's team; null if not killed by a team). P2.4 grants XP from it.
  - Damage: aliens damage players with match.damagePlayer(v, dmg, null, 'alien') and structures with
    match.damageStructure(s, dmg, null). Alien deaths are not soldier kills.

Wire:
  welcome.sys.aliens = { types: [...ids], aliens: [[id, type, x, y, z, yaw, hp01], …], nests: [{ id, x, z, kind, alive }] }
  snap.sys.aliens = { a: [[idNum, x, y, z, yaw, anim], …] }  every tick, only aliens within ~250 m of the receiving player
     (or all for commanders), positions rounded to 0.1, yaw to 0.01; idNum = the number in 'a<n>'; anim 0 idle 1 move 2 attack 3 hurt.
  { t: 'alienadd', id, type, x, y, z, nest }     an alien appeared (to everyone)
  { t: 'aliendel', id, by }                       an alien died or despawned (by = killer player id or null)
  { t: 'alienhit', id, hp01 }                     an alien's hp changed (throttled to at most ~4/s per alien)
  { t: 'nest', id, alive, regrowAt }              a nest was cleared or regrew
  { t: 'alienatk', id, kind: 'melee'|'spit'|'slam', x, y, z, tx, ty, tz }   attack effect (spit is a projectile arc)
