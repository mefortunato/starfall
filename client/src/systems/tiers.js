// Client half of the stronghold tiers (shared/game/systems/production.js, DESIGN §17.19 D): each stronghold wears its team's tier
// (stronghold-tiers.js). Reads welcome.sys.tiers and the `tier` event; both are told to everyone, so spectators see them too.

export default function tiers(game) {
  let at = [1, 1];
  const set = (next) => { if (next) at = [...next]; };
  return {
    id: 'tiers',
    onWelcome: set,
    messages: { tier(m) { at[m.team] = m.tier; } },
    // Strongholds can appear late (vision) and be rebuilt as views: each frame the view is brought up to its team's tier.
    frame() {
      for (const s of game.structures.values()) if (s.data.type === 'stronghold') s.view.setTier(at[s.data.team]);
    },
  };
}
