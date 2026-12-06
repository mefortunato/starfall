# V.3 Vey recolour: legibility report

Harness: `node artifacts/stepV3/shoot.mjs --tag before|after --port N` then `python3 artifacts/stepV3/analyze.py before after`.
Each Vey type is spawned on open meadow (site x=-220, z=230, trees hidden, sim frozen, soldier eye height 1.7 m) at 8, 30 and
80 m, shot with and without the alien from the same camera; the pixel diff is the alien, the ring of pixels around it in the
"without" shot is the ground/horizon behind it. dE is CIE Lab distance between the mean alien colour and the mean ring colour;
dL is the lightness difference; "median px dE" is the median per-pixel dE of the alien against that ring mean (robust against
the thin legs and anti-aliased edges that dilute the mean). Screenshots: `before/`, `after/` (per type and distance, plus
`ui-*` with the target frame and minimap, and `nest-*` for the mound/lair alive and dead), contact sheets `sheet-80m.png`
and `sheet-30m.png` (top row before, bottom after), `minimap-before-after.png`, `targetframe-before-after.png`.

Reading the numbers: purple got part of its contrast from hue (dHue ~150 degrees against grass); green cannot, so the green
Vey win on VALUE (dL -22 to -39, all darker than grass, bodies L* 20-35 against grass 60-70) and the warm/pale accents. dE is
therefore lower than purple's best cases but stays at or above ~30 for every type at 30 m and 80 m except the thin Spitter, whose
mean is diluted by its lime acid sac and thin limbs (median pixel dE 29-38, 96-100% of its pixels above dE 15).
A skitter is under one pixel at 80 m in both palettes (the impostor is ~0.5 m wide), so it is not found at that range before
or after; it is detected from ~30 m.


### before

| type | dist | alien px | alien rgb | ground rgb | dE(Lab) | dL | dHue deg | median px dE | px with dE>15 |
|---|---|---|---|---|---|---|---|---|---|
| skitter | 8 m | 2309 | (70, 63, 75) | (111, 148, 76) | 60.9 | -29.3 | 174 | 82 | 76% |
| skitter | 30 m | 138 | (87, 61, 90) | (106, 145, 64) | 73.0 | -25.9 | 155 | 90 | 97% |
| skitter | 80 m | - | not found | | | | | | |
| spitter | 8 m | 4686 | (102, 94, 99) | (123, 160, 123) | 40.7 | -23.5 | 153 | 72 | 100% |
| spitter | 30 m | 244 | (115, 96, 104) | (122, 155, 82) | 53.5 | -17.2 | 111 | 67 | 93% |
| spitter | 80 m | 24 | (119, 106, 109) | (158, 184, 140) | 40.0 | -25.8 | 111 | 33 | 100% |
| carapace | 8 m | 18861 | (78, 73, 95) | (116, 155, 120) | 47.5 | -28.5 | 125 | 66 | 100% |
| carapace | 30 m | 1222 | (128, 103, 131) | (135, 164, 107) | 55.1 | -17.7 | 158 | 53 | 99% |
| carapace | 80 m | 82 | (155, 139, 156) | (153, 182, 138) | 39.5 | -11.4 | 162 | 44 | 98% |
| broodmother | 8 m | 30288 | (72, 56, 78) | (112, 153, 120) | 52.4 | -33.6 | 152 | 74 | 100% |
| broodmother | 30 m | 1736 | (112, 66, 112) | (139, 167, 114) | 69.9 | -30.3 | 152 | 76 | 99% |
| broodmother | 80 m | 163 | (137, 97, 133) | (152, 182, 139) | 56.9 | -24.2 | 156 | 69 | 99% |
| tyrant | 8 m | 150545 | (71, 68, 88) | (101, 142, 138) | 34.7 | -26.8 | 75 | 51 | 100% |
| tyrant | 30 m | 9041 | (131, 103, 135) | (131, 164, 138) | 43.8 | -18.0 | 160 | 39 | 100% |
| tyrant | 80 m | 1342 | (132, 111, 140) | (143, 176, 150) | 42.4 | -19.7 | 149 | 41 | 99% |

### after

| type | dist | alien px | alien rgb | ground rgb | dE(Lab) | dL | dHue deg | median px dE | px with dE>15 |
|---|---|---|---|---|---|---|---|---|---|
| skitter | 8 m | 2366 | (42, 74, 46) | (111, 148, 76) | 37.8 | -29.8 | 35 | 47 | 72% |
| skitter | 30 m | 138 | (24, 75, 47) | (106, 145, 64) | 39.1 | -28.1 | 58 | 42 | 93% |
| skitter | 80 m | - | not found | | | | | | |
| spitter | 8 m | 6547 | (87, 110, 67) | (122, 158, 117) | 20.9 | -20.4 | 20 | 35 | 100% |
| spitter | 30 m | 268 | (61, 94, 50) | (123, 155, 83) | 28.5 | -24.7 | 17 | 38 | 88% |
| spitter | 80 m | 26 | (84, 108, 72) | (157, 184, 139) | 29.5 | -29.3 | 4 | 29 | 96% |
| carapace | 8 m | 18890 | (30, 65, 53) | (115, 155, 120) | 38.7 | -36.5 | 32 | 53 | 100% |
| carapace | 30 m | 1238 | (26, 86, 76) | (136, 164, 108) | 41.0 | -31.8 | 79 | 40 | 99% |
| carapace | 80 m | 94 | (61, 124, 110) | (153, 182, 139) | 29.8 | -23.4 | 66 | 34 | 96% |
| broodmother | 8 m | 24398 | (21, 46, 27) | (114, 154, 124) | 44.7 | -44.3 | 0 | 51 | 97% |
| broodmother | 30 m | 1750 | (21, 78, 43) | (138, 167, 114) | 38.4 | -36.6 | 52 | 39 | 99% |
| broodmother | 80 m | 168 | (45, 109, 68) | (152, 182, 140) | 32.0 | -29.8 | 39 | 37 | 92% |
| tyrant | 8 m | 147888 | (34, 61, 43) | (100, 141, 137) | 35.0 | -34.0 | 32 | 47 | 98% |
| tyrant | 30 m | 9086 | (30, 78, 62) | (131, 164, 138) | 36.2 | -35.5 | 29 | 36 | 98% |
| tyrant | 80 m | 1352 | (42, 87, 73) | (143, 176, 150) | 36.4 | -35.8 | 27 | 38 | 99% |

## Other surfaces
- Minimap: aliens are pale lime-white squares with a dark halo (they used to be violet squares), nests lime hexagons with a dark
  edge, cleared nests grey outlines. Pale + halo was chosen over green so they cannot blend into the green minimap and are not
  confused with Aurex cyan dots (`minimap-before-after.png`).
- Target frame / nameplate: unchanged (orange hostile bar, neutral dark panel); there was no purple in it.
- Commander view `pip` (ground disc under each Vey): mint `#2ee6a6` at 0.45 opacity (was violet).
- Nests: mound `#245640`, ribs `#0b2a22`, glow rings and eggs acid-lime `#c2f02a` (was pink `#ff5cb0`), cleared nests keep the
  grey husk materials. Broodmother core and egg sacs are warm orange `#ff7a1f` (was magenta).

> Note: the individual before/after screenshots (about 44 MB) were left out of the repo to keep it small; the contact sheets and scripts here regenerate them (shoot.mjs).
