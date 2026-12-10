# M.2 step 1, second pass: why movement still looks unnatural (diagnosis)

Branch `wp/M2-diagnosis` from `claude/roadmap-orchestrator` at b44027c (after M.2a-f). No game code changed. The first
pass (before the gait clock) is kept as `diagnosis-v1.md`.

## How it was measured

```bash
node tools/motion-capture.mjs     # ~1 min: headless Chromium, all 4 races x 13 scenarios -> artifacts/stepM2/v2/
node tools/motion-analyse.mjs     # ~20 s, Node only: frame-rate sweep, snapshot-arrival sweep, real bot streams
# options: --races terran,lumen --scenarios jog,land --arrival solo|online|ideal --out <dir>
```

- `tools/motion-capture.mjs` + `motion-capture-page.js`: builds each race's real `Character` (GLB + `locomotion.js`),
  moves it with the shared `moveBody` on a fixed 60 Hz clock from scripted inputs and draws it exactly as `game.js`
  does: **local** (my third-person body, viewed through the real `CameraRig` and a side camera) and **others** (the
  same inputs on the server's 20 Hz tick, rounded like `Match.snapshot`, delivered with a seeded arrival model,
  stamped on arrival and played through `SnapshotBuffer`). Melee, hit and death replay the only body reactions
  the game has (`swingGun`, the ActorLook flash, the `dying` tip-over). Scenarios: idle, jog (start, steady, stop), sprint,
  strafe, backpedal, turn in place, running turn, standing jump, running jump/land, melee, ranged settle, hit, death.
- Output in `artifacts/stepM2/v2/`: 52 contact sheets `<race>-<scenario>.png` (rows are named; the "60fps" rows show
  every frame), `dump/<race>.csv` (every frame, local and others: contact flags, foot heights, thigh/knee angles,
  hand fore-aft, hips/head height, lean, torso twist, gait clock), `metrics.txt/json`, `proportions.json`, `analyse.txt`.
- **Uncertainty:** the "solo" and "online" arrival models are models (assumed frame busy time, latency jitter), not
  recordings from a real browser. The "ideal" model is exact. I checked the sheets by eye; the numbers come from bones.

## What is now right (not causes)

The local body's gait is numerically sound for every race at jog and sprint: right leg lifts **173-187 deg** after the
left (target 180), step rhythm 0.93-1.0, foot-height correlation L/R -0.91 to -0.97, one foot planted while the
other swings, planted-foot slide **0.5-3.1 %** of the distance, no doubled phase or unison (frame-by-frame rows in
`terran-jog.png` row 2, `kestrel-sprint.png` row 2). Fixed 144/60/30/20 fps give the same phase (+-0-8 deg). The chase
camera is steady (hips jitter 0.6-1.6 px on a 1080p screen, 5-11 px vertical range) and is not a cause. The owner's
picker frames (`owner-capture-picker-run.png`) predate M.2a-d.

## Root causes, ranked

**1. Other bodies (every bot in solo, every player online) are animated from jittered velocities.** `game.js` 361-374
stamps each snapshot with `performance.now()` on arrival (`b.snap.push(now, ...)`), not with the server time
(`msg.time`). Arrival jitter turns into position-timing error, and `locomotion.js` 144 derives speed from drawn
positions with a 25 ms filter. In solo, `net.js` ticks the Match from `setInterval(25 ms)` with an accumulator: ticks
that pile up behind a long frame run in one callback and arrive with the same stamp (the buffer forces +1 ms). For a
steady 8.5 m/s jog (`analyse.txt` section 2): ideal stamping gives a speed estimate of 8.42-8.58 m/s; solo **3.1-21 m/s
(sd 1.8)**; online **2.2-28 m/s (sd 4.0)**. Cadence, stride, lean, arm amplitude and the clock boost all follow that
speed: others' hand swing is **0.61 m vs 0.23 m** local (Terran), Graven/Lumen 1.0 m vs 0.36-0.41; pelvis bob 9-16 cm vs
5-6; online the right leg lifts 223 deg (+-48) after the left, step rhythm 0.83. Seen in `terran-jog.png` row 5
(labels jump 2.8 -> 17.8 -> 3.8 m/s) and `*-land.png` row 2. Most bodies a player sees go through this path.

**2. Bots almost never hold a steady gait.** A real 5v5 match (seed 7, minutes 3-8, `analyse.txt` section 3): bots
move above 2 m/s 66 % of the time, 21 % of that sideways or backwards, and per bot-minute **17 starts from standing and
10 direction reversals** (>108 deg within 0.6 s); aim turns about 33 deg/s. The shared physics accelerates with
`1 - exp(-12 dt)` (10-90 % in 0.18 s; 8.5 -> 0 m/s in 0.23 s, i.e. about 4 g). The locomotion follows the drawn
motion literally, so the gait clock keeps restarting: replaying the longest bot streams even with ideal stamping gives
step-interval CV **1.1-5.7** (steady run: 0.02) and mean phase 53-154 deg. Stops take 0-2 steps and the body is upright
after 0.4-0.65 s with 3-4 deg of back lean (`*-jog.png`/`*-sprint.png` "stop" rows): it looks like a brake, not a runner.

