# Starfall art direction (visual-upgrade step 1)

Short brief for the visual steps. Baseline evidence: `artifacts/baseline/` (scorecard average 1.2; bar is no category
below 2, average >= 2.3). Rules from `CLAUDE.md` apply: original IP, free/open-source tools only (three.js, procedural
geometry and textures, CC0 assets from Poly Haven / ambientCG / Kenney, Blender), rules stay in `shared/`, and **every
visual setting is a field of the quality presets** (`client/src/quality.js` `PRESETS`), never a constant in render code.

## One-line identity (revised 2026-12-05: owner pivot from dusk desert to grassland)

K-7 is a sunlit temperate world of rolling grassy plains and hills, scattered trees and still ponds, with the ruins of
abandoned outposts to fight around. Two clean, built-up factions fight over it while a native ecology (owner note 2026-12-06: the Vey move from pink-violet to GREEN, see DESIGN §17.6) (the
Vey) pushes back. Read: **cool tidy order vs warm scavenged grit, in an open green landscape, with a hostile
bioluminescent third party.** Inspired by the feel of open-field MMO and team-RTS/FPS maps; original names, forms and
art only. The old dusk-desert palette is dropped.

## Palette per faction

| Role | Aurex Consortium (team 0) | The Unbound (team 1) | Vey (aliens) | World |
|---|---|---|---|---|
| Base / hull | pale poured stone `#d9d4cc`, graphite trim `#2b2f38` | ash-dark scrap `#4a3f3a`, rust `#8a4a2e` | chitin dark blue-green `#06381f` (per type `#06463a` skitter teal, `#03261a` spitter, `#052e32` carapace slate, `#06381f` broodmother, `#03211d` tyrant), hide `#0f5a32`, plate `#2a8052`, bone `#f3edd2`; nest mound `#245640` | grass `#6f9a4a` to `#4f7a3a`, dry grass `#a8a050`, dirt `#8a6a4a`, rock `#8d8a84`, water `#3f8fb0` |
| Accent / team colour | gold `#ffcf5a` | ember `#ff6a3d` | acid-lime `#c2f02a` nest glow, amber eyes `#ff9a2e`, orange core `#ff7a1f` | sky blue `#6aa8e0` to pale `#dcecf5`, tree canopy `#3f6a30` / `#5a8a3a` |
| Energy / glow | cyan `#37e8ff` | amber `#ffb347` | warm orange / acid `#ff7a1f` / `#b6ff3c` | flux crystal pale teal-white |

Rules: team colour appears on emissive trim, decals and banners only; large surfaces stay desaturated so the accent reads
at a glance. Greens stay muted (saturation <= 0.5) so gold, ember and magenta pop against them. Cyan is Aurex's energy
colour and is not used for neutral crystals; magenta used to belong to the Vey; after the green pivot (DESIGN §17.6, ROADMAP V.3) the Vey get dark saturated greens with pale bone and warm accents, and magenta is free again. Never put gold and ember on the same object.

## Lighting mood

Clear mid-afternoon: warm white sun (`#fff1d6`, 40-55 deg elevation) with soft shadows, sky-blue hemisphere fill over
green-brown ground bounce, gentle aerial-perspective fog (pale blue-grey, starting ~120 m) so hills layer in depth.
ACES filmic tone mapping, fixed exposure per preset. Keep ground p5-p95 luminance contrast >= 100. Bloom is selective
(only emissive trim and effects; fix the Spire doorway white-out). Contact: blob or screen-space contact shadows on Low,
cascaded shadows on Medium/High. Water: flat plane with tinted depth, a soft shoreline fade and a cheap fresnel/sky
reflection, no refraction or extra render pass on Low.

## Landscape

- **Terrain:** rolling hills, mostly walkable slopes; grass dominant, dirt on steep slopes and paths, rock on cliffs and
  hill crests; blended by slope and height with a detail normal; no stair-stepping.
