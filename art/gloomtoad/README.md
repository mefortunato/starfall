# Gloomtoad (the ranged camp beast): source art

- `three-quarter.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written
  for this game (2026-12-28).
- `gloomtoad-raw.glb`: `three-quarter` and `side` turned into a mesh by TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7,
  2026-12-28), sealed and thinned to 60,000 triangles. A first try with `back` scattered the mushrooms; this one sets them in two rows, where
  the art has one row of three.

`node tools/creatures/build-rigged.mjs gloomtoad` makes the shipped model (rig in `tools/creatures/rigs/gloomtoad.mjs`). The throat pouch is
slack in the hop and full in the idle clip, so it swells while the toad settles to spit (`spit.settle`).
