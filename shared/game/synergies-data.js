// Race x profession synergies (docs/DESIGN.md §17.8, work package N.8a). One entry per pairing, keyed `race.profession`
// (4 races x 7 professions = 28). The rules that apply an entry live in shared/game/synergies.js; every number is here.
// Names and numbers are original.
//
// Entry: { tier, name, bonus?, stats, tweaks, text, trick?, cost?, mismatch?, warn? }
//   tier      'core'    the obvious fit, always on, about +10% in the profession's job (`bonus` 0.10, a design target
//                       the picker may show as "natural fit"; the real effect is `stats` + `tweaks`);
//             'niche'   exactly one signature `trick` (a short name) and at most one small `cost` (text), rewards knowledge;
//             'neutral' Terran: a small flat bonus (`bonus` 0.03: 5% shorter profession cooldowns), no trick, no cost.
//   stats     playerStats additions (see stats.js: multipliers multiply, maxHp / def / crit add), always on.
//   tweaks    see below. All of them are passive or automatic, so bots benefit without special AI.
//   text      the effect in plain numbers, as the picker shows it.
//   mismatch  true when the pairing is clearly weaker than the field; `warn` is the one-line warning in numbers.
//   tricks    rare rule exceptions other systems read by name (tests enforce how many entries may carry each):
//               recallInCombat { channel, damageBelow }: the Recall Beacon may be started in combat (recall-data.js reads
//               it); the channel lasts `channel` s and a hit smaller than `damageBelow` hp does not break it. Exactly one pair.
//               followFocus {}: with chain combat on, the fighting target switches to a team focus mark in weapon range and
//               line of sight (focus-data.js reads it, systems/focus-mark.js applies it, N.10d). Exactly one pair.
//
// tweaks:
//   cooldownMul        x the cooldown of every profession action (`prof.*`)
//   healthyCooldown    { above, mul }: profession cooldowns x mul when the soldier's hp is at or above `above` of max
//   action             { actionId: { cast?, cooldown?, range?, castBreak? } } absolute values replacing the action's own
//                      (castBreak null = the cast is not broken by anything but stun and death)
//   fx                 numbers of profession actions: mendHeal / renewalHeal (x heal), renewalEvery (s between Renewal ticks,
//                      absolute), secondWindFrac (x share of max hp), chantRadius / fleetRadius (x metres)
//   effectDuration     { chant?, fleet? } x duration of the effects this soldier casts
//   effectStats        { stance?, frenzy? } stats combined into the holder's stats while that effect lasts
//   settleMul          x the ranged settle time (on top of the profession's)
//   rage               { max }: while Frenzy lasts, damage dealt x (1 + max x share of hp missing)
//   entrench           { perSec, max, moving }: attack rating x (1 + min(max, perSec x seconds standing still)); x moving when
//                      the soldier moves
//   pet                { regenShare, hpMul, speedMul, dmgMul, repairMul }: applied to this soldier's pet when it is called
//                      (regenShare: the pet regenerates this share of its owner's regen per second)

export const SYNERGY_TIERS = ['core', 'niche', 'neutral'];

/** Terran: the same neutral entry for every profession (balanced, never the best or the worst). */
// N.6d: the small gathering perk of DESIGN §17.7 (a quartermaster's knack) lives here, so every Terran pairing gathers ore a little faster.
const terran = () => ({
  tier: 'neutral', name: 'Adaptable', bonus: 0.03, stats: {}, tweaks: { cooldownMul: 0.95, action: { 'item.gather': { cast: 3.2 } } },
  text: 'Profession cooldowns 5% shorter; Gather Ore takes 3.2 s (4 s base). No trick, no cost.',
});

