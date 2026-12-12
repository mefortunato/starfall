# Step 2e-b: prop kits and base ground

Branch wp/V.2e-b-props. Capture: node artifacts/step2e-props/capture.mjs (shots added: well, outpost, crates, meadow, pond). before-*.png come from the baseline commit ed31818, after-*.png from this branch; Medium screenshots, seed 1001, SwiftShader.

## Render stats per preset after (calls / triangles, one frame, window.starfall.renderStats())

| shot | entropy (Medium) | Low | Medium | High |
|---|---|---|---|---|
| desktop-soldier-third-person | 6.69 | 77 / 82k | 150 / 249k | 243 / 387k |
| desktop-soldier-combat | 5.21 | 108 / 96k | 233 / 274k | 350 / 470k |
| desktop-base | 5.91 | 99 / 117k | 226 / 351k | 263 / 416k |
| desktop-outpost | 5.28 | 196 / 229k | 333 / 445k | 464 / 626k |
| desktop-well | 5.62 | 113 / 175k | 179 / 406k | 221 / 569k |
| desktop-meadow | 5.44 | 104 / 183k | 183 / 411k | 330 / 579k |
| desktop-crates | 5.95 | 108 / 138k | 193 / 350k | 267 / 559k |
| desktop-pond | 6.3 | 121 / 134k | 214 / 366k | 259 / 556k |
| desktop-commander | 5.56 | 237 / 212k | 335 / 418k | 415 / 586k |
| mobile-soldier-third-person | 5.51 | 100 / 143k | 176 / 306k | 217 / 391k |
| mobile-soldier-combat | 5.49 | 117 / 168k | 215 / 514k | 256 / 591k |
| mobile-base | 5.48 | 77 / 121k | 196 / 376k | 203 / 376k |
| mobile-outpost | 5.34 | 120 / 207k | 185 / 407k | 233 / 552k |
| mobile-well | 5.95 | 60 / 152k | 117 / 366k | 143 / 522k |
| mobile-meadow | 5.06 | 54 / 158k | 135 / 358k | 190 / 551k |
| mobile-crates | 5.46 | 80 / 126k | 162 / 333k | 193 / 534k |
| mobile-pond | 5.45 | 81 / 127k | 174 / 343k | 194 / 532k |
| mobile-commander | 5.71 | 161 / 167k | 226 / 334k | 304 / 489k |

Low: desktop max 237 calls / 229k tris (commander; limit 300 / 400k). Mobile Low max 161 calls (commander; was 181 before this step, target 150). Every other mobile Low shot is under 150.
Before (baseline, Low calls): desktop third-person 162, base 110, outpost 171, well 202; mobile commander 181.

## Soldier-view entropy
Before 4.92 (third-person), 4.82 (combat), 5.36 (base). After 6.69 / 5.21 / 5.91 (desktop). The new open-meadow shot (soldier ~215 m from the stronghold, no structures) reads 5.44 desktop, 5.06 mobile; target was >= 5.4, so mobile meadow is still short (390 px wide, sky and grass dominate).

## What changed
Pad: grass-edged paved pad (base-pad.js), Aurex pale slabs with graphite rings, Unbound ash stone with rust plates, one draw call; terrain under it is plain grass.
Flora: flora.js, 6 instanced meshes, seeded, out of pads/wells/nests/outposts/ponds/steep ground, off in commander view on Low and Medium.
Ruins: masonry shader walls with broken crests, capstones, rubble, tower, ramp, rust barricades, wooden crates, clearing dressing, crest and foot tufts.
Crates: authored kits, 4 draw calls each, larger, glow trim and ground ring; well: well-model.js, 3 draw calls, shared geometry.
Ponds: reeds and rocks on the banks (pondReeds preset field).
