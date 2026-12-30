# Scrap Hornet (the Unbound scout)

- `three-quarter.jpg`, `back.jpg`, `top.jpg`: the concept art, made by Mike in Gemini from `art/warband/prompts.md`.
- `scrap-hornet-raw.glb`: the mesh made from the three-quarter and top views (seed 7) with `tools/art/cpu`. Nose towards -z.
  Known flaws: the grey patch is on both wings and there is one headlight, not two.
- Rig: `tools/creatures/rigs/scrap-hornet.mjs`. Build: `node tools/creatures/build-rigged.mjs scrap-hornet`.
