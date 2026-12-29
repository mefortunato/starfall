# Siege Crawler (the Aurex siege machine)

- `three-quarter.jpg`, `side.jpg`, `top.jpg`: the concept art, made by Mike in Gemini from `art/warband/prompts.md`. The rear lights were
  drawn on the wrong side of the engine in the three-quarter view and are painted out there; `three-quarter-as-drawn.jpg` is the original.
- `siege-crawler-raw.glb`: the mesh made from the three-quarter and side views (seed 7) with `tools/art/cpu`. Faces -z. The rear lights
  are missing from it and are added in the game (`lamps` in `creature-models-data.js`).
- Rig: `tools/creatures/rigs/siege-crawler.mjs`. Build: `node tools/creatures/build-rigged.mjs siege-crawler`.
