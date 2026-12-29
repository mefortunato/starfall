# Junk Brute (the Unbound escort)

- `front.jpg`, `back.jpg`, `side.jpg`: the concept art, made by Mike in Gemini from `art/warband/prompts.md`.
- `junk-brute-raw.glb`: the mesh made from the front and back views (seed 7) with `tools/art/cpu`. Faces -z. Known flaw: the cannon
  points far out behind; the rig's `adjust` lets it hang from the elbow.
- Rig: `tools/creatures/rigs/junk-brute.mjs`, clips in `escort-clips.mjs`. Build: `node tools/creatures/build-rigged.mjs junk-brute`.
