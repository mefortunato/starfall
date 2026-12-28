# Broodmother: source art

- `front.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written for
  this game, with the hive and Hive Tyrant art as style references (2026-12-27). Shrunk to 1024 px.
- `broodmother-raw.glb`: the front and back views turned into a mesh by TRELLIS (Microsoft, MIT), run on a plain CPU instead of the
  hosted Space (seed 7, 2026-12-28); its surface was then sealed, thinned to 60,000 triangles and painted from TRELLIS's own colours.
  Small dark slits on the plates are left to clean up. The side view leans towards three-quarter, so it was not used.

Not in the game yet. Next: a build like `tools/creatures/build-tyrant.mjs`. She never moves
(`speed: 0`) and stands at the centre of the nest, so she is to rise out of the hive's mouth; the hit box has to go up with her,
and melee soldiers and bots must still reach her.
