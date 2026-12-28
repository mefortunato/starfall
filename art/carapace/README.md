# Carapace: source art

- `three-quarter.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written
  for this game, with the Broodmother and Skitter art as style references (2026-12-27). Afterwards the far legs, which came painted half
  transparent, were made solid by removing the grey background mixed into them; nothing else was changed.
- `carapace-raw.glb`: all three views (`three-quarter` main) turned into a mesh by TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`,
  seed 7, 2026-12-28), sealed and thinned to 60,000 triangles. Without `side` the first try came out with six feet.

`node tools/creatures/build-rigged.mjs carapace` makes the shipped model (rig in `tools/creatures/rigs/carapace.mjs`). The front shield and the
lime sacs on the rump tell players about the frontal damage cut (`front: 0.4` in `aliens-data.js`): there is no lime on the front.
