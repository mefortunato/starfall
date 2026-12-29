# Warden (the Aurex escort)

- `front.jpg`, `back.jpg`, `side.jpg`: the concept art, made by Mike in Gemini from `art/warband/prompts.md`.
- `warden-raw.glb`: the mesh made from all three views (seed 7) with `tools/art/cpu`. Faces +z. Known flaws: a wavy top edge on the
  shield and small nicks in the armour.
- Rig: `tools/creatures/rigs/warden-aurex.mjs` ("warden" is already an alien), clips in `escort-clips.mjs`, shared with the Junk Brute.
  Build: `node tools/creatures/build-rigged.mjs warden-aurex`.
