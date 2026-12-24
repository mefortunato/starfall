// Tunables for personal perks: the roguelike draft (docs/DESIGN.md §16.5, system shared/game/systems/personal-perks.js).
// Per soldier, per match: XP from kills, assists, structure damage, healing and repair, revives and alien kills grows a
// level; every level from 2 up offers 3 cards (role, deepen, wild slots) and the soldier takes one. Nothing here is
// persistent: a new match starts everyone at level 1 with no cards. Every number lives here, none in the logic.

export const PP = {
  maxLevel: 20,
  baseXp: 100,            // XP from level 1 to 2 (about one kill)
  growth: 1.06,           // each level needs this much more than the one before (level 18 ~ 2800 XP, level 20 ~ 3400)
  catchUp: 1.3,           // XP multiplier for a soldier below their team's average level (§7.3 style catch-up)
  offerSize: 3,
  rerollEvery: 5,         // one reroll token at levels 5, 10, 15, 20; unspent tokens carry over
  keystoneCap: 3,         // keystones a soldier may hold
  messageEvery: 1,        // s: at most one XP update per player per second (level-ups, picks and rerolls go at once)
  tauntEvery: 0.2,        // s: how often a taunt re-aims the aliens and bots it covers
  auraEvery: 0.5,         // s: how often auras look for allies in reach
  assistWindow: 10,       // s: a soldier who hurt the victim this recently gets the assist XP
  stillSpeed: 0.4,        // m/s: slower than this counts as standing still (the `still` trigger)
  xp: {                   // R.4: about twice the old per-source XP, for 20 levels at ~6% steps (an AI-only sim median of ~15)
    kill: 100,            // an enemy soldier killed
    assist: 50,
    alien: 5,             // x the alien type's xp value (skitter 4 -> 20 ... tyrant 150 -> 750)
    structDamage: 0.12,   // per point of damage to an enemy structure
    structDestroyed: 80,  // bonus for the soldier who destroys one, plus this fraction of its max hp
    structDestroyedHp: 0.03,
    heal: 0.5,            // per hp restored to an ally (Nano Mender and Triage)
    repair: 0.12,         // per hp of repair or construction work on a friendly structure
    revive: 100,
  },
  // The draft (§16.5 "Three slots").
  draft: {
    rarityWeight: { common: 10, rare: 5, keystone: 4 },
    deepenPerTag: 1.5,    // deepen slot: weight x (1 + this x owned count of each shared tag)
    deepenCombo: 2,       // deepen slot: extra weight multiplier for a combo whose requirements are now met
    wildOffRole: 1.5,     // wild slot: cards without the soldier's role tag weigh this much more
    // Wild slot: the share of the slot's weight that keystones take, by level (linear between points; none before 3).
    keystoneShare: [[1, 0], [2, 0], [3, 0.05], [6, 0.1], [12, 0.2], [20, 0.25]],
  },
};

/** Role tags (= profession roles, professions-data.js ROLES) and theme tags. */
export const ROLE_TAGS = ['tank', 'healer', 'support', 'damage', 'pet'];
export const THEME_TAGS = ['siege', 'crit', 'mobility', 'sustain', 'melee', 'ranged', 'alien'];
export const TAG_NAMES = {
  tank: 'Tank', healer: 'Healer', support: 'Support', damage: 'Damage', pet: 'Pet',
  siege: 'Siege', crit: 'Crit', mobility: 'Mobility', sustain: 'Sustain', melee: 'Melee', ranged: 'Ranged', alien: 'Alien hunter',
};

/**
 * Timed buffs that triggers give. stats: playerStats additions per stack; stacks add up to maxStacks; a new stack
 * refreshes the duration of all of them.
 */
export const BUFFS = {
  momentum: { name: 'Momentum', duration: 6, maxStacks: 5, stats: { speed: 1.04, fireRate: 1.04 } },
  spree: { name: 'Killing Spree', duration: 6, maxStacks: 1, stats: { crit: 0.1 } },
  breakthrough: { name: 'Breakthrough', duration: 4, maxStacks: 1, stats: { speed: 1.3 } },
  huntersRush: { name: "Hunter's Rush", duration: 4, maxStacks: 1, stats: { speed: 1.2, dmgPlayers: 1.05 } },
  rooted: { name: 'Rooted', duration: 0, maxStacks: 1, stats: { def: 4, ar: 1.1 } },      // held while standing still
};