- **Trees:** a few species silhouettes (broadleaf round, conifer, dead snag), instanced, clustered into groves with open
  meadows between; LOD to billboards at distance. Visual-only for now (no collision); keep trunks out of base and well
  clearings.
- **Ponds:** visual-only water in low basins from the seed (deterministic, no gameplay rules yet: the ground under water
  is still walkable and nothing reads it). Reeds/rocks at the edge. Pond gameplay (wading, pathing) is a later package.
- **Abandoned outposts:** small ruined compounds (see below) that give open ground cover and objectives.

## Abandoned outposts (gameplay and look)

Small ruined strongholds scattered between the bases and the wells (a few per map, placed symmetrically from the seed
so neither team benefits): broken walls with gaps, a half-collapsed tower or watch platform, crates and barricades, a
cleared flat. They are cover and sightline breakers for soldiers and bots, a place for loot crates, and a reason to
contest ground that is not a well. Forms are neutral-ruin (weathered stone and rust, overgrown with grass, no faction
colour) so neither side owns them; a faint team-neutral glow marks any capturable point later. Walls and towers are
real colliders in the shared simulation; bots path around and use them; solo `npm run sim` must exercise them.

## Buildings: targets (2026-12-27)

Method for any building: write down what it is in one sentence, build it in code to its existing solids, photograph it in the
game from the same places before and after (`tools/structure-shots.mjs`, `tools/visual-shots.mjs`, `tools/outpost-shots.mjs`),
fix the worst thing, at most three rounds. The first question of every round: can you name it from 60 m?

**Command Spire (Aurex stronghold).** A pale stone keep with sloped, buttressed walls and tall lit slits; from it a slender shaft
that narrows, then opens into four horns holding a gold ring and a floating crystal. Symmetric, the tallest thing on the map,
one tall door facing the enemy.

**Aurex set.** One family: graphite plinth, battered pale stone, a gold line under the cornice, dark slate panels with
louvres, thin cyan light. Each type has its own outline: well-head under four ribs (extractor), vault with a shell rack
(armory), glazed dome (nanolab), barrel hall with two towers (siege), gantry hall (works), dish on a strongbox (vault).

**War Hall (Unbound stronghold).** A ring fort of overlapping scrap plates and hull ribs round a roaring furnace stack with a
toothed crown; a gate with teeth above and below; four corner towers, no two alike; one lookout.

**Unbound set.** Machines and wreckage put back to work, each one a thing with a name: pumpjack (extractor), tin barrel vault
with a dud for a shop sign (armory), three plumbed boilers (nanolab), breaker's yard with a wrecking crane (siege), forge and
drop hammer (works), ore skip (depot), chained drop pod (vault), hull-rib arch with a fire basket (beacon). Iron carries the
mass; rust, one old orange and pale stolen plate break it up. Nothing straight, nothing symmetric.

**Abandoned outposts.** A pale limestone settlement older than the war: ring walls with broken crests and end piers, a paved
round plaza, houses with greyed plaster, holed roofs and bare rafters, ivy on everything. The watch platform carries a landmark
that names the outpost from far off: a bell tower, a windpump or a broken dome, the same one for both halves of a mirrored
pair. No gold, cyan, ember or amber. Landmarks have no collision, so between deck and head height there are only corner posts.

## Material language

- Few shared material roles, each a preset-aware material: `stone` (Aurex hull), `scrap` (Unbound hull), `chitin` (Vey),
  `terrain`, `glow`, `glass`. Roughness 0.6-0.9, metalness only on trim.
- Forms carry the faction: Aurex = clean planes, chamfers, vertical spires, symmetric; Unbound = asymmetric lean-tos,
  exposed frames, patched panels, banners; Vey = organic bulbs, spines, no right angles.
