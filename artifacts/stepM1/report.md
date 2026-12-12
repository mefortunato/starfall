# M.1 Movement and animation feel: before / after

Captured by `node artifacts/stepM1/capture.mjs --label <name> [--view side]` (solo, headless Chromium, virtual 60 Hz clock,
real key presses, per-frame bone sampling). Before = origin/claude/roadmap-orchestrator without M.1, after = this branch.
Metrics: `metrics-before.json`, `metrics-after.json`. Contact sheets (24 frames, 2 s, side camera):
`sheet-{before,after}-side-{run,strafe,backpedal,jump_run,turn_idle}.jpg`. Frames were looked at.
Speeds: run 14 m/s, walk toggle 5.6, strafe 11.2, backpedal 8.4.

## Baseline problems
Leg swing was a sinusoid of time, unrelated to ground speed: contact feet moved at 70-130% of body speed (skating).
Strafe and backpedal reused the forward cycle (strafe foot offset along travel 0.02 m). Arms swung 0.18-0.23 m. No
landing weight, no leg/torso separation.

## Metrics (contact = ankle within 2 cm of standing height, 3 consecutive frames)
Slide ratio = foot ground speed during contact / body speed (0 planted, 1 skating).

| scenario | ratio before | after | slide p95 m/s before | after | hand swing p2p m before | after |
|---|---|---|---|---|---|---|
| walk 5.6 | 0.92 | 0.02 | 8.1 | 0.27 | 0.18 | 0.36 |
| run 14 | 0.69 | 0.03 | 9.0 | 0.32 | 0.23 | 0.34 |
| strafe 11.2 | 1.09 | 0.06 | 12.3 | 0.70 | 0.03 | 0.07 |
| backpedal 8.4 | 1.30 | 0.02 | 12.1 | 0.28 | 0.20 | 0.27 |
| forward+strafe | 0.83 | 0.05 | 10.4 | 0.54 | 0.18 | 0.23 |
| run + turning | 0.66 | 0.02 | 9.1 | 0.46 | 0.35 | 0.32 |
| jump then land | 0.70 | 0.08 | 18.7 | 6.2 | | |
| turn in place (mean m/s) | | | 0.33 | 0.25 | | |

Foot-offset swing along travel: run 0.85 -> 1.37 m, strafe 0.02 -> 0.86 m. Cycles/s per leg: run 1.9 -> 2.5, walk 1.3 -> 2.0.
Blend: no state switch; stride follows speed through the shared ground ease (moveBody, tau 83 ms, 90% in 0.19 s, already in
the 0.15-0.25 s target, so shared/ was NOT changed). Time to 90% leg swing after key down: 0.07-0.33 s.

## Not improved
- Landing frames (jump p95 6 m/s) and turn-in-place settle steps still skid one or two frames.
- Upper-body angular jerk is higher (arms swing more, 300-1300 rad/s^2; no before value recorded).
- Strafe stance feet sink up to 3.8 cm at touch-down (leg abduction approximation).
- Sprint pelvis crouch is large (12 cm); judge on the sheets.

## Changes
locomotion.js (foot-locked gait: planted foot pinned to a world anchor, two-bone IK, step triggered by distance, legs face
travel direction within 60 deg or reverse when backing, spine counter-twist, settle steps, arm counter-swing, air pose,
landing squash), anim-data.js (all tunables), humanmodel.js/character.js (apply it, built-in rig fallback), interp.js +
3 small game.js hooks (100 ms adaptive delay, Hermite, 150 ms extrapolation, warp snap; fixes the old buffer which
interpolated first-to-last when render time fell outside a segment), camera-rig.js (follow lag 80 ms, orbit return ~0.8 s,
wall pull-in without snap, smoothed ground clamp), tests/locomotion.test.js.

## Clip-based path (not done)
CC0 clips (Quaternius, Kenney) need: retarget to the Mixamo-named skeleton in the GLBs (bone map, rest-pose fix for the
A-pose arm lowering), an AnimationMixer per character, idle/walk/run/strafe/back/jump/land clips, a speed/direction blend
tree with stride-matched rate, an upper-body aim mask, and foot IK on top for slopes. Host reachability not tested.