/**
 * The card pool. A card: { id, name, desc, kind ('role' | 'theme' | 'combo' | 'keystone'), rarity ('common' | 'rare' |
 * 'keystone'), tags, maxStacks (default 1), stats?, attack?, pet?, xpMul?, fx?, action?, triggers?, requires?,
 * excludes?, ai? }.
 *   stats     playerStats additions (shared/game/stats.js), per stack
 *   attack    modifyAttack tweaks, per stack: structDmgMul, meleeDmgMul, meleeArMul, rangedArMul, alienDmgMul
 *   pet       your pet's multipliers when called: hpMul, dmgMul, speedMul, repairMul
 *   xpMul     { source: multiplier } on that XP source (PP.xp keys)
 *   fx        named multipliers: triageMul, markDuration, chargeMul (perk actions); the rest are read by the profession extras
 *             (match.pperks.mod; systems/extras.js and extras/*.js)
 *   action    perk action unlocked (records in PERK_ACTIONS below)
 *   triggers  [{ kind, ... }] handled once each in the system: onKill { buff }, onKillReset { action }, onStructureKill
 *             { buff }, onAlienKill { buff }, still { after, buff }, leech { frac }, healTaken { mul }, overflow { frac,
 *             maxFrac, decay }, repair { mul }, echo { chance, cdMul }, lowHp { below, shieldFrac, decay }, aura { radius,
 *             stats }, bonded { share }
 *   requires  { tags: { tag: count }, cards: [ids], prof: [profession ids], rank (of the
 *             profession's extra, §17.20), guns: true (someone who may carry guns) }: all must hold to be offered
 *   excludes  card ids that cannot be held together (checked both ways)
 *   ai        bots' extra weight for the card (bot-perks.js); default 0
 */
const C = (o) => ({ maxStacks: 1, tags: [], ...o });

