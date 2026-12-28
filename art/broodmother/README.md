# Broodmother: source art

- `front.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written for
  this game, with the hive and Hive Tyrant art as style references (2026-12-27). Shrunk to 1024 px.
- `broodmother-raw.glb`: the front and back views turned into a mesh by TRELLIS (Microsoft, MIT), run on a plain CPU instead of the
  hosted Space (seed 7, 2026-12-28); its surface was then sealed, thinned to 60,000 triangles and painted from TRELLIS's own colours.
  The side view leans towards three-quarter, so it was not used.

`node tools/creatures/build-rigged.mjs broodmother` makes the shipped model (rig in `tools/creatures/rigs/broodmother.mjs`). She never moves
(`speed: 0`) and stands in the mouth of her hive (`HIVE.brood`), with the hit box to match (`perch`).
