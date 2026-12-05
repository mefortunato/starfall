# Starfall art direction (visual-upgrade step 1)

Short brief for the visual steps. Baseline evidence: `artifacts/baseline/` (scorecard average 1.2; bar is no category
below 2, average >= 2.3). Rules from `CLAUDE.md` apply: original IP, free/open-source tools only (three.js, procedural
geometry and textures, CC0 assets from Poly Haven / ambientCG / Kenney, Blender), rules stay in `shared/`, and **every
visual setting is a field of the quality presets** (`client/src/quality.js` `PRESETS`), never a constant in render code.

## One-line identity

K-7 is a dusk planet of pale mineral plains, rust canyons and a violet sky. Two clean, built-up factions fight over it
while a pink-violet native ecology (the Vey) pushes back. Read: **cool tidy order vs warm scavenged grit, over a dusk
world with a hostile bioluminescent third party.**

## Palette per faction

| Role | Aurex Consortium (team 0) | The Unbound (team 1) | Vey (aliens) | World |
|---|---|---|---|---|
| Base / hull | pale poured stone `#d9d4cc`, graphite trim `#2b2f38` | ash-dark scrap `#4a3f3a`, rust `#8a4a2e` | chitin `#2a1838`, bone `#cbb8a0` | plains `#9a8fa8` to `#6f6480`, canyon rust `#a8522e` |
| Accent / team colour | gold `#ffcf5a` (existing) | ember `#ff6a3d` (existing) | magenta `#ff5cb0` glow | sky violet `#3a1d5c` to peach `#f1a97a` |
| Energy / glow | cyan `#37e8ff` | amber `#ffb347` | magenta/acid `#ff5cb0` / `#c6f23a` | flux crystal cyan-white |

Rules: team colour appears on emissive trim, decals and banners only; large surfaces stay desaturated so the accent reads at
a glance. Cyan is Aurex's energy colour and is **not** used for neutral world crystals (make those a pale teal-white);
magenta belongs to the Vey so nests and spit read as threat. Never put gold and ember on the same object.

## Lighting mood

Late-dusk golden hour: a low warm key (sun `#ffb27a`, ~12-18 deg elevation) from the sky's bright side, a cool violet fill
from the zenith (hemisphere `#6a4fa0` over ground `#8a5a46`), and a faint cyan rim on characters facing away from the sun.
ACES filmic tone mapping with a fixed exposure per preset. Fog is aerial perspective (peach near the horizon), not a
darkness mask; keep p5-p95 luminance contrast >= 100 on the ground. Bloom is selective: threshold above the sky and
white stone, only emissive trim and effects bloom (today the Spire doorway blows out to a white slab). Contact: soft
blob or screen-space contact shadows under characters and structures on Low, cascaded shadows on Medium/High.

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

## What to change first, in order

1. **Budget and presets**: instancing/batching/LOD and shadow settings in `PRESETS` so Low meets budget and renderer
   counts are reported per preset (scorecard row 10, automatic failure today).
2. **Lighting and tone**: sun/hemisphere/rim values, exposure, selective bloom, contact shadows (rows 6-7; cheap, biggest
   look change).
3. **Terrain materials**: slope/height blend, detail normal, remove stair-stepping, colour per region (rows 1, 5).
4. **Structure and prop kits**: faction silhouettes, trim/panel/wear, a rock/ruin/flora prop pass, authored crate, well and
   pickup forms (rows 4-6).
5. **Character readability**: faction-tinted armour variants, rim light, ground contact, hit flash (row 2).
6. **Combat VFX**: muzzle, tracer, impact, alien attack tells, deaths (row 8; step 3 of the plan).
7. **HUD and mobile layout**: safe areas, top-bar fit, panel collapse, minimap size (row 9; step 4).
8. Audio and the final QA pass follow the plan in `artifacts/game-progress.md`.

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
