// Tunable numbers of the death drop (DESIGN §4, roadmap D.1). The rule itself is in systems/death-drop.js.

export const DEATH_DROP = {
  count: 1,                // found items a death drops into the backpack crate
  band: [0.25, 0.75],      // with 4+ candidates the pick is uniform over this quantile range of the rating ranking
  attuneSeconds: [120, 240, 360, 480, 600], // by item tier 1..5: seconds a found item must be carried (carrier alive) before it is attuned and never drops
  seedSalt: 0x0d1e0d12,    // XORed into the match seed for the pick stream
};