export const CARDS = [
  // ---------------------------------------------------------------- role: tank
  C({ id: 'plating', name: 'Plating', kind: 'role', rarity: 'common', tags: ['tank'], maxStacks: 3, stats: { def: 1 }, desc: '+1 defence.' }),
  C({ id: 'reinforced_frame', name: 'Reinforced Frame', kind: 'role', rarity: 'common', tags: ['tank'], maxStacks: 3, stats: { maxHp: 8 }, desc: '+8 health.' }),
  C({ id: 'shock_absorbers', name: 'Shock Absorbers', kind: 'role', rarity: 'common', tags: ['tank'], maxStacks: 2, stats: { dmgTaken: 0.97 }, desc: '3% less damage taken.' }),
  C({ id: 'bulwark_stance', name: 'Bulwark Stance', kind: 'role', rarity: 'common', tags: ['tank'], stats: { maxHp: 5 }, action: 'perk.vanguard.bulwark', ai: 0.5, desc: '+5 health. Action: for 8 s take 30% less damage and move 20% slower.' }),
  C({ id: 'taunt', name: 'Taunt', kind: 'role', rarity: 'common', tags: ['tank'], stats: { def: 1 }, action: 'perk.vanguard.taunt', ai: 0.3, desc: '+1 defence. Action: for 6 s aliens and enemy bots within 25 m attack you.' }),
  // ---------------------------------------------------------------- role: healer
  C({ id: 'steady_beam', name: 'Steady Beam', kind: 'role', rarity: 'common', tags: ['healer'], maxStacks: 4, stats: { heal: 1.04 }, desc: '+4% healing.' }),
  C({ id: 'lifeline', name: 'Lifeline', kind: 'role', rarity: 'common', tags: ['healer'], maxStacks: 2, stats: { heal: 1.02, maxHp: 5 }, desc: '+2% healing, +5 health.' }),
  C({ id: 'field_kit', name: 'Field Kit', kind: 'role', rarity: 'common', tags: ['healer', 'sustain'], maxStacks: 2, stats: { regen: 1.08 }, desc: '+8% health regeneration.' }),
  C({ id: 'triage_field', name: 'Triage Field', kind: 'role', rarity: 'common', tags: ['healer'], stats: { heal: 1.02 }, action: 'perk.medic.triage', ai: 0.6, desc: '+2% healing. Action: heal every ally within 12 m.' }),
  C({ id: 'revive_pulse', name: 'Revive Pulse', kind: 'role', rarity: 'common', tags: ['healer'], stats: { heal: 1.02 }, action: 'perk.medic.revive', ai: 0.5, desc: '+2% healing. Action: redeploy the nearest fallen ally at your side.' }),
  // ---------------------------------------------------------------- role: support
  C({ id: 'mark_target', name: 'Mark Target', kind: 'role', rarity: 'common', tags: ['support'], stats: { crit: 0.02 }, action: 'perk.marksman.mark', ai: 0.5, desc: '+2% crit chance. Action: your team has 25% more attack rating against the target for 10 s.' }),
  C({ id: 'pace_setter', name: 'Pace Setter', kind: 'role', rarity: 'common', tags: ['support', 'mobility'], maxStacks: 2, triggers: [{ kind: 'aura', radius: 15, stats: { speed: 1.03 } }], desc: 'Allies within 15 m (you too) move 3% faster.' }),
  C({ id: 'steadying_presence', name: 'Steadying Presence', kind: 'role', rarity: 'common', tags: ['support'], maxStacks: 2, triggers: [{ kind: 'aura', radius: 15, stats: { ar: 1.03 } }], desc: 'Allies within 15 m (you too) have 3% more attack rating.' }),
  C({ id: 'field_coordination', name: 'Field Coordination', kind: 'role', rarity: 'common', tags: ['support'], maxStacks: 3, stats: { heal: 1.03, ar: 1.02 }, desc: '+3% healing, +2% attack rating.' }),
  C({ id: 'light_pack', name: 'Light Pack', kind: 'role', rarity: 'common', tags: ['support', 'mobility'], maxStacks: 2, stats: { speed: 1.02, jump: 1.05 }, desc: '+2% speed, +5% jump.' }),
  // ---------------------------------------------------------------- role: damage
  C({ id: 'steady_hands', name: 'Steady Hands', kind: 'role', rarity: 'common', tags: ['damage'], maxStacks: 4, stats: { ar: 1.03 }, desc: '+3% attack rating.' }),
  C({ id: 'keen_edge', name: 'Keen Edge', kind: 'role', rarity: 'common', tags: ['damage', 'crit'], maxStacks: 3, stats: { crit: 0.02 }, desc: '+2% crit chance.' }),
  C({ id: 'hollow_points', name: 'Hollow Points', kind: 'role', rarity: 'common', tags: ['damage'], maxStacks: 3, stats: { dmgPlayers: 1.03 }, desc: '+3% damage to soldiers.' }),
  C({ id: 'fast_hands', name: 'Fast Hands', kind: 'role', rarity: 'common', tags: ['damage'], maxStacks: 3, stats: { fireRate: 1.03, reload: 0.97 }, desc: '+3% attack speed, 3% faster reloads.' }),
  C({ id: 'called_shot', name: 'Called Shot', kind: 'role', rarity: 'common', tags: ['damage', 'crit'], stats: { crit: 0.02 }, action: 'perk.marksman.called', ai: 0.5, desc: '+2% crit chance. Action: your next attack cannot miss and is a critical hit.' }),
  // ---------------------------------------------------------------- role: pet
  C({ id: 'pack_bond', name: 'Pack Bond', kind: 'role', rarity: 'common', tags: ['pet'], maxStacks: 3, pet: { hpMul: 1.1 }, requires: { prof: ['beastcaller', 'dronewright'] }, desc: 'Your pet has 10% more health (from its next call). Pet professions.' }),
  C({ id: 'sharpened_instinct', name: 'Sharpened Instinct', kind: 'role', rarity: 'common', tags: ['pet'], maxStacks: 3, pet: { dmgMul: 1.08 }, requires: { prof: ['beastcaller', 'dronewright'] }, desc: 'Your pet deals 8% more damage (from its next call). Pet professions.' }),
  C({ id: 'quick_paws', name: 'Quick Paws', kind: 'role', rarity: 'common', tags: ['pet', 'mobility'], maxStacks: 2, pet: { speedMul: 1.06 }, stats: { speed: 1.01 }, desc: 'Your pet moves 6% faster, you 1%.' }),
  C({ id: 'kinship', name: 'Kinship', kind: 'role', rarity: 'common', tags: ['pet', 'sustain'], maxStacks: 2, pet: { hpMul: 1.05 }, stats: { maxHp: 6 }, desc: '+6 health; your pet has 5% more health.' }),
  C({ id: 'mending_link', name: 'Mending Link', kind: 'role', rarity: 'common', tags: ['pet', 'healer'], maxStacks: 2, pet: { repairMul: 1.15 }, stats: { heal: 1.02 }, requires: { prof: ['dronewright'] }, desc: 'Your drone mends you 15% more; +2% healing. Dronewright.' }),
  // ---------------------------------------------------------------- themes
  C({ id: 'shaped_charges', name: 'Shaped Charges', kind: 'theme', rarity: 'common', tags: ['siege'], maxStacks: 4, stats: { dmgStructures: 1.04 }, desc: '+4% damage to structures.' }),
  C({ id: 'charge_placement', name: 'Charge Placement', kind: 'theme', rarity: 'common', tags: ['siege'], stats: { dmgStructures: 1.02 }, action: 'perk.breacher.charge', ai: 0.4, desc: '+2% damage to structures. Action: plant a charge on an enemy structure; after 3 s it deals heavy damage.' }),
  C({ id: 'overpressure', name: 'Overpressure', kind: 'theme', rarity: 'rare', tags: ['siege'], attack: { structDmgMul: 1.03 }, action: 'perk.breacher.overpressure', requires: { tags: { siege: 1 } }, ai: 0.4, desc: '+3% damage to structures. Action: your next 3 attacks against structures deal 50% more. Needs 1 siege card.' }),
  C({ id: 'precision', name: 'Precision', kind: 'theme', rarity: 'common', tags: ['crit'], maxStacks: 3, stats: { crit: 0.015, critMul: 1.04 }, desc: '+1.5% crit chance, +4% crit damage.' }),
  C({ id: 'vital_strikes', name: 'Vital Strikes', kind: 'theme', rarity: 'rare', tags: ['crit'], maxStacks: 2, stats: { critMul: 1.1 }, desc: '+10% crit damage.' }),
  C({ id: 'fleet_boots', name: 'Fleet Boots', kind: 'theme', rarity: 'common', tags: ['mobility'], maxStacks: 2, stats: { speed: 1.03 }, desc: '+3% speed.' }),
  C({ id: 'spring_step', name: 'Spring Step', kind: 'theme', rarity: 'common', tags: ['mobility'], stats: { jump: 1.1, speed: 1.015 }, desc: '+10% jump, +1.5% speed.' }),
  C({ id: 'field_regeneration', name: 'Field Regeneration', kind: 'theme', rarity: 'common', tags: ['sustain'], maxStacks: 3, stats: { regen: 1.1 }, desc: '+10% health regeneration.' }),
  C({ id: 'hardened', name: 'Hardened', kind: 'theme', rarity: 'common', tags: ['sustain'], maxStacks: 3, stats: { maxHp: 7 }, desc: '+7 health.' }),
  C({ id: 'close_quarters', name: 'Close Quarters', kind: 'theme', rarity: 'common', tags: ['melee'], maxStacks: 3, attack: { meleeDmgMul: 1.05 }, desc: '+5% damage with melee weapons.' }),
  C({ id: 'brawler', name: 'Brawler', kind: 'theme', rarity: 'common', tags: ['melee', 'tank'], maxStacks: 2, attack: { meleeArMul: 1.04 }, stats: { def: 0.5 }, desc: '+4% attack rating with melee weapons, +0.5 defence.' }),
  C({ id: 'long_sight', name: 'Long Sight', kind: 'theme', rarity: 'common', tags: ['ranged'], maxStacks: 3, attack: { rangedArMul: 1.04 }, requires: { guns: true }, desc: '+4% attack rating with ranged weapons.' }),
  C({ id: 'quick_reload', name: 'Quick Reload', kind: 'theme', rarity: 'common', tags: ['ranged'], maxStacks: 2, stats: { reload: 0.93, magazine: 1.1 }, requires: { guns: true }, desc: '7% faster reloads, 10% larger magazines.' }),
  C({ id: 'xeno_tracker', name: 'Xeno Tracker', kind: 'theme', rarity: 'common', tags: ['alien'], maxStacks: 3, attack: { alienDmgMul: 1.06 }, desc: '+6% damage to aliens.' }),
  C({ id: 'trophy_hunter', name: 'Trophy Hunter', kind: 'theme', rarity: 'rare', tags: ['alien'], maxStacks: 2, attack: { alienDmgMul: 1.03 }, xpMul: { alien: 1.25 }, desc: '+25% XP from alien kills, +3% damage to aliens.' }),
  // ---------------------------------------------------------------- the profession extras (DESIGN §17.20): offered once the move is opened
  C({ id: 'hot_blood', name: 'Hot Blood', kind: 'theme', rarity: 'common', tags: ['melee'], maxStacks: 2, fx: { charge: 1.12 }, requires: { prof: ['aegis', 'lifewright', 'ravager', 'herald', 'beastcaller', 'dronewright'], rank: 1 }, ai: 0.3, desc: 'You gain 12% more charge.' }),
  C({ id: 'aftershock', name: 'Aftershock', kind: 'role', rarity: 'common', tags: ['tank', 'melee'], maxStacks: 2, fx: { slam: 1.2 }, requires: { prof: ['aegis'], rank: 1 }, ai: 0.4, desc: 'Your Shockwave does 20% more damage.' }),
  C({ id: 'sharp_guard', name: 'Sharp Guard', kind: 'role', rarity: 'common', tags: ['tank'], maxStacks: 2, fx: { timed: 1.25 }, requires: { prof: ['aegis'], rank: 1 }, ai: 0.3, desc: 'A timed guard gives you 25% more charge.' }),
  C({ id: 'retribution', name: 'Retribution', kind: 'role', rarity: 'rare', tags: ['tank', 'melee'], fx: { back: 1.5 }, requires: { prof: ['aegis'], rank: 3 }, ai: 0.4, desc: 'Your Bastion sends back 45% of what it stops (30% base).' }),
  C({ id: 'virulence', name: 'Virulence', kind: 'role', rarity: 'common', tags: ['healer', 'melee'], maxStacks: 2, fx: { poison: 1.2 }, requires: { prof: ['lifewright'], rank: 1 }, ai: 0.4, desc: 'Your poison does 20% more damage.' }),
  C({ id: 'thick_vapours', name: 'Thick Vapours', kind: 'role', rarity: 'common', tags: ['healer'], fx: { cloud: 1.4 }, requires: { prof: ['lifewright'], rank: 2 }, ai: 0.3, desc: 'Your Lethargy cloud stays 7 s (5 s base).' }),
  C({ id: 'symbiosis', name: 'Symbiosis', kind: 'role', rarity: 'rare', tags: ['healer', 'sustain'], fx: { drain: 1.6 }, requires: { prof: ['lifewright'], rank: 3 }, ai: 0.4, desc: 'Contagion heals 40% of the poison damage (25% base).' }),
  C({ id: 'long_shadow', name: 'Long Shadow', kind: 'role', rarity: 'common', tags: ['damage', 'mobility'], maxStacks: 2, fx: { veil: 1.25 }, requires: { prof: ['ravager'], rank: 2 }, ai: 0.3, desc: 'Your Veil lasts 25% longer.' }),
  C({ id: 'open_wounds', name: 'Open Wounds', kind: 'role', rarity: 'rare', tags: ['damage', 'sustain'], fx: { blood: 1.6 }, requires: { prof: ['ravager'], rank: 3 }, ai: 0.4, desc: 'Bloodletting heals you for 80% of its extra damage (50% base).' }),
  C({ id: 'iron_pole', name: 'Iron Pole', kind: 'role', rarity: 'common', tags: ['support'], maxStacks: 2, fx: { pole: 1.3 }, requires: { prof: ['herald'], rank: 1 }, ai: 0.4, desc: 'Your Standard lasts 30% longer and takes 30% more to cut down.' }),
  C({ id: 'broad_banner', name: 'Broad Banner', kind: 'role', rarity: 'common', tags: ['support'], fx: { banner: 1.3 }, requires: { prof: ['herald'], rank: 1 }, ai: 0.3, desc: 'Your Standard reaches 13 m (10 m base).' }),
  C({ id: 'firm_command', name: 'Firm Command', kind: 'role', rarity: 'rare', tags: ['support', 'alien'], fx: { thrall: 1.5 }, requires: { prof: ['herald'], rank: 3 }, ai: 0.4, desc: 'A creature you compel fights for you 50% longer and hits 50% harder.' }),
  C({ id: 'shared_blood', name: 'Shared Blood', kind: 'role', rarity: 'common', tags: ['pet', 'melee'], maxStacks: 2, fx: { petMend: 1.4 }, requires: { prof: ['beastcaller', 'dronewright'], rank: 1 }, ai: 0.4, desc: 'Your blows mend your pet 40% more.' }),
  C({ id: 'long_leap', name: 'Long Leap', kind: 'role', rarity: 'rare', tags: ['pet', 'mobility'], fx: { leap: 1.3 }, requires: { prof: ['beastcaller'], rank: 2 }, ai: 0.3, desc: 'Your beast pounces from up to 13 m (10 m base).' }),
  C({ id: 'packed_charge', name: 'Packed Charge', kind: 'role', rarity: 'common', tags: ['pet'], maxStacks: 2, fx: { wire: 1.2 }, requires: { prof: ['dronewright'], rank: 2 }, ai: 0.4, desc: 'Your Tripwires do 20% more damage.' }),
  C({ id: 'autoloader', name: 'Autoloader', kind: 'role', rarity: 'rare', tags: ['pet', 'siege'], fx: { rig: 0.75 }, requires: { prof: ['dronewright'], rank: 3 }, ai: 0.4, desc: 'Your drone\'s siege launcher fires 25% sooner.' }),
  // ---------------------------------------------------------------- combos (need tags already owned)
  C({ id: 'second_opinion', name: 'Second Opinion', kind: 'combo', rarity: 'rare', tags: ['healer'], fx: { triageMul: 1.4 }, stats: { heal: 1.03 }, requires: { tags: { healer: 2 }, cards: ['triage_field'] }, desc: 'Triage Field heals 40% more; +3% healing. Needs Triage Field and 2 healer cards.' }),
  C({ id: 'breakthrough', name: 'Breakthrough', kind: 'combo', rarity: 'rare', tags: ['siege', 'mobility'], triggers: [{ kind: 'onStructureKill', buff: 'breakthrough' }], stats: { dmgStructures: 1.03 }, requires: { tags: { siege: 2, mobility: 1 } }, desc: 'Destroying a structure gives a 4 s sprint (+30% speed); +3% damage to structures. Needs 2 siege, 1 mobility.' }),
  C({ id: 'juggernaut', name: 'Juggernaut', kind: 'combo', rarity: 'rare', tags: ['tank', 'melee'], stats: { def: 2 }, attack: { meleeDmgMul: 1.08 }, requires: { tags: { tank: 2, melee: 1 } }, desc: '+2 defence, +8% melee damage. Needs 2 tank, 1 melee.' }),
  C({ id: 'executioner', name: 'Executioner', kind: 'combo', rarity: 'rare', tags: ['damage', 'melee'], triggers: [{ kind: 'onKillReset', action: 'prof.ravager.execute' }], requires: { tags: { damage: 2 }, prof: ['ravager'] }, ai: 0.5, desc: 'A kill resets the cooldown of Execute. Needs 2 damage cards; Ravager.' }),
  C({ id: 'dead_center', name: 'Dead Center', kind: 'combo', rarity: 'rare', tags: ['damage', 'ranged'], triggers: [{ kind: 'onKillReset', action: 'prof.deadeye.pinpoint' }], requires: { guns: true, tags: { damage: 2 }, prof: ['deadeye'] }, ai: 0.5, desc: 'A kill resets the cooldown of Pinpoint. Needs 2 damage cards; Deadeye.' }),
  C({ id: 'killing_spree', name: 'Killing Spree', kind: 'combo', rarity: 'rare', tags: ['damage', 'crit'], triggers: [{ kind: 'onKill', buff: 'spree' }], requires: { tags: { damage: 2, crit: 1 } }, desc: 'A kill gives +10% crit chance for 6 s. Needs 2 damage, 1 crit.' }),
  C({ id: 'pack_tactics', name: 'Pack Tactics', kind: 'combo', rarity: 'rare', tags: ['pet'], pet: { dmgMul: 1.15 }, stats: { ar: 1.03 }, requires: { tags: { pet: 2 }, prof: ['beastcaller', 'dronewright'] }, desc: 'Your pet deals 15% more damage; +3% attack rating. Needs 2 pet cards.' }),
  C({ id: 'rally_point', name: 'Rally Point', kind: 'combo', rarity: 'rare', tags: ['support'], fx: { markDuration: 1.5 }, stats: { ar: 1.02 }, requires: { tags: { support: 2 }, cards: ['mark_target'] }, desc: 'Mark Target lasts 50% longer; +2% attack rating. Needs Mark Target and 2 support cards.' }),
  C({ id: 'last_stand', name: 'Last Stand', kind: 'combo', rarity: 'rare', tags: ['sustain', 'tank'], triggers: [{ kind: 'lowHp', below: 0.3, shieldFrac: 0.2, decay: 4 }], requires: { tags: { tank: 2, sustain: 1 } }, desc: 'Once a life, dropping under 30% health gives a shield of 20% of your health. Needs 2 tank, 1 sustain.' }),
  C({ id: 'hunters_rush', name: "Hunter's Rush", kind: 'combo', rarity: 'rare', tags: ['alien', 'mobility'], triggers: [{ kind: 'onAlienKill', buff: 'huntersRush' }], requires: { tags: { alien: 1, mobility: 1 } }, desc: 'An alien kill gives +20% speed and +5% damage to soldiers for 4 s. Needs 1 alien hunter, 1 mobility.' }),
  // ---------------------------------------------------------------- keystones (bend a rule, with a cost; at most PP.keystoneCap)
  C({ id: 'leech_rounds', name: 'Leech Rounds', kind: 'keystone', rarity: 'keystone', tags: ['sustain'], triggers: [{ kind: 'leech', frac: 0.05 }, { kind: 'healTaken', mul: 0.5 }], excludes: ['overflow'], ai: 0.2, desc: '5% of the damage you deal heals you. Healing you receive from anything else is halved.' }),
  C({ id: 'field_engineer', name: 'Field Engineer', kind: 'keystone', rarity: 'keystone', tags: ['healer', 'siege'], triggers: [{ kind: 'repair', mul: 2 }], stats: { heal: 0.85 }, ai: 0.1, desc: 'Your repairs on friendly structures are doubled. Healing on soldiers -15%.' }),
  C({ id: 'overflow', name: 'Overflow', kind: 'keystone', rarity: 'keystone', tags: ['healer', 'support'], triggers: [{ kind: 'overflow', frac: 0.5, maxFrac: 0.2, decay: 3 }], stats: { heal: 0.9 }, excludes: ['leech_rounds'], ai: 0.2, desc: 'A heal that tops an ally up gives them a shield of half the heal (up to 20% of their health; it fades). Healing -10%.' }),
  C({ id: 'bonded', name: 'Bonded', kind: 'keystone', rarity: 'keystone', tags: ['pet'], triggers: [{ kind: 'bonded', share: 0.5 }], stats: { dmgPlayers: 0.92 }, requires: { prof: ['beastcaller', 'dronewright'] }, ai: 0.4, desc: 'Your pet gets half of your perk health and damage bonuses (from its next call). You deal 8% less damage.' }),
  C({ id: 'momentum', name: 'Momentum', kind: 'keystone', rarity: 'keystone', tags: ['mobility', 'damage'], triggers: [{ kind: 'onKill', buff: 'momentum' }], stats: { maxHp: -10 }, excludes: ['rooted'], ai: 0.2, desc: 'Kills within 6 s stack +4% speed and attack speed, up to 5. -10 health.' }),
  C({ id: 'rooted', name: 'Rooted', kind: 'keystone', rarity: 'keystone', tags: ['tank', 'ranged'], triggers: [{ kind: 'still', after: 2, buff: 'rooted' }], stats: { speed: 0.95 }, excludes: ['momentum'], ai: 0.2, desc: 'Standing still for 2 s: +4 defence, +10% attack rating until you move. -5% speed.' }),
  C({ id: 'echo', name: 'Echo', kind: 'keystone', rarity: 'keystone', tags: ['support', 'damage'], triggers: [{ kind: 'echo', chance: 0.25, cdMul: 1.15 }], ai: 0.2, desc: 'Each action has a 25% chance to skip its cooldown. Cooldowns are 15% longer.' }),
  C({ id: 'glass_cannon', name: 'Glass Cannon', kind: 'keystone', rarity: 'keystone', tags: ['damage', 'siege'], stats: { dmgPlayers: 1.12, dmgStructures: 1.12, dmgTaken: 1.15 }, ai: 0.2, desc: '+12% damage to soldiers and structures. You take 15% more damage.' }),
];

