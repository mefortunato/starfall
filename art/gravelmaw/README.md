# Gravelmaw (the heavy camp beast): source art

- `three-quarter.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written
  for this game (2026-12-28).
- `gravelmaw-raw.glb`: `three-quarter` and `back` (`side` is the reference for length and legs) turned into a mesh by
  TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7, 2026-12-28), sealed and thinned to 60,000 triangles.

`node tools/creatures/build-rigged.mjs gravelmaw` makes the shipped model (rig in `tools/creatures/rigs/gravelmaw.mjs`). The stone front and the soft violet rump tell players about the frontal damage cut it shares with the Carapace (`front: 0.4` in
`shared/game/aliens-data.js`).
