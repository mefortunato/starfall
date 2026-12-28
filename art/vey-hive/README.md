# Vey hive: source art

- `front.jpg`, `back.jpg`, `top.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written for
  this game (2026-12-27).
- `hive-raw.glb`: those three views turned into a mesh by TRELLIS (Microsoft, MIT) in the Hugging Face Space
  `trellis-community/TRELLIS`: `/generate_and_extract_glb`, multi-image mode, `stochastic`, seed 7, 25 + 25 steps, guidance 7.5 and 3,
  simplify 0.9, texture 2048 (stored here as WebP). 34,240 triangles.

`node tools/creatures/build-hive.mjs` makes the shipped `client/public/models/vey-hive.glb` from it (numbers in
`client/src/hive-kit-data.js`). None of this folder is in the build.
