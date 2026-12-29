# Skimmer (the Aurex scout)

- `three-quarter.jpg`, `back.jpg`, `top.jpg`: the concept art, made by Mike in Gemini from `art/warband/prompts.md`.
- `skimmer-raw.glb`: the mesh made from all three views (seed 3; seed 7 bent the gun) with `tools/art/cpu`. Nose towards +z.
- `tools/creatures/rigs/skimmer.mjs` holds the skeleton; it moves the gun forward a little. Build: `node tools/creatures/build-rigged.mjs skimmer`.