export const CARDS_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));
export const CARD_IDS = CARDS.map((c) => c.id);
/** Old name kept for callers that only look perks up by id. */
export const PERKS_BY_ID = CARDS_BY_ID;

/** Numbers of the perk actions (handlers read these; the records below hold the cooldowns and casts). */
export const PERK_FX = {
  charge: { dmg: [480, 560], range: 8 },                 // m to the structure's edge; damage when the 3 s cast completes
  overpressure: { attacks: 3, mul: 1.5, window: 15 },    // next 3 attacks vs structures x1.5, within 15 s
  called: { window: 15, critAdd: 1 },                    // the next attack within 15 s cannot miss and crits
  mark: { range: 60, duration: 10, arMul: 1.25 },        // the marked target is easier to hit for the whole team
  triage: { radius: 12, heal: 60 },                      // hp to every ally in reach (x the heal stat)
  revive: { radius: 18, hpFrac: 0.6 },                   // the nearest dead ally returns at the caster with this share of hp
  bulwark: { duration: 8, stats: { dmgTaken: 0.7, speed: 0.8 } },
  taunt: { radius: 25, duration: 6 },
};

/**
 * Action records for match.actions.register (docs/contracts/combat.md, "Action ids and records"). The ids keep their
 * old line names so bindings, icons and bot rules stay stable; `requires.perk` is the card that unlocks the action.
 */
