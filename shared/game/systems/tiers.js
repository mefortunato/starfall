// What everyone, spectators included, is told about the two teams' stronghold tiers (DESIGN §17.19 D): welcome.sys.tiers = [t0, t1].
// The tiers themselves are research (systems/production.js), which broadcasts `tier` { team, tier } when one is reached.
// Client half: client/src/systems/tiers.js.

export default function tiers(match) {
  return {
    id: 'tiers',
    observe: true,
    welcome: () => [0, 1].map((t) => match.production?.tierOf(t) ?? 1),
  };
}
