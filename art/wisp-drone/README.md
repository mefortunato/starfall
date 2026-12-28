# Wisp Drone (the Dronewright's pet): source art

- `three-quarter.jpg`, `back.jpg`, `top.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written
  for this game (2026-12-28).
- `wisp-drone-raw.glb`: all three views (`three-quarter` main) turned into a mesh by TRELLIS (Microsoft, MIT) on a plain CPU
  (`tools/art/cpu/`, seed 3, 2026-12-28), sealed and thinned to 60,000 triangles. A first try without `top` made the brow plate a flat
  shelf. This one has a tool arm on both sides, where the art has one.

`node tools/creatures/build-rigged.mjs wisp-drone` makes the shipped model (rig in `tools/creatures/rigs/wisp-drone.mjs`). The blue areas
take the owner's colour (`paint`), the engines tilt in flight, the gun kicks, and the bare plate on top carries the rank III siege launcher
(`seat`).