export const PERK_ACTIONS = [
  { id: 'perk.breacher.charge', name: 'Charge Placement', kind: 'perk', icon: 'charge', target: 'enemy', range: PERK_FX.charge.range, los: false,
    cooldown: 45, gcd: true, cast: 3, castBreak: 'both', cost: {}, requires: { perk: 'charge_placement' },
    desc: 'Plant a charge on an enemy structure; after 3 s it deals heavy damage.' },
  { id: 'perk.breacher.overpressure', name: 'Overpressure', kind: 'perk', icon: 'overpressure', target: 'self', range: null, los: false,
    cooldown: 30, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'overpressure' },
    desc: 'Your next 3 attacks against structures deal 50% more damage.' },
  { id: 'perk.marksman.called', name: 'Called Shot', kind: 'perk', icon: 'called', target: 'self', range: null, los: false,
    cooldown: 25, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'called_shot' },
    desc: 'Your next attack cannot miss and is a critical hit.' },
  { id: 'perk.marksman.mark', name: 'Mark Target', kind: 'perk', icon: 'mark', target: 'enemy', range: PERK_FX.mark.range, los: true,
    cooldown: 30, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'mark_target' },
    desc: 'Your team has 25% more attack rating against the target for 10 s.' },
  { id: 'perk.medic.triage', name: 'Triage Field', kind: 'perk', icon: 'triage', target: 'self', range: null, los: false,
    cooldown: 40, gcd: true, cast: 1.5, castBreak: 'move', cost: {}, requires: { perk: 'triage_field' },
    desc: 'Heal every ally within 12 m.' },
  { id: 'perk.medic.revive', name: 'Revive Pulse', kind: 'perk', icon: 'revive', target: 'self', range: null, los: false,
    cooldown: 90, gcd: true, cast: 2, castBreak: 'both', cost: {}, requires: { perk: 'revive_pulse' },
    desc: 'Instantly redeploy the nearest dead ally at your position.' },
  { id: 'perk.vanguard.bulwark', name: 'Bulwark Stance', kind: 'perk', icon: 'bulwark', target: 'self', range: null, los: false,
    cooldown: 40, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'bulwark_stance' },
    desc: 'For 8 s take 30% less damage and move 20% slower.' },
  { id: 'perk.vanguard.taunt', name: 'Taunt', kind: 'perk', icon: 'taunt', target: 'self', range: null, los: false,
    cooldown: 30, gcd: true, cast: 0, castBreak: null, cost: {}, requires: { perk: 'taunt' },
    desc: 'For 6 s aliens and enemy bots within 25 m attack you.' },
];
export const PERK_ACTION_BY_ID = Object.fromEntries(PERK_ACTIONS.map((a) => [a.id, a]));
