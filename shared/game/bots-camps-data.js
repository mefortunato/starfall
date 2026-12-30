// Tunables of the bots' Brood camp hunting (work package N.5b, DESIGN §17.5). Logic: shared/game/bot-camps.js (hooked
// into bots.js and, for the AI commander's camp parties, commander.js). The camps themselves: camps-data.js and
// systems/camps.js. Distances in m, times in s, hp as a share of max hp. Names and numbers are original.
//
// A camp hunt is a party of bots (one gun, or two or more with blades): they walk to a stand point outside the ring, pull the small mobs one at a time
// (shoot the nearest from range so only it comes, fight it at the stand point), clear the ring, then kill the boss once
// its reflect is at or below `reflectMax`, then pick up the crates. Bots that are not hunting keep out of camps.

export const BOT_CAMPS = {
  reflectMax: 0.05,       // never attack a camp boss whose reflect share is above this (every bot, hunting or not)
  // When the AI commander sends a party (commander.js, on its order cadence) and when idle bots of a team without an
  // AI commander form one themselves (bot-camps.js thinkCampHunt, on the bot's hunt cadence).
  party: {
    size: [2, 3],         // members at least / at most
    minTime: 150,         // s into the match before the first camp party
    cooldown: 75,         // s between camp parties of a team
    maxTime: 170,         // s: a party gives up after this long
    keepBack: 2,          // the commander keeps at least this many soldiers out of hunts (on the attack)
    maxThreat: 7,         // no camp parties from this threat level (the Hive Surge: strongholds matter now)
    joinRange: 60,        // m: a self-formed party takes idle teammates this close
    soloThreat: 2,        // up to this threat level a camp party is ONE soldier (N.5c: the Lure makes a camp a one-soldier job)
  },
  // The Lure (N.5c, the action: camps-data.js CAMPS.lure). use: hunters lure the mob they pull; nearStand: m from the stand
  // point within which they do (they are there, or nearly).
  // fightDist: m from the site centre where the hunter fights the mob it lured (past the boss's provoke radius plus a
  // spitter's range; outside a nest's call radius of its pack).
  lure: { use: true, nearStand: 6, fightDist: 52 },
  // Finding a stand point that sees the mob to pull (seeingSpot): eye height (m), turns round the site (rad) and distances
  // from the mob (near, then every step up to the Lure's reach); rimMargin: m kept outside a nest's wake radius; ownMargin:
  // m beyond the pulled mob's own aggro (a lure stand it would notice the hunter from is a loud pull).
  see: { eye: 1.6, turns: [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4, 1.9, -1.9, 2.5, -2.5, 3.14], near: 14, step: 4, rimMargin: 1, ownMargin: 3 },
  // Nest hunts with the Lure (thinkNestLure): bots hunting these nest kinds pull the pack one at a time like a camp ring.
  nest: { kinds: ['home', 'flank'] },
  // Who may hunt: armed with a weapon of at least `reach` m range (no splash weapon; the late mobs are shot from past the
  // boss's leash), not a medic, healthy and levelled for the camp (personal level >= base + perMob x (starting mobs - 4)).
  fit: { hp: 0.6, quitHp: 0.3, reach: 60, level: { base: 1, perMob: 1 } }, // level: personal perk level (20-level scale since Track R; was perMob 0.5 on the old 10-level scale)
  // Which camp (within maxDist of the base): score = ownHalf (a camp on the team's half) + tierBonus + slot interest - dist x distance - perMob x mobs.
  pick: { maxDist: 260, dist: 0.1, ownHalf: 12, perMob: 2, tierBonus: 6, emptySlot: 8, weakSlot: 4, streakBonus: 3 },
  // G.6: AI commander sends a farming squad more readily when the team's average soldier gear rating is behind the enemy's.
  behind: { diff: 2.0, cooldown: 35, maxThreat: 8, keepBack: 1 },
  // Where the party stands to pull: on the ray from the camp centre through the mob to pull, `dist` m beyond that mob, moved
  // out in `step` m steps until every other live mob is farther than its aggro radius + margin and the boss cannot reach
  // (outside its quiet zone + margin; once it can be provoked, outside its leash from home + margin); never past maxStand.
  pull: { dist: 24, step: 2, margin: 4, bossMargin: 1, maxStand: 70, spread: 3 },
  // The boss with the ring dead: ranged hunters fight it from within `radius` m of the camp centre (dragged past its leash
  // it walks home and heals), standing to shoot; the one it goes for runs round it below kite[0] m (edge) until kite[1].
  // The run (N.5c): straight away from the boss within kiteFree m of the camp centre, fully round the camp from kiteRing.
  // away: the run's heading keeps at least this cosine with "straight away from the boss".
  // A run that moves less than pinMove m in pinTime s is pinned: it slides sideways for `slide` s, the other way round.
  bossFight: { radius: 30, kite: [10, 24], kiteFree: 22, kiteRing: 34, away: 0.1, pinMove: 1.5, pinTime: 0.6, slide: 1.2 },
  arrive: 2.5,            // m from its stand point counts as there (it stands still and shoots)
  // The way to the stand point never cuts through the camp: a hunter heads for the stand's circle, then walks round it
  // `step` rad at a time (waypoints at whole steps, by the nav grid); it goes straight to the stand when that is within
  // `direct` rad of its own bearing from the camp or `near` m away; `slack` m off the circle counts as on it.
  orbit: { step: 0.4, direct: 0.35, near: 12, slack: 3 },
  // A hunter at its stand point that has not seen its target for `time` s (terrain, an outpost wall) moves its stand round
  // the camp by the next of `turns` (rad).
  // stuck: s without getting stuckGain m closer to its stand point (on the way there) also moves the stand (N.5c).
  blind: { time: 4, turns: [0.4, -0.4, 0.8, -0.8, 0], stuck: 5, stuckGain: 2 },
  memberRange: 220,       // m: the commander only sends soldiers this close to the camp (it picks the camp its free soldiers are nearest)
  meleeEngage: 9,         // m: a melee hunter fights a pulled mob only this close to it (else pistol, or waits)
  reloadSafe: 9,          // m: a hunter with an empty primary takes it back out to reload while its foe is farther than this (N.5c)
  meleePistol: 10,        // m: farther than this a melee hunter pulls with its pistol
  splashSafe: 12,         // m: no splash weapon (launcher, grenade) on a camp target this close to a reflecting boss
  // A reflecting boss coming at a bot (or a bot within `zone` m of its quiet zone): run to this far from the camp centre (its
  // leash is 55); the run ends early once the boss has let go of it and it is `clear` m past the boss's zone.
  flee: { dist: 70, zone: 6, clear: 14 },
  loot: { radius: 55, time: 30 }, // after the clear: crates this close to the camp (the boss dies where it was kited, within its leash), for at most this long
  // Bots that are not hunting a camp keep away from live camps: inside `radius` of a camp centre the inward part of their
  // walking wish turns sideways (round the camp), fully at `keep` (the ring plus a spitter's aggro and a margin); inside
  // `keep` they are also pushed out (x `push` x depth). Not when their goal is itself inside `radius`.
  avoid: { radius: 32, keep: 20, push: 1.2, flip: 0.25, stuck: 2, least: 0.3 }, // flip: a route this strongly the other way round changes sides; stuck (s) or a walk shorter than `least`: ignore the camp
};
