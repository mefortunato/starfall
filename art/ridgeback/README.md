# Ridgeback (the Beastcaller's pet): source art

- `three-quarter.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written
  for this game (2026-12-28). The far back leg came painted half transparent in the main and side views and was made solid with
  `tools/art/solid.py`.
- `ridgeback-raw.glb`: `three-quarter` and `back` (`side` is the reference for length, legs and tail) turned into a mesh by
  TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7, 2026-12-28), sealed and thinned to 60,000 triangles.

`node tools/creatures/build-rigged.mjs ridgeback` makes the shipped model (rig in `tools/creatures/rigs/ridgeback.mjs`). The blue plates are the only blue, so the game paints them in the owner's colour (`paint` in `client/src/creature-models-data.js`). One model
serves all three ranks (`PET_RANKS` size); at rank III a small Shrieker rides on the shoulders (`seat`).
