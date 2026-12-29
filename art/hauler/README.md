# Hauler (the commander's worker and builder): source art

- `front.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from the prompts in
  `prompts.md` (2026-12-28).
- `hauler-raw.glb`: the front and back views turned into a mesh by TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7,
  2026-12-28), sealed and thinned to 60,000 triangles. Known flaws: small dimples behind the knees and dark gaps at the elbows.

`node tools/creatures/build-rigged.mjs hauler` makes the shipped model (rig in `tools/creatures/rigs/hauler.mjs`). The blue parts (helmet,
shoulder pads, hopper rim) take the team's colour. The pick, the welder and the ore are made in code (`client/src/worker-model.js`).
None of this folder is in the build.
