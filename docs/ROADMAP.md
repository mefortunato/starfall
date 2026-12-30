# Roadmap

What is left to do and the decisions in force. Keep it to about a page: replace lines rather than appending, and delete what is
done (`CHANGELOG.md` says what shipped, git history holds the rest). Game rules and reasons are in `docs/DESIGN.md`.

## Where things stand (2026-12-29)

v0.2 is live. Each merge to `main` runs `npm run check`, builds the image and deploys it; the server is connected to Turso.
Work runs as threads in one Claude project, one branch and pull request per thread.

## Needs a playtest

Built, but not yet judged by people:

- Controller: stick speed and button layout on a real gamepad (no aim assist for sticks).
- Feel: movement, swing assist, melee units, profession extras, the perk picker and card numbers.
- Balance: races one on one, war room (assault bonus, supply, early attention), feint and lodestone tuning, how easily wiretaps
  are found, repairing with E (speed, price), the contribution score, Window Intel and Deep Scan modules,
  cosmetic unlock thresholds, soldier depots, ore packs and the gather order (§17.7: prices, reach, AI order rate).
- Maps and first contact: lane widths and gate chokes, The Braid, the training match with real beginners.
- Sound: the soundtrack (track matching, loop seams, when battle music starts and stops).
- Frame rate on a real graphics card (High) and a Chromebook (Low).
- Running look: Sprinter or Runner (Controls > Movement options). Sprinter is the default until chosen.

## Open work

- Blitz perk: the instant relay during field windows is not built (DESIGN §7.3).
- Braid: back road attacks often break up before the rear gate; `tools/balance.mjs` has no `--map`.
- Movement: hard strafe changes still slide a little; there are no strafe clips.
- Aliens do not target walls or decoys; turrets miss a Skitter hugging them.
- Bots: resurrection is rare (most allies die far from their healer, and damage breaks most casts). Ram carriers use the
  Breaching Blow when in reach but seldom get there. A lone bot clears nests better without the Lure than with it, and the
  flank nest targets (DESIGN §17.11) are not met (`tools/solo-clear.mjs`).
- Weapon mods: `swapSpeed` does nothing, because switching has no delay.
- Online: no account-wide ban or report review screen, no friends
  list, no viewing other players or leaderboards.
- Gate: `npm run gate` should pass without flakes before a release.
- Cleanup: drop the unused Dino from `creatures.glb` at its next rebuild (needs the raw pack).

## Ideas, not decided

An automatic spectator director, a place in the next battle's queue, marks on a replay's time line, trading, seasons, more
alien species and field types (DESIGN §15), trees that hide a beacon (§17.13).

## Owner items

- Confirm the MIT licence and the MakeHuman CC0 pack notes (`docs/ASSETS.md`).

## Decisions in force

Ask before changing balance or adding a mechanic.

- One way to fight: you aim everything, and Tab only marks (DESIGN §16.9).
- First person, with a third-person zoom on the mouse wheel. Desktop-first (§2).
- Guns for the Deadeye only. Own soldier and weapon models.
- Combat is slow and strategic (§16.7). Sprint is hold-Shift with stamina.
- Camps are the item source and nests give alien XP (§17.12). The Team Locker shares items. No nests on Control Fields.
- Vey are green. F-keys stay; key defaults use letters, digits, modifiers and F-keys only.
- Bots draft with people in contribution order.
