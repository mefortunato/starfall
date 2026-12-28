# Sporecap (the small, fast camp beast): source art

- `three-quarter.jpg`, `side.jpg`, `back.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written
  for this game (2026-12-28). The far leg came faded in each and was made solid with `tools/art/solid.py`.
- `sporecap-raw.glb`: `three-quarter` and `side` (`back` is the main view with the face painted over, so it contradicts the main view and was left out) turned into a mesh by
  TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7, 2026-12-28), sealed and thinned to 60,000 triangles.

`node tools/creatures/build-rigged.mjs sporecap` makes the shipped model (rig in `tools/creatures/rigs/sporecap.mjs`). Kept to 3,600 triangles: four or five are on screen in every camp.