- Procedural detail instead of image assets where possible: panel lines, trim sheets, wear and dirt from a small tiling
  mask in an `onBeforeCompile` patch; terrain blends rock/dust/ash by slope and height with a detail normal. Texel
  blocking on slopes (visible in `commander` and `base` shots) is fixed here, not hidden by fog.
- Instance repeated props and structures (InstancedMesh) and merge static kit pieces; budget per preset is part of the
  look (target: Low <= 300 draw calls / 400k tris desktop, mobile <= 150 / 300k).

## Readability rules

1. Team first: at 40 m a soldier's faction reads from the silhouette and one emissive accent, not from the nameplate.
2. Role before detail: soldier (upright, trim), turret (squat, rotating head), Skitter (low, many legs), Tyrant (huge, slow
   telegraph). Differences in silhouette first, colour second.
3. The target ring, health bar and damage numbers sit on a dark backing and never overlap the hero's head; hero keeps a
   clear screen centre (HUD stays on the edges; minimap <= 18% of the shortest side on mobile).
4. Effects are brighter and smaller than the world they hit; ground stays below luminance 0.65 so effects always win.
5. Telegraph then hit: any lethal alien or turret attack shows a 0.3-0.8 s tell (glow, wind-up pose, ground decal).
6. Mobile is a target: UI scales with `min(w, h)`, honours safe areas, and collapses panels in commander view.

## What to change first, in order (revised for the grassland look)

1. **Budget and presets** (step 2a, look-neutral): instancing/batching/LOD and shadow settings in `PRESETS`.
2. **Abandoned outposts** (step 2d, shared sim + client half): map feature with colliders, bot use, sim coverage.
3. **Grassland look** (step 2c, after 2a merges): daylight lighting and tone, grass/dirt/rock terrain blend, instanced
   trees, visual-only ponds, aerial-perspective fog, selective bloom.
4. **Structure and prop kits**: faction silhouettes, trim/wear, rocks/ruins/flora, authored crate, well and pickups.
5. **Character readability**: faction-tinted armour, rim light, ground contact, hit flash.
6. **Combat VFX**, then 7. **HUD polish** (mobile fit already done in 2b), then audio and the final QA pass.

## Reference study note: third-person camera and animation timing (feel only)

Study target: the over-the-shoulder-to-chase camera and character animation pacing of classic MMO-style third-person
games (including the Anarchy Online style the owner named). Nothing from them enters the repo: no assets, names, UI or
code, only the numbers below, which we choose and tune ourselves. (This note records the intended study; the numbers are
working targets to be checked against footage by whoever does step M.1, not measurements taken in this step.)

- **Camera distance and height.** Chase distance of roughly 4-6 m behind the character at default with a pivot at ~1.0x
  body height and a slightly downward pitch (about -10 to -15 deg), so the character fills roughly a quarter of the screen
  height and the horizon sits in the upper third. Zoom range from first person to ~12-16 m. Starfall today: default 6 m,
  pitch -0.2 rad (-11 deg), pivot 1.0, zoom 0-16 m (`client/src/controls-data.js`): already in range; the shots show the
  hero at ~30% of screen height on desktop and a little low in frame, so lower the default to ~5 m and raise the look
  target slightly rather than changing the model.
- **Camera behaviour.** Orbit with the left button and swing back behind the character after movement starts, slow
  (about 0.5-1 s ease), no hard snaps; collision pull-in must not pop. Slight lag on follow (80-120 ms) sells speed.
- **Animation timing.** Idle breathing 2-4 s loop; walk to run blend over 0.15-0.25 s; run cycle at 0.7-0.9 s per stride
  pair, foot speed matched to ground speed (no sliding: Starfall feet slide in the baseline shots); turn-in-place pivot
  0.25-0.35 s; attack wind-up 0.15-0.3 s before the hit frame with the damage number and effect on the contact frame;
  hit reaction 0.1-0.2 s flinch; death 0.8-1.2 s. Motion is scored from unpaused captures in step 6, not stills.
