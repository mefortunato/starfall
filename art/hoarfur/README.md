# Hoarfur (the camp boss): source art

- `front.jpg`, `back.jpg`, `side.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written for this
  game (2026-12-28).
- `hoarfur-raw.glb`: `front` and `back` (`side` is the reference for the depth of the hump and belly only: its crystals are painted as seen from the front) turned into a mesh by
  TRELLIS (Microsoft, MIT) on a plain CPU (`tools/art/cpu/`, seed 7, 2026-12-28), sealed and thinned to 60,000 triangles.

`node tools/creatures/build-rigged.mjs hoarfur` makes the shipped model (rig in `tools/creatures/rigs/hoarfur.mjs`). The violet crystals shine with the share of damage the boss throws back (`reflectFraction` in `shared/game/camps-data.js`) and go dark
with its pack (`setCharge`, `client/src/systems/camps.js`).
