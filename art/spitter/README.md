# Spitter: source art

- `three-quarter.jpg`, `back.jpg`, `three-quarter-left.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a
  prompt written for this game, with the Broodmother and Skitter art as style references (2026-12-27).
- `spitter-raw.glb`: `three-quarter` and `back` (`three-quarter-left` was meant as a profile but is close to a mirror image of the main view) turned into a mesh by
  TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7, 2026-12-28), sealed and thinned to 60,000 triangles.

`node tools/creatures/build-rigged.mjs spitter` makes the shipped model (rig in `tools/creatures/rigs/spitter.mjs`). The sac is slack in the walk and full in the idle clip, so it swells while the Spitter settles to spit (`spit.settle`).
