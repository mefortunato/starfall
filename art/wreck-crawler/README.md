# Wreck Crawler (the Unbound siege machine)

- `three-quarter.jpg`, `side.jpg`, `top.jpg`: the concept art, made by Mike in Gemini from `art/warband/prompts.md`.
- `wreck-crawler-raw.glb`: the mesh made from all three views (seed 7) with `tools/art/cpu`. Faces +z. The breech sits close to the
  boiler, so the gun recoils only a little.
- Rig: `tools/creatures/rigs/wreck-crawler.mjs`, with what both siege machines share in `crawler-lib.mjs`.
  Build: `node tools/creatures/build-rigged.mjs wreck-crawler`.
