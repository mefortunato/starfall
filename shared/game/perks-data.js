// Alien XP and perk cards (P2.4; docs/DESIGN.md §7.3). All tunables live here, the logic is in
// systems/perks.js.
//
// A card: { id, branch, name, desc, weight, fx, needs?, stub? }
//   weight  how good the AI commander and the auto-pick consider it (see PERKS.score)
//   fx      what it changes for its team, read by the system. Keys (multipliers combine by
//           multiplying, the ADDITIVE ones by adding):
//             stats            { dmgPlayers: 1.08, ... }  soldier stats (stats.js), via playerStats
//             respawn          seconds added to the respawn delay (negative = faster)
//             turretHp, wallCost, turretRange, structDmgTaken, buildTime, relayBuildTime,
//             income, surgeRepair, powerCost, alienXp   multipliers
//             strongholdRegen  hp/s the stronghold regenerates
//             vaultSlots       extra Vault slots (read by the vault system, Phase 4)
//   needs   a match capability the card relies on ('vault'): not offered while match[needs] is missing
//   stub    the effect is not wired yet (a note, see systems/perks.js header)

export const PERKS = {
  maxLevel: 10,
  // XP to go from level 1 to 2; each further level needs `growth` times the previous one.
  baseXp: 150,
  growth: 1.2,
  // +40% XP per level the team is behind the other team.
  catchUp: 0.4,
  // A commander has this many seconds to pick, then the best-scoring offered card is taken.
  pickSeconds: 20,
  offerSize: 3,
  // A capstone is offered at these levels to a team holding at least `capstoneNeeds` cards of its branch.
  capstoneLevels: [5, 10],
  capstoneNeeds: 2,
  // Wire: at most one xp message per team per this many seconds.
  xpMessageEvery: 1,
  // Scoring (AI commander and auto-pick): card weight + sameBranch per card already owned in the card's
  // branch (heading for a capstone, but not so much that a good card elsewhere is ignored) + capstone for a capstone.
  // A capstone the other team already holds scores sameCapstone less (the teams end up with different sets).
  // Stub cards (effect not wired yet) score stubPenalty less.
  score: { sameBranch: 0.6, capstone: 8, sameCapstone: 9, stubPenalty: 9 },
  maxCapstoneCards: 2, // at most this many capstones in one offer
};

/** Stats whose card values add up instead of multiplying (all other fx keys multiply, default 1). */
export const ADDITIVE_FX = ['respawn', 'strongholdRegen', 'vaultSlots'];

export const BRANCHES = {
  assault: { name: 'Assault', capstone: 'assault.blitz' },
  bastion: { name: 'Bastion', capstone: 'bastion.fortress' },
  hunter: { name: 'Hunter', capstone: 'hunter.tamer' },
  logistics: { name: 'Logistics', capstone: 'logistics.requisition' },
};
export const BRANCH_IDS = Object.keys(BRANCHES);

