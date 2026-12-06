# M.2 step 1: why character movement looks unnatural (diagnosis)

Branch `wp/M.2-diagnosis`, based on `claude/roadmap-orchestrator` at 00b23e9 (M.1 merged, V.4 models). No game code changed.

## How this was measured

| Tool | What it does |
|---|---|
| `artifacts/stepM2/gait-sim.mjs` | Runs the real `client/src/locomotion.js` (pure math) in Node at fixed speeds and 60 Hz, with each GLB's measured leg dimensions (`dims.json`). Prints cycle, cadence, stride, **right-vs-left lift-off phase**, hip-angle cross-correlation phase, arm phase, **step rhythm** (touchdown interval L->R over R->L, 1 = even), flight / double-support fractions, joint ranges, pelvis bob. `--sweep <race>` scans 1-16 m/s, `--starts` checks standing starts and gear changes, `--trace race:speed` prints the contact pattern. Output: `gait-sim.txt`, `gait-sim.json`. |
| `artifacts/stepM2/capture.mjs` (+ `capture-page.js`) | Starts the dev server and headless Chromium, builds each race's real game `Character` (GLB + locomotion), steps it on a fixed 60 Hz clock and (1) renders `sheet-<race>.png`: side and front views at 8 phases of one gait cycle, for the picker speed (6 m/s), jog (8.5 x race speed) and sprint (13 x race speed); (2) measures from the **bone world positions** the left/right thigh phase (circular cross-correlation of the sagittal thigh angle), lift-off phase, flight, thigh/knee range, foot lift, hand swing, pelvis bob (`metrics.json`; `--real` moves the character through the world as the game does: identical numbers, `metrics-real.json`); (3) records the actual main-menu race picker, 80 timestamped frames (`picker-<race>.png`). |

Run: `node artifacts/stepM2/gait-sim.mjs --starts --sweep kestrel` (1 s) and `node artifacts/stepM2/capture.mjs` (about 3 min).
Playwright is taken from the global install (`npm root -g`) when it is not in `node_modules`.

## Headline numbers (bones, in the browser, `metrics.json`)

180 deg = legs alternate (a run); 0 deg = both legs together. Real-human reference values are approximate textbook ranges.

| race | gait | m/s | L/R thigh phase | flight | cadence spm | stride m | thigh fwd/back deg | knee max | hand swing m | pelvis bob m |
|---|---|---|---|---|---|---|---|---|---|---|
| terran | picker | 6.0 | **96** | 0.48 | 240 | 3.0 | 62 / 16 | 89 | 0.36 | 0.027 |
| terran | jog | 8.5 | **107** | 0.59 | 267 | 3.8 | 70 / 8 | 98 | 0.34 | 0.025 |
| terran | sprint | 13.0 | **135** | 0.71 | 300 | 5.2 | 78 / 11 | 107 | 0.35 | 0.019 |
| graven | jog | 7.8 | **120** | 0.47 | 240 | 3.9 | 61 / 4 | 96 | 0.67 | 0.052 |
| lumen | jog | 8.2 | **96** | 0.48 | 240 | 4.1 | 60 / 16 | 90 | 0.41 | 0.032 |
| kestrel | jog | 9.5 | **107** | 0.59 | 267 | 4.3 | 77 / 11 | 108 | 0.36 | 0.029 |
| kestrel | sprint | 14.6 | **135** | 0.71 | 300 | 5.8 | 87 / 14 | 118 | 0.37 | 0.021 |
| *real run* | | 4-9 | *180* | *0.2-0.5* | *165-280* | | *45-70 / 10-20* | *100-130* | | *0.05-0.10* |