**3. The game's speeds force a sprinter's bounding gait, which reads as leaping.** Jog is 8.5 m/s and sprint 13 m/s
(x race speed) for a leg of 0.92 m (Terran): Froude number v^2/(gL) **8.0 at jog, 18.7 at sprint** (Usain Bolt at top
speed is about 15; a human jog is 0.5-1.5). A foot-locked gait at that speed has to look like an elite sprint: each
foot is down **0.1 s of every 0.4 s**, flight 52-67 % (solver), both soles more than 3 cm up in **42-78 %** of frames,
300-335 steps/min, 1.75-2.9 m per step. From the chase camera (the character is about 180 px tall at the default zoom)
the visible cue is two feet up at once most of the time: "constantly leaping". The legs do alternate; what is
missing is a gait that reads as *running*. This is a design trade-off, not a bug: a jog-looking gait at 8.5 m/s needs
either slower game speeds (a rules change), or a visual gait with longer ground contact than the physics allows
(controlled foot slide, roughly 5-15 %).

**4. Arms are held up in front and swing little.** In every run the hands stay **in front of the chest (-0.01 to
+0.54 m) and never pass behind the hip line**; upper arm 8-25 deg forward / 37-56 deg back with the elbow at 90+ deg, hand
travel 0.23-0.43 m (a runner at these speeds: about 0.5-0.6 m, hand from behind the hip to chin). Visually a boxing /
"T-rex" carry (`terran-jog.png` all rows, `graven-jog.png`). Strafing freezes the arms (upper arm +-5 deg). Timing
against the opposite leg looks off by roughly a third of a cycle, but my two measures disagree on its sign (upper
arm lags 95-147 deg, hand fore-aft leads about 75 deg), so treat that as unconfirmed.

**5. There is no upper-body action layer.** The weapon is attached to the character group, not the hand
(`game.setGun`: fixed at 0.58 x height, 1.5 x scale): it is **0.05-0.56 m from the nearest hand** and the arms keep
running through it (`*-melee.png`, `*-ranged.png`). Melee is the weapon rotating by itself (`swingGun`), ranged fire
changes nothing on the body, aim pitch is sent (`pi`) but never shown (`pose.headPitch = 0`), my own third-person body
carries no weapon at all, a hit is a colour flash only (`*-hit.png`), and death tips the whole rigid body over about the
**world X axis** (`game.js` 645: `g.rotation.x`; Euler XYZ puts X outermost, so the fall direction depends on the map
heading, not the facing) with the legs frozen mid-stride, then dissolves (`*-death.png`).

**6. Turning in place and transitions.** A standing 90 deg flick and a 180 deg turn: Graven, Lumen and Kestrel take
**no step** (feet stay pinned while the pelvis turns 54 deg late; the ankles twist and slide 0.97-1.12 m in total);
Terran takes 4 steps. The settle threshold scales with leg length (`settleDist x k`). Hitching frame times (1 frame in
30 at 50-100 ms) disturb the local clock: phase +-50 deg, step CV 0.23 (fine at any fixed rate).

**7. Proportions (Lumen and Graven).** Lumen's model is **2.58 m tall but its hitbox and camera pivot use 2.1 m**;
Lumen and Graven thigh/shin ratios are **1.22 and 1.18** (human about 1.0-1.05), which with the run crouch gives the
knees-forward, seated look (`lumen-jog.png`); the Lumen coat panel still shows as a pale sheet. Terran and Kestrel are
human-proportioned (hip at 0.53-0.56 of height). Jumps are superhuman by rule (standing apex Terran 1.9 m, Lumen 2.8 m /
1.0 s at gravity 0.7, Kestrel 3.0 m); the air pose tucks both knees together and lands with a 9-20 cm dip in 0.1-0.2 s,
acceptable but symmetric.

## Fix options

