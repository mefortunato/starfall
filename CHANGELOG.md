# Changelog

What changed in each release. Newest first. Format: `docs/RELEASE_NOTES_TEMPLATE.md`.

## Release 0 (pre-alpha) · v0.1.0 · in progress

The first public test build: a playable base-building and first-person battle for two factions, solo against AI or
online.

### New
- Two factions (Aurex Consortium, The Unbound), four races, seven professions with race pairings, commander and
  soldier seats, bots and an AI commander in every empty seat.
- Combat with targeting, a hotbar, melee and ranged weapons, gear, loot, perks, alien camps and nests, and a minimap.
- Personal perks are a roguelike draft: 20 levels, three cards per level (role, build, wild), keystones, rerolls, and a
  picker that opens on the respawn screen (K, keys 1/2/3, R). Bots draft their own builds.
- Every hotbar action has its own icon, and opening the action book (N) names each slot.
- First-run tips, a How to play panel, and a version label on the menu.
- Graphics presets (low, medium, high) chosen from your device.
- A new look: golden-hour light and haze, a ringed planet over scanned cliffs and ground, fields of moving grass (Medium and
  High), ambient occlusion and light shafts (High), worn armour and hulls, and a redesigned menu and HUD.
- New soldiers: male and female bodies for each race, eight armour families whose pieces fit the body one by one, and
  running, turning and slopes with arms and legs in step.
- New models for all eleven weapons, with extra parts on better ones, held in both hands in first and third person.
- A "Report a bug or idea" form in the menu footer and the key-binding screen.
- Online play on one shared match, with a "server full" and "online is off" message instead of a dead button.

### For hosts
- Several matches per server (`MAX_MATCHES`, default 4): the default public match plus matches created through the lobby protocol; `GET /api/matches` lists them. Lobby screen to follow.
- `/healthz`, limits on connections, players, message rate and size, clean shutdown, `DISABLE_ONLINE=1` solo fallback,
  a privacy-light JSON log. See `docs/DEPLOY.md`.
- WebSocket compression on by default: about 87% less outbound traffic per online player (68 MB to 9 MB per
  player-hour) for about 0.2% of a core per player. `WS_COMPRESSION=0` turns it off.

### Known problems
- Race models and movement still look rough in places.
- No audio yet.
