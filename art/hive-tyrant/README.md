# Hive Tyrant: source art

- `front.jpg`, `back.jpg`, `side.jpg`, `three-quarter.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a
  prompt written for this game, with the Vey hive art as style reference (2026-12-27).
- `tyrant-raw.glb`: the front and back views turned into a mesh by TRELLIS (Microsoft, MIT) in the Hugging Face Space
  `trellis-community/TRELLIS`: `/generate_and_extract_glb`, multi-image mode, `stochastic`, seed 7, 25 + 25 steps, guidance 7.5 and 3,
  simplify 0.9, texture 2048 (stored here as WebP). 36,984 triangles.

`node tools/creatures/build-tyrant.mjs` makes the shipped `client/public/models/hive-tyrant.glb` from it: thinned, repainted (lime sacs,
amber eyes, glow map), skinned to our own skeleton, with our own clips. Skeleton, weight regions and clips: `tools/creatures/tyrant-rig-data.mjs`.
For the next creature: a neutral pose with clear gaps between limbs and body is what makes this work. None of this folder is in the build.
