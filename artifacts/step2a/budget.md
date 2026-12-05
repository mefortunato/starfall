# Step 2a render budget: before and after (look-neutral)

Branch `wp/V.2a-budget-look`. Counts are one frame incl. shadow and post passes, read from `window.starfall.renderStats()` (RenderBudget). Capture: `node artifacts/step2a/capture.mjs --port N` (same shots as baseline; each shot is re-measured at every preset).
The baseline capture accumulated `renderer.info` over two frames, so its numbers are about 2x one frame (halved in the 'baseline/frame' column, approximate).

| shot | baseline (2 frames) calls / tris | baseline/frame ~ | Low | Medium | High |
|---|---|---|---|---|---|
| desktop-soldier-third-person | 1459 / 1529k | 729 / 764k | 163 / 101k | 257 / 238k | 282 / 258k |
| desktop-soldier-combat | 1473 / 1529k | 736 / 764k | 151 / 112k | 282 / 439k | 326 / 483k |
| desktop-base | 664 / 1478k | 332 / 739k | 122 / 103k | 242 / 420k | 299 / 445k |
| desktop-aliens-nest | 1302 / 1512k | 651 / 756k | 183 / 74k | 383 / 229k | 437 / 265k |
| desktop-commander | 3967 / 1822k | 1983 / 911k | 252 / 120k | 356 / 268k | 466 / 323k |
| mobile-soldier-third-person | 740 / 1425k | 370 / 712k | 95 / 66k | 175 / 182k | 218 / 278k |
| mobile-soldier-combat | 776 / 1426k | 388 / 713k | 105 / 89k | 217 / 387k | 221 / 399k |
| mobile-base | 576 / 1403k | 288 / 701k | 85 / 68k | 171 / 215k | 204 / 300k |
| mobile-aliens-nest | 888 / 1417k | 444 / 708k | 136 / 64k | 324 / 188k | 352 / 205k |
| mobile-commander | 416 / 1354k | 208 / 677k | 84 / 28k | 143 / 152k | 176 / 168k |

Targets: Low <= 300 calls / 400k tris desktop, <= 150 / 300k mobile. Met on every shot (desktop Low max 252 calls, 121k tris; mobile Low max 136 calls, 90k tris).

## What changed
- Soldiers: vertex-clustered LOD tiers (`charLodDist/Min/Res`), real frustum culling for skinned meshes (was never culled, also in the shadow pass), small parts dropped at range; Low never draws the 40k-triangle mesh.
- Vey: nearest few animated, the rest in one InstancedMesh per type (merged vertex-coloured copy); commander ground markers instanced; nests merged to 4 meshes; range limits per preset.
- Structures beyond `structureLodDist` draw as one merged mesh.
- Terrain: props only within `propRadius` chunks; only chunks near the camera cast shadows; shadow box size per preset (`shadowExtent`).
- All knobs are PRESETS fields in `client/src/quality.js`; F3 overlay and `starfall.renderStats()` / `starfall.setQuality(name)` report counts.

## Still over budget / gaps
- Medium/High commander and nest shots stay 350-470 calls (shadow pass doubles draws); under the old per-frame baseline, but not near Low's budget.
- Alien impostors are flat vertex colours (no hit flash); distant structures lose window glows and glass.
- Third-person camera clips into the stronghold at spawn (camera-rig.js, not touched).
- Lighting/tone and terrain materials were dropped per the pivot; screenshots here show the unchanged look.