export const CARDS = [
  // ---------------------------------------------------------------- Assault
  { id: 'assault.dmg', branch: 'assault', name: 'Hard Rounds', desc: '+8% damage to enemy soldiers.', weight: 6, fx: { stats: { dmgPlayers: 1.08 } } },
  { id: 'assault.respawn', branch: 'assault', name: 'Quick Printers', desc: 'Soldiers respawn 2 s sooner.', weight: 5.5, fx: { respawn: -2 } },
  { id: 'assault.reload', branch: 'assault', name: 'Slick Magazines', desc: 'Reload 12% faster.', weight: 4.5, fx: { stats: { reload: 0.88 } } },
  { id: 'assault.speed', branch: 'assault', name: 'Light Boots', desc: '+5% movement speed.', weight: 4, fx: { stats: { speed: 1.05 } } },
  {
    id: 'assault.blitz', branch: 'assault', capstone: true, name: 'Blitz',
    desc: 'Field Relays build in half the time (instantly during field windows once they exist).', weight: 6,
    // TODO(Phase 3, Control Fields): relays build instantly while a field window is open.
    fx: { relayBuildTime: 0.5 },
  },

  // ---------------------------------------------------------------- Bastion
  { id: 'bastion.turret', branch: 'bastion', name: 'Hardened Turrets', desc: 'Turret hp +20%.', weight: 5, fx: { turretHp: 1.2 } },
  { id: 'bastion.walls', branch: 'bastion', name: 'Salvaged Plating', desc: 'Barrier Walls cost 30% less.', weight: 4, fx: { wallCost: 0.7 } },
  { id: 'bastion.range', branch: 'bastion', name: 'Long Barrels', desc: 'Turret range +10%.', weight: 4.5, fx: { turretRange: 1.1 } },
  { id: 'bastion.armor', branch: 'bastion', name: 'Reactive Armor', desc: 'Your structures take 8% less damage.', weight: 5.5, fx: { structDmgTaken: 0.92 } },
  {
    id: 'bastion.fortress', branch: 'bastion', capstone: true, name: 'Fortress',
    desc: 'Your stronghold regenerates 10 hp/s.', weight: 7, fx: { strongholdRegen: 10 },
  },

  // ---------------------------------------------------------------- Hunter
  { id: 'hunter.xp', branch: 'hunter', name: 'Trophy Hunters', desc: '+15% alien XP.', weight: 5, fx: { alienXp: 1.15 } },
  { id: 'hunter.hp', branch: 'hunter', name: 'Thick Hides', desc: '+12 hp for every soldier.', weight: 5, fx: { stats: { maxHp: 12 } } },
  { id: 'hunter.regen', branch: 'hunter', name: 'Field Medics', desc: 'Soldiers regenerate health 25% faster.', weight: 3.5, fx: { stats: { regen: 1.25 } } },
  {
    id: 'hunter.vault', branch: 'hunter', name: 'Deep Pockets', desc: '+1 Vault slot.', weight: 4, needs: 'vault', stub: true,
    // TODO(Phase 4, Vault): the vault system reads match.perks.value(team, 'vaultSlots'). Not offered until match.vault exists.
    fx: { vaultSlots: 1 },
  },
  {
    id: 'hunter.tamer', branch: 'hunter', capstone: true, name: 'Tamer',
    desc: 'Cleared nests near your territory fight for you until they regrow.', weight: 5, stub: true,
    // TODO(Phase 3, Control Fields / nests): owning it is tracked (match.perks.has(team, 'hunter.tamer')); the aliens
    // system has to let a cleared nest's brood side with that team. Until then the card has no effect beyond a small
    // alien XP bonus, so it scores low.
    fx: { alienXp: 1.1 },
  },

  // ---------------------------------------------------------------- Logistics
  { id: 'logistics.income', branch: 'logistics', name: 'Flux Tithe', desc: '+10% flux income.', weight: 6.5, fx: { income: 1.1 } },
  { id: 'logistics.build', branch: 'logistics', name: 'Prefab Kits', desc: 'Structures build 15% faster.', weight: 5, fx: { buildTime: 0.85 } },
  { id: 'logistics.repair', branch: 'logistics', name: 'Patch Foam', desc: 'Nano Surge repairs 25% more structure hp.', weight: 3.5, fx: { surgeRepair: 1.25 } },
  { id: 'logistics.power', branch: 'logistics', name: 'Orbital Contract', desc: 'Commander powers cost 10% less flux.', weight: 4.5, fx: { powerCost: 0.9 } },
  {
    id: 'logistics.requisition', branch: 'logistics', capstone: true, name: 'Requisition',
    desc: 'An extra commander power: Supply Drop (a guaranteed Tier 3 cache).', weight: 5, stub: true,
    // TODO: needs a new commander power (data.js POWERS + usePower in match.js) and the loot system's crate
    // spawner. Owning it is tracked (match.perks.has(team, 'logistics.requisition')); until then it makes every
    // commander power cost 10% less, so it is not dead weight.
    fx: { powerCost: 0.9 },
  },
];

export const CARD_BY_ID = Object.fromEntries(CARDS.map((c) => [c.id, c]));