export const SYNERGIES = {
  // ------------------------------------------------------------------ Terran: balanced, small flat bonus everywhere
  'terran.aegis': terran(),
  'terran.lifewright': terran(),
  'terran.herald': terran(),
  'terran.ravager': terran(),
  'terran.deadeye': terran(),
  'terran.beastcaller': terran(),
  'terran.dronewright': terran(),

  // ------------------------------------------------------------------ Graven (strength, big and slow)
  'graven.aegis': {
    tier: 'core', name: 'Immovable', bonus: 0.10,
    stats: { def: 2.5 },   // waives COMBAT.raceDef.graven (-2.5)
    tweaks: { effectStats: { stance: { speed: 1.1765 } }, fx: { secondWindFrac: 1.15 } },
    text: 'No size penalty (+2.5 DEF, Graven Aegis are not easier to hit). Iron Stance costs no speed. Second Wind heals 34.5% of max hp (30% base).',
  },
  'graven.lifewright': {
    tier: 'niche', name: 'Steadfast', stats: {},
    tweaks: { action: { 'prof.lifewright.resurrect': { castBreak: 'move' }, 'prof.lifewright.mend': { cooldown: 21 } } },   // N.8c: cost 23 s -> 21 s
    trick: 'Steadfast', cost: 'Mending Touch cooldown 21 s (20 s base).',
    text: 'Resurrection is not broken by damage, only by moving or stun. Mending Touch cooldown 21 s (20 s base).',
  },
  'graven.herald': {
    tier: 'niche', name: 'Great Banner', stats: {},
    tweaks: { fx: { chantRadius: 1.5 }, action: { 'prof.herald.chant': { cooldown: 50 } } },
    trick: 'Great Banner', cost: 'Battle Chant cooldown 50 s (45 s base).',
    text: 'Battle Chant reaches 30 m (20 m base). Battle Chant cooldown 50 s (45 s base).',
  },
  'graven.ravager': {
    tier: 'niche', name: 'Rage', stats: {},
    tweaks: { rage: { max: 0.22 }, effectStats: { frenzy: { dmgTaken: 1.1 } } },   // N.8c: max 0.3 -> 0.22 (+17 over Terran)
    trick: 'Rage', cost: 'Frenzy: 21% more damage taken (10% base).',
    text: 'Frenzy adds up to +22% damage dealt as your hp falls (full at 0 hp, none at full hp). Frenzy: 21% more damage taken (10% base).',
  },
  'graven.deadeye': {
    tier: 'niche', name: 'Entrenched', stats: {},
    // N.8c: was +3%/s up to +15%, -10% moving. Not flagged as a mismatch any more: the Graven body (225 hp) outweighs its
    // size penalty in the squad table (tools/pair-balance.mjs: +28 win% over Terran before, the flag rule needs clearly below).
    tweaks: { entrench: { perSec: 0.02, max: 0.05, moving: 0.85 } },
    trick: 'Entrenched', cost: 'Attack rating -15% while moving.',
    text: 'Attack rating +2% per second standing still, up to +5%; -15% while moving.',
  },
  'graven.beastcaller': {
    tier: 'niche', name: 'Heavy Handler', stats: {},
    tweaks: { pet: { dmgMul: 1.15 }, action: { 'prof.beastcaller.summon': { cooldown: 36 } } },
    trick: 'Heavy Handler', cost: 'Call Beast cooldown 36 s (30 s base).',
    text: 'Your Ridgeback hits 15% harder. Call Beast cooldown 36 s (30 s base).',
  },
  'graven.dronewright': {
    tier: 'niche', name: 'Hardened Frame', stats: {},
    tweaks: { pet: { hpMul: 1.5 } },   // N.8c: not a mismatch any more (+12 win% over Terran in tools/pair-balance.mjs: the Graven body)
    trick: 'Hardened Frame',
    text: 'Your Wisp Drone has 142 hp (95 base).',
  },

  // ------------------------------------------------------------------ Lumen (intellect, regenerating and fragile)
  'lumen.lifewright': {
    tier: 'core', name: 'Wired Healer', bonus: 0.10, stats: {},
    tweaks: { fx: { mendHeal: 1.5, renewalHeal: 1.25 }, action: { 'prof.lifewright.mend': { cooldown: 18 } } },   // N.8c: Renewal 1.15 -> 1.25, Mend cooldown 18 s
    text: 'Mending Touch heals 50% more and its cooldown is 18 s (20 s base). Renewal ticks 25% stronger.',
  },
  'lumen.beastcaller': {
    tier: 'core', name: 'Link', bonus: 0.10, stats: {},
    tweaks: { pet: { regenShare: 1, dmgMul: 1.2 }, action: { 'prof.beastcaller.summon': { cast: 1.2 } } },   // N.8c: + bite x1.2
    text: 'Your Ridgeback regenerates 6 hp/s like you and bites 20% harder. Call Beast casts 1.2 s (1.5 s base).',
  },
  'lumen.dronewright': {
    tier: 'core', name: 'Link', bonus: 0.10, stats: {},
    tweaks: { pet: { regenShare: 1, repairMul: 1.5, hpMul: 1.5, dmgMul: 1.3 }, action: { 'prof.dronewright.deploy': { cast: 1.2 } } },   // N.8c: + hp x1.5, shots x1.3
    text: 'Your Wisp Drone regenerates 6 hp/s like you, has 142 hp (95 base), shoots 30% harder and mends 50% more (9 hp per tick). Deploy Drone casts 1.2 s (1.5 s base).',
  },
  'lumen.aegis': {
    tier: 'niche', name: 'Nano Plate', stats: { regen: 1.35 },   // N.8c: + regen x1.35 always, stance dmgTaken x0.92 (-8 under Terran)
    tweaks: { effectStats: { stance: { regen: 2, dmgTaken: 0.92 } } },
    trick: 'Nano Plate',
    text: 'Regeneration 8.1 hp/s (6 base). While Iron Stance lasts it doubles (16.2 hp/s) and you take 40% less damage (35% base).',
  },
  'lumen.herald': {
    tier: 'niche', name: 'Long Chant', stats: {},
    tweaks: { effectDuration: { chant: 1.4 } },
    tricks: { recallInCombat: { channel: 9, damageBelow: 12 } },   // the one Recall Beacon exception (DESIGN §17.9)
    trick: 'Long Chant',
    text: 'Battle Chant lasts 21 s (15 s base). Beacon: the Recall Beacon works in combat (9 s channel instead of 6 s; hits under 12 hp do not break it).',
  },
  'lumen.ravager': {
    tier: 'niche', name: 'Overclock', stats: {},
    tweaks: { healthyCooldown: { above: 0.9, mul: 0.8 } },
    trick: 'Overclock',
    text: 'Profession cooldowns 20% shorter when you use them at 90% hp or more.',
  },
  'lumen.deadeye': {
    tier: 'niche', name: 'Overclock', stats: {},
    tweaks: { healthyCooldown: { above: 0.9, mul: 0.8 } },
    trick: 'Overclock',
    text: 'Profession cooldowns 20% shorter when you use them at 90% hp or more.',
  },

  // ------------------------------------------------------------------ Kestrel (agility, fast and light)
  'kestrel.ravager': {
    tier: 'core', name: 'Quick Kill', bonus: 0.10, stats: { crit: 0.05, dmgPlayers: 1.12 },   // N.8c: + crit, + damage, Frenzy without the extra damage taken (-15 under Terran)
    tweaks: { effectStats: { frenzy: { speed: 1.0909, dmgTaken: 0.9091 } }, action: { 'prof.ravager.execute': { range: 40 } } },
    text: '+12% damage to soldiers, +5% crit. Frenzy gives +20% speed (+10% base) and no extra damage taken (+10% base). Rend reaches 40 m (35 m base).',
  },
  'kestrel.deadeye': {
    tier: 'core', name: 'Skirmisher', bonus: 0.10, stats: { crit: 0.04, ar: 1.1 },   // N.8c: crit 0.02 -> 0.04, + AR x1.1, settle 0.8 -> 0.7
    tweaks: { settleMul: 0.7 },
    tricks: { followFocus: {} },   // the one auto-focus exception (DESIGN §17.10, N.10d)
    text: 'Ranged weapons ready 30% sooner after you stop (on top of the Deadeye 40%). +10% attack rating, +4% crit. Spotter: with chain combat on, you switch to a team focus mark in range and sight.',
  },
  'kestrel.lifewright': {
    tier: 'niche', name: 'Quickhands', stats: {},
    tweaks: {
      action: { 'prof.lifewright.mend': { cast: 0.7, cooldown: 14, castBreak: null } },
      fx: { mendHeal: 0.8, renewalHeal: 0.8, renewalEvery: 1.1 },
    },
    trick: 'Quickhands', cost: 'Every heal 20% smaller.',
    text: 'Mending Touch cast 0.7 s (1.2 s base) and cooldown 14 s (20 s base), and it works while you move. Renewal ticks every 1.1 s (1.5 s base). Every heal is 20% smaller.',
  },
  'kestrel.aegis': {
    tier: 'niche', name: 'Kiting Tank', stats: { maxHp: -20 },
    tweaks: { effectStats: { stance: { speed: 1.1765 } } },
    trick: 'Kiting Tank', cost: '-20 hp.', mismatch: true,
    warn: 'Thin tank: 170 hp against 215 for a Terran Aegis (135 base race hp). Iron Stance costs no speed.',
    text: 'Iron Stance costs no speed. -20 hp.',
  },
  'kestrel.herald': {
    tier: 'niche', name: 'Pathfinder', stats: {},
    tweaks: { fx: { fleetRadius: 1.4 }, effectDuration: { fleet: 1.33, chant: 1.2 } },   // N.8c: + Battle Chant x1.2 duration
    trick: 'Pathfinder',
    text: 'Fleetfoot reaches 21 m (15 m base) and lasts 8 s (6 s base). Battle Chant lasts 18 s (15 s base).',
  },
  'kestrel.beastcaller': {
    tier: 'niche', name: 'Packrunner', stats: {},
    tweaks: { pet: { speedMul: 1.12, dmgMul: 1.2 } },   // N.8c: the hp cost (x0.9) gone, + bite x1.2
    trick: 'Packrunner',
    text: 'Your Ridgeback runs 12% faster (11.8 m/s) and bites 20% harder.',
  },
  'kestrel.dronewright': {
    tier: 'niche', name: 'Swift Wisp', stats: {},
    tweaks: { pet: { speedMul: 1.12, dmgMul: 1.2, hpMul: 1.2 } },   // N.8c: the mend cost (x0.9) gone, + shots x1.2, + hp x1.2
    trick: 'Swift Wisp',
    text: 'Your Wisp Drone flies 12% faster (13.4 m/s), has 114 hp (95 base) and shoots 20% harder.',
  },
};