Simulator, same code (`gait-sim.txt`): step rhythm 0.43-0.60 at picker/jog/sprint (one touchdown interval is about half
the other), walk at 3 m/s has 30 % flight and a 78-95 deg phase. Speed sweeps with the model leg dimensions show
**true unison bands**: Kestrel 10.5, 13.0 and 16.0 m/s; Terran 9.5, 11.5-12.0 and 14.5-16.0 m/s (speeds any
race passes through while easing between gears or with speed buffs): phase 0-15 deg, 78-88 % flight, both feet touching down and
lifting off on the same frame (`--trace kestrel:16` prints identical `111` columns for L and R; with the default
dims Kestrel's own sprint speed 14.56 m/s is in a band). Which pattern a run lands in depends on speed, leg length
and history (browser and Node runs of the same speed settle anywhere from 96 to 135 deg).

## Root causes, ranked

### 1. The legs have no shared gait clock: their phase is an accident of the step trigger (the "unison / leaping" bug)
`locomotion.js` 236-266: each leg steps on its own when its pinned foot is `sweep/2` behind the hip. The only coupling
is `otherOk = o.planted || o.w > LOCO.otherSwingMin (0.45)` plus a "further-back leg first" tie-break, and a `force`
condition (foot 1.35 x too far behind) that **bypasses both**.

- At running speeds the stance is shorter than the swing (cause 2), so a foot is already due when the other one is
  barely in the air. It therefore lifts exactly when the other leg reaches 45 % of its swing: phase = 360 x 0.45 x
  swing / cycle = 360 x 0.45 x 0.38 / 0.45 = **137 deg** at 8.5 m/s, not 180. The measured 96-135 deg follow this
  formula. Result: an uneven "da-dum ... da-dum" rhythm (touchdown intervals 0.13 s and 0.32 s) with one long flight
  per cycle: a **gallop / bounding leap**, which is what the owner describes. Arms are driven from the legs
  (`oth.e`), so they inherit the same 100-135 deg phase: both hands are up at the face together for a third of the
  cycle (front views in every sheet).
- When both legs hit the `force` threshold in the same frame, both lift together and stay locked: the **literal
  unison** the owner saw (Kestrel sprint band, Terran 11 and 14-15.5 m/s).
- Nothing makes it converge to 180 deg; nothing tests it. `tests/locomotion.test.js` checks foot slide, stride growth
  and leg facing, never L/R phase.

### 2. Stance too short and swing too long: 60-76 % flight at jog/sprint, flight even in a walk
`anim-data.js` GAIT: `sweep` is capped at 0.8 m (x leg scale) for every speed above 3 m/s while `swing` stays
0.36-0.38 s. Stance time = sweep / speed = 0.09 s at 8.5 m/s and 0.06 s at 13 m/s; duty factor 0.12-0.18 (a real
fast run is 0.25-0.35). The figure is airborne with both legs split fore and aft most of the time (side views,
phases 130-230 deg, both feet marked `s` yet hovering just above the grid). Below run speeds the same table gives a
"walk" with 30 % flight and no proper double support. Pelvis bob is inverted relative to reality: 2-3 cm in a run
(real 5-10 cm, rising through flight), 9-12 cm in a walk (real 4-5 cm). Hence no bounce in the run, no arc in
the flight: legs scissor under a gliding torso.

### 3. Swing path and joint ranges are not a running shape
- Swing foot path (`locomotion.js` 257-279): a Hermite from `S/2` behind to `S/2` ahead with an initial backward
  tangent (`tangentOut` 0.75 of ground speed) and only 0.16-0.32 m lift, `sin^0.7`. The foot trails long and low
  behind and sweeps forward near the ground; a runner's heel rises towards the buttock right after toe-off and the
  knee drives forward with the shin folded, then the shin unfolds just before contact. Foot lift measured 0.16-0.32 m;
  real 0.4-0.6 m at these speeds.
- Thigh range asymmetric: 60-87 deg forward, only 4-16 deg back (real about 45-70 forward / 10-20 back): the
  push-off extension that sells propulsion is missing; the long forward thigh plus the 10-14 % leg-length crouch
  (`crouch` column) and the reach cap that pulls the pelvis down to the pinned feet gives a **seated** look, worst on
  the long-legged Lumen (sheet-lumen, phases 130-185 deg).
- Arms: shoulder swing +-47 to +-69 deg (Lumen +-22-31) and elbow 1.05-1.55 rad, symmetric forward/back. Real: about
  35-45 deg forward, 20-30 back, elbow ~90 deg, hands reaching chest height. Here the hand reaches the face. Combined
  with cause 1, both hands come up together.

### 4. Cadence is not scaled to leg length (the giants scurry)
`swing` is in seconds, the same for all races; only distances scale with leg length (`k = L / 0.91`). Measured leg
(hip joint to ankle): Terran 0.92 m, Kestrel 0.97, Lumen 1.29, Graven 1.37. Graven and Lumen step at 218-267 spm,
the same tempo as the Terran. Dynamic similarity (equal Froude number) says cadence should scale with
`sqrt(1 / k)`: Graven ~0.82 x Terran cadence with longer strides. `RACE_GAIT` only nudges amplitudes; there is no
per-race tempo, duty or stance width.

### 5. The race picker cannot show the gait (and the owner's frames are from an older build)
`racepicker.js` 103-112: idle for 5.5 s, then `animate(dt, 6)` for 2.5 s of every 8 s, while the turntable keeps
spinning (`rotation.y += 0.5 dt`), so the aim and the legs turn during the run, and the camera is fixed. 6 m/s is
neither the jog (8.5 x race speed) nor the sprint (13 x race speed); there is no way to ask for either.
`picker-<race>.png` show it: three short bursts in 26 s of recording.
The owner's frames (`owner-capture-picker-run.png`: tiny steps, straight hanging arms, no lean) match the pre-M.1
sinusoidal gait on `origin/main` (which has no `locomotion.js`), not the current code, which shows long scissoring
strides with hands at the face. **Confirm which build the owner plays**; the current build has a different, also bad,
problem (causes 1-3). The "legs in unison / constantly leaping" complaint matches the current code exactly.

### 6. Per-race model issues (lower priority, mostly art)
- **Lumen**: long coat is skinned to the thighs; at run it splits into a stiff pale triangular sheet between the legs
  (sheet-lumen side views). Very long legs (hip 1.39 m on a 2.1 m hitbox, 66 % of height vs ~53 % for a human) make the
  crouch and reach-cap "sitting" worst here.
- **Graven**: huge boots and thigh plates; hip 1.47 m; heavy hunch is in the built-in rig only, the GLB runs upright
  with the Terran's tempo; hands reach the face.
- **Kestrel**: lore and the built-in rig are reverse-jointed (digitigrade); the GLB has ordinary human legs, so no gait
  tuning can produce the "springy digitigrade" look. A design decision (accept plantigrade, or remodel).
- **Built-in placeholder rig** (fallback only): `character.js` builds legs `[-1, 1]` (leg 0 at -x) while
  `locomotion.js` puts leg 0 at +x; the GLB is consistent (LeftUpLeg at +x, verified: `leftBoneAtPlusX` true in all
  runs). Mirrored abduction and pelvis roll on the fallback only.

Not a cause: rig mirroring of the GLB legs (consistent), the hip/knee swing axes (both legs share the same axis),
frame rate of the recording (the phase error is measured per frame at 60 Hz), foot sliding (M.1's foot lock works:
planted feet are pinned).

## What the picker preview should show

A real loop, with the same `Character.animate` / `locomotion.js` code the game uses:
- Buttons (or keys) **Idle / Jog / Sprint**, default cycling Idle 2 s -> Jog 4 s -> Sprint 3 s -> decelerate to idle,
  with the race's own speeds (`JOG_SPEED x race.speed`, `SPRINT_SPEED x race.speed`) eased like `moveBody`
  (`1 - exp(-12 dt)`), so starts and stops are shown too.
- The turntable stops while moving; the character runs at a fixed 3/4 side angle (feet readable), the pad scrolls
  or grid lines move under it (treadmill cue), and the camera frames the full stride.
- Optional slow-motion toggle (0.25x) so a player, and the owner, can see alternation.

## Fix plan (work packages)

Order: M.2a -> M.2b -> M.2c share `locomotion.js` / `anim-data.js` and must run in sequence (one agent can do a+b+c in
one branch). M.2d and M.2f are independent and can run in parallel. Every package re-runs both capture tools and
attaches before/after sheets; the owner is shown the sheets and a slow-motion picker recording.

| WP | What | Owns | Est. | Tests / acceptance |
|---|---|---|---|---|
| **M.2a Gait clock** (critical) | Replace emergent step timing with one phase per character: `phi += dt / cycle(speed)`, left lifts at `phi = 0`, right at `0.5`. Stance foot stays pinned (keep M.1's foot lock); touchdown at phase `duty`; when the foot would run out of reach early, shorten the cycle rather than force-step a single leg. Remove the `force` bypass that locks legs together; settle/pivot steps keep the distance trigger at speeds below ~0.7 m/s only. Add `cycle` (or cadence) and `duty` columns to `GAIT` (walk duty 0.6 with double support, run 0.35 -> 0.25 at sprint). | `client/src/locomotion.js`, `client/src/anim-data.js`, `tests/locomotion.test.js`, new `tests/gait-phase.test.js` | 3-4 h | For every race dims (copy `dims.json` into a test fixture) and speeds 1-16 m/s, incl. standing starts and jog<->sprint changes: L/R lift-off phase 180 +- 10 deg; step rhythm >= 0.9; never both lift-offs within 2 frames; walk (< 3.5 m/s): flight 0, double support 0.1-0.3; run: flight within the GAIT band +- 0.1. Existing slide test still < 0.1. `gait-sim.mjs` table becomes the report. |
| **M.2b Stance, swing and bounce** | Stance length grows with speed (`sweep` ~1.0-1.2 x leg at run, limited by reach), asymmetric placement (land ~0.3 x leg ahead, leave further behind), swing path with heel recovery (foot rises behind to 0.4-0.6 x leg, knee drives forward, shin unfolds late), less crouch (<= 5 % leg at jog), pelvis vertical oscillation 5-8 cm low at mid-stance and high in flight, walk bob 3-5 cm. Cadence scaled by `sqrt(REF_LEG / L)`. | same two files + tests | 4-5 h | Thigh range 40-70 fwd / 10-20 back at jog-sprint; foot lift >= 0.4 x leg at jog; pelvis bob 0.05-0.10 m run; cadence(Graven) <= 0.85 x cadence(Terran) at the same speed; no planted leg pulled past reach (`debug.pulled` 0). Browser sheets show heel kick and a single-support push-off. |
| **M.2c Arms and torso** | Arms driven from the gait clock (each arm in phase with the opposite leg, exactly 180 deg from each other); shoulder 35-45 deg forward / 20-30 back, elbow 80-95 deg, hands at chest height; chest counter-rotation and shoulder roll against pelvis yaw; head stabilised. Check the forearm flexion axis after the A-pose lowering in `humanmodel.js` (only if the hand path is not in the sagittal plane). | `locomotion.js` arm block, `anim-data.js`, (`humanmodel.js` only if needed) | 2-3 h | Unit: arm phase L vs R 180 +- 10 deg; shoulder amplitude <= 0.8 rad. Capture: hand never above shoulder height in a run (add a hand-height metric to `capture.mjs`), hand swing 0.3-0.5 m. |
| **M.2d Picker preview** | As above: Idle / Jog / Sprint loop and buttons, race speeds, eased starts/stops, turntable stops while moving, 3/4 side camera, moving pad/grid, slow-motion toggle. | `client/src/racepicker.js` (+ its CSS block if any; avoid `index.html` beyond the button container, coordinator merges) | 2 h | Smoke screenshots in each mode; `capture.mjs` picker recording shows motion > 80 % of the time; uses `Character.animate` only. Can start now (independent of a-c). |
| **M.2e Race gaits** | Per-race tempo, duty, stance width, roll and bounce in `RACE_GAIT`: Graven heavy (lower cadence, wide stance, big roll, short flight, landing compression), Lumen light (long flight, soft knees, high bob, arms quiet), Kestrel bounding (longest stride, highest flight, strong lean), Terran baseline. | `client/src/anim-data.js` only | 2 h, after a-c | Per-race bands in `tests/gait-phase.test.js` (still 180 deg for all); sheets side by side read as four different gaits. |
| **M.2f Models** | Lumen coat: weight the skirt to hips/spine (or split cloth panels) so it does not stretch into a sheet; decide Kestrel digitigrade (remodel legs + a 3-segment leg solve) or update lore/README; fix the built-in rig leg order (leg 0 at +x) in `character.js`. Blender/CC0 only. | `tools/characters/*`, `client/public/models/*.glb`, `client/src/character.js` (leg order only) | 3-6 h + owner decision on Kestrel | Sheets: coat follows the legs without a sheet between them; fallback rig mirror test (leg 0 world x > 0). |
| M.2g (optional, later) | CC0 locomotion clips (Quaternius / Mixamo-compatible) retargeted, with the gait clock driving clip time and foot IK on top. Only if a-c do not satisfy the owner. | new `client/src/anim-clips.js` | 1-2 days | Same phase / slide metrics. |

Suggested acceptance for M.2 overall: all races, picker/jog/sprint: L/R phase 180 +- 10 deg, step rhythm >= 0.9,
flight 0.25-0.5 (run) and 0 (walk), slide ratio < 0.1 (M.1 metric), hand below shoulder, owner sign-off on the sheets
and a slow-motion picker recording.