| Option | What | Cost | Risk |
|---|---|---|---|
| A. Procedural polish (continue) | Fix the inputs (server-time stamping, a visual velocity with its own acceleration for remote and local bodies), transitions (decel steps, pivot steps for every race), arms (shoulder-led swing, hands behind the hip), and an upper-body layer: weapon in the hand with a two-hand carry, aim pitch in spine/head, procedural melee swing, recoil, hit flinch, a directional fall | 4-6 days in packages | Low for 1-2 (pure math, testable in Node); arm and action poses need taste and several looks |
| B. CC0 clips retargeted | Quaternius "Universal Animation Library" style packs (licence must be checked as CC0 at download; no Mixamo, not CC0). The GLBs use Mixamo bone names, which helps. Gait clock drives clip time, foot IK on top; upper-body clips (slash, shoot, hit, death) masked to spine and arms | 3-5 days + per-race tuning | Clips are authored for 3-7 m/s: at 8.5-13 m/s they slide or play frantically; Lumen/Graven proportions need retarget offsets; loses the foot lock M.1 built |
| C. Proportions / rig | Scale Lumen to its 2.1 m hitbox (or raise its hitbox: a rule), shorten Lumen/Graven thighs, fix the coat panel in Blender | 1-2 days | Low; art review needed |
| D. Game speed (design) | Lower jog to about 6 m/s (Fr about 4), or keep it and accept a sprinter's look | owner | Gameplay balance (shared rules, sim) |

**Recommendation:** A for the legs, inputs and transitions (causes 1, 2, 6: biggest win, cheapest, testable), plus
an upper-body action layer (cause 5) that may use **CC0 upper-body clips** (B, masked) if procedural swings look stiff
after one round; C for Lumen in parallel. For cause 3 ask the owner to choose between "sprinter at true speed"
(today) and a "runner" visual gait with controlled slide: build both as a `GAIT` preset and show them side by side in
the picker (Slow mode) before deciding. I would not replace the legs with clips.

## Race gaits (proposals, `RACE_GAIT` / `GAIT` presets)

- **Terran (baseline):** runner preset at jog (duty about 0.33, flight about 0.3, cadence about 180-200 spm visual), sprinter at sprint.
- **Graven (heavy, wide):** stance width +40 % (hip lateral offset on the feet), duty +0.06, flight <= 0.2, bob x1.4
  with a hard heel strike, pelvis roll x1.8, arms out from the body (abduction 10-15 deg), slower clock (already
  x1.12); landings dip 25 cm and take 0.3 s.
- **Lumen (light, floaty, gravity 0.7):** longer flight per step (flight +0.1) with a slower, hanging fall (bob
  peak late in flight), soft knee at touch-down, small arm swing held lower, head steady; fix the proportions first.
- **Kestrel (long bounding stride):** longest step (stride x1.15), highest knee drive, flight +0.08, strong forward
  lean at sprint, arms pumping (largest hand travel); keeps human legs (owner chose the lore change).

## Step 2 work packages (by file ownership)

| WP | Fixes | Owns | Depends | Acceptance (re-run both tools) |
|---|---|---|---|---|
| M.3a Remote input | cause 1: stamp snapshots with server time mapped to the local clock; solo ticks spaced | `interp.js`, `anim-data.js` INTERP, `net.js` (solo timer); one-line hook in `game.js` (separate commit) | none | others' speed sd < 0.2 m/s for all arrival models; others' metrics within 10 % of local |
| M.3b Visual velocity and transitions | causes 2, 6: animation velocity with its own accel/decel, 1-3 decel steps, pivot steps for every race, hitch-safe clock | `locomotion.js`, `anim-data.js` GAIT/LOCO, `tests/gait-phase.test.js`, a bot-stream fixture | M.3a merged (same metrics) | bot replay step CV < 0.4; standing turn slide < 0.1 m; stop shows >= 2 steps |
| M.3c Arms and carry | cause 4 and the carry half of 5: shoulder-led swing, hands behind the hip, weapon parented to the hand with a two-hand pose, aim pitch on spine/head, my body armed | `humanmodel.js`, `character.js` (weapon API), locomotion arm block (coordinate with b), `game.js` setGun -> API (small) | after b or same agent | gun-to-hand < 0.05 m; hand travel 0.45-0.6 m; hands behind chest in back swing |
| M.3d Actions | rest of cause 5: melee swing, recoil, hit flinch, death fall relative to facing with a limp settle | new `client/src/action-anim.js` + `action-anim-data.js`, hooks in `game.js` events | c | sheets reviewed by owner |
| M.3e Gait presets and race gaits | cause 3 and race proposals: runner/sprinter presets, picker A/B toggle | `anim-data.js` (after b), `racepicker*.js` | b, owner choice | per-race bands in tests; owner picks |
| M.3f Lumen/Graven models | cause 7 | `tools/characters/*`, `client/public/models/*.glb`, per-race scale in `humanmodel.js` | none | model height within 5 % of hitbox; thigh/shin <= 1.1 |

a, c (model half) and f can run in parallel; b after a; d after c; e last. Every package re-runs
`node tools/motion-capture.mjs` and `node tools/motion-analyse.mjs` and attaches before/after sheets.
