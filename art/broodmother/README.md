# Broodmother: source art

- `front.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written for
  this game, with the hive and Hive Tyrant art as style references (2026-12-27). Shrunk to 1024 px.

Not converted yet. Plan: TRELLIS from the front and back views with the settings in `art/hive-tyrant/README.md` (the side view leans
towards three-quarter, so it is a reference only), then a build like `tools/creatures/build-tyrant.mjs`. She never moves
(`speed: 0`) and stands at the centre of the nest, so she is to rise out of the hive's mouth; the hit box has to go up with her,
and melee soldiers and bots must still reach her.
