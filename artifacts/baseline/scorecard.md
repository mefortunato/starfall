# Visual baseline scorecard (before any visual change)

Branch base: `claude/roadmap-orchestrator` @ 8ab64a3. Captured by `artifacts/baseline/capture.mjs` (solo match, map seed 1001,
headless Chromium + SwiftShader, quality preset **medium**, deviceScaleFactor 1). Rerun with
`node artifacts/baseline/capture.mjs --port 3411`; raw numbers are in `metrics.json`.

Evidence set (all active play, no menus): per viewport `soldier-third-person`, `soldier-combat` (auto-attack on a targeted
enemy soldier), `aliens-nest` (a flank nest with Skitters attacking), `base` (own Command Spire, 28 m away), `commander`
(top-down after building). Desktop 1280x720, mobile 390x844 (touch emulation).

## Canvas-pixel metrics (threejs-qa-release algorithm, 160x90 grid) and renderer counts

Renderer counts are one main frame (`renderer.info`, includes the shadow pass and post). Budget per skill: desktop 300 calls /
750k tris, mobile 150 calls / 300k tris.

| shot | entropy (bits) | edge density | luminance contrast | dominant colour | calls | tris | geometries | textures |
|---|---|---|---|---|---|---|---|---|
| desktop-soldier-third-person | 6.42 | 0.243 | 166 | 0.102 | 1459 | 1529k | 256 | 94 |
| desktop-soldier-combat | 6.53 | 0.250 | 153 | 0.101 | 1473 | 1529k | 266 | 94 |
| desktop-base | 6.02 | 0.278 | 166 | 0.208 | 664 | 1479k | 386 | 101 |
| desktop-aliens-nest | 6.63 | 0.222 | 82 | 0.065 | 1302 | 1513k | 387 | 101 |
| desktop-commander | 6.31 | 0.277 | 145 | 0.088 | 3967 | 1823k | 308 | 98 |
| mobile-soldier-third-person | 5.46 | 0.269 | 138 | 0.232 | 740 | 1426k | 224 | 94 |
| mobile-soldier-combat | 5.61 | 0.281 | 138 | 0.227 | 776 | 1427k | 231 | 94 |
| mobile-base | 6.38 | 0.342 | 217 | 0.088 | 576 | 1403k | 340 | 100 |
| mobile-aliens-nest | 6.57 | 0.326 | 108 | 0.066 | 888 | 1418k | 344 | 100 |
| mobile-commander | 6.31 | 0.337 | 142 | 0.113 | 416 | 1355k | 187 | 92 |

Reading: no shot trips the "sparse flat scene" thresholds (entropy >= 5.4, edges >= 0.22, contrast >= 82, dominant <= 0.23),
but the numbers are inflated by the sky gradient, the HUD text and the stair-stepped terrain; the lit ground itself is a
near-flat lavender plane (see third-person shots). The measurable problem is the **render budget**: 1.4-1.8M triangles
and 400-4000 draw calls everywhere, 2-13x over budget, worst in the commander view (3967 calls). A budget-compliant Low
preset is the first thing to establish before adding any look.

## Scores (0-3)

Genre equivalents: Hero = the soldier character; Obstacles/enemies = enemy soldiers, Vey (aliens), turrets; Rewards = flux
wells, crates, pickups; World = terrain, sky, structures, props.

| # | Category | Score | Evidence (one line) |
|---|---|---|---|
| 1 | Art direction | 1.5 | Faction colours (gold/cyan vs ember/orange) and alien magenta exist, but ground is a washed lavender plane with random pink/cyan crystals; theme is colour, not forms (`desktop-soldier-third-person`). |
| 2 | Hero/player | 1.5 | Rigged GLB soldier with cyan chest cues and a readable silhouette, but both factions share one body, feet slide/clip, no hit or state feedback on the model (`soldier-combat`). |
| 3 | Obstacles/enemies | 2 | Skitter is a distinct role-specific form with health bar; enemy soldiers get a target ring and frame; no telegraphs visible yet (`aliens-nest`, `soldier-combat`). |
| 4 | Rewards/interactables | 1 | Crates, wells and nests read only as small glowing crystals or toasts ("Supply crates dropped"); no authored interaction state in any shot. |
| 5 | World/environment | 1 | Sparse: huge flat plain, low-poly stair-stepped hills with visible texel blocking, buildings are boxes with one cyan strip (`base`, `commander`). |
| 6 | Materials/textures | 1 | Flat-shaded colours, banded terrain, no trim, panel lines, wear or shared material roles; bloom blows out the Spire doorway to a white slab (`base`). |
| 7 | Lighting/render | 1.5 | ACES tone mapping, sky gradient, soft shadow under the soldier, contrast 150+ at medium; but no key/fill/rim shaping on the ground and overblown bloom (`base`). |
| 8 | VFX/motion | 1 | Hits are yellow dot clouds and flat discs, floating damage numbers; no muzzle, tracer or impact choreography (`soldier-combat`, `aliens-nest`). |
| 9 | UI/HUD | 1 | Genre-specific desktop HUD (action bar, target frame, minimap, threat meter) but mobile breaks: top bar clipped, text overlaps, minimap covers the play area, commander panels cover the map (`mobile-*`). |
| 10 | Performance evidence | 1.5 | Renderer counts and viewport shots now exist, but every shot is far over budget (1.4-1.8M tris, up to 3967 calls) and no Low/High numbers yet. |

**Average: 1.2** (12.0 / 10). Bar: no category below 2, average >= 2.3. Gap: +1.1 average (about +11 category points).

## Automatic failures standing

- UI overlaps the play path and clips text on the mobile viewport (`mobile-soldier-*`, `mobile-commander`).
- Active screenshots are dominated by a flat unrefined ground plane; fog/bloom/crystals stand in for authored world geometry.
- Render budget exceeded on every shot; no per-preset renderer diagnostics yet.

## Gaps against the bar and the next pass that fixes each

| Category | Now | Bar | Next pass |
|---|---|---|---|
| Rewards/interactables | 1 | 2 | Authored crate, well and pickup forms with idle/ready/claimed states and HUD pings (world kit, step 2/4) |
| World/environment | 1 | 2 | Terrain materials (slope/height blend, detail normal), prop kit (rocks, ruins, flora), structure silhouettes per faction (step 2) |
| Materials/textures | 1 | 2 | Shared material roles, procedural trim/panel/wear, bloom threshold fix (step 2) |
| VFX/motion | 1 | 2 | Muzzle, tracer, impact, alien attack and death effects driven by combat events (step 3) |
| UI/HUD | 1 | 2 | Mobile safe areas, top-bar fit, collapsible panels, minimap size on small screens (step 4) |
| Performance evidence | 1.5 | 2 | Instancing and batching of structures/props, LOD, Low preset to budget, then metrics per preset (step 2 and 6) |
| Art direction, Hero, Lighting | 1.5 | 2 | `art-direction.md` palette and lighting rules; faction-tinted armour; key/fill/rim and contact shadows (step 2) |
| Obstacles/enemies | 2 | 2 | Keep; add telegraphs with the VFX pass (step 3) |

Motion/timing is not scored from stills: animation timing needs the unpaused motion captures planned for step 6.
Caveat: captures use SwiftShader, so frame times are not meaningful; counts and pixels are. The "5000" HP on the bar in some
shots is the capture's god-mode so the player survives the nest and is not a game state.
