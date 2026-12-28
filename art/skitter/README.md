# Skitter: source art

- `three-quarter.jpg`, `rear.jpg`, `top.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written
  for this game, with the Broodmother art as style reference (2026-12-27). Shrunk to 1024 px. Four walking legs and two claw arms.
- `skitter-raw.glb`: `three-quarter` and `top` (the corrected versions with solid legs; `rear` still has half-transparent far legs, so it is a reference only) turned into a mesh by
  TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7, 2026-12-28), sealed and thinned to 60,000 triangles.

`node tools/creatures/build-rigged.mjs skitter` makes the shipped model (rig in `tools/creatures/rigs/skitter.mjs`). Its lime sac glows; kept to 3,600 triangles because it comes in swarms.
