# Merge gate: commands and timings (T.2)

Machine for all numbers: 4 cores, software-GL Chromium, shared with other agent sessions (when another session ran its own tests or smoke
at the same time the load average was 6 to 10 and every browser scenario slowed down; the quiet-machine numbers are marked).

## Commands

CI (`.github/workflows/ci.yml`) runs `npm run check` on every pull request, and `deploy.yml` runs it again before deploying `main`
(docs/DEPLOY.md "Continuous deployment"). Smoke and the HUD audit are not in CI: `npm run gate` before merging client work is still on you.

Desktop-first (owner decision 2026-12-14): `smoke`, `gate` and `check:quick` skip the phone/touch scenarios (`*-phone`, `*-mobile`,
`*-landscape`) and the HUD audit skips its two touch sizes, unless given `--phone` (or the names in `--only`). That takes about a
third of the scenarios out of every gate.

| Command | What it runs | When |
|---|---|---|
| `npm run check:quick` | cheap source rules (syntax, JSON, no `Math.random` in `shared/`, no `.only`, conflict markers, ip-check), the unit test files whose import closure contains a changed file (plus changed tests and tests that read a changed fixture), and a small smoke subset (`solo-soldier`, `solo-commander`, `end-screen`, `hud-layout` + scenarios named like changed client files) only when client/server/shared files changed. No sim, no build. `--dry` lists what would run, `--no-smoke`, `--base <ref>` (default: the nearest `claude/*` branch, else main; or `$STARFALL_BASE`), `--port P` (give each agent its own), smoke output in `smoke-out/quick/smoke.log` with only the summary and failures printed (`--verbose` streams it) | while working on a package |
| `npm test` | all unit tests, one `node --test` process per file, longest first, all cores (`tools/run-tests.mjs`; `--files a.test.js,b.test.js`, `--jobs N`) | any time |
| `npm run check` | unit tests + AI-only `sim --quiet --expect-end` + production build, started together (`tools/gate.mjs --only unit,sim,build`) | before merging |
| `npm run smoke` | all browser scenarios in `--jobs N` worker processes (default `min(cpus-1, 3)`, fewer when the machine is already loaded); `--only a,b`, `--list`, `--port`, `--retry N` (failed scenarios rerun alone; passing then is reported FLAKY and still fails the run unless `--retry-ok`), `--artifacts` (also refresh tracked `artifacts/stepU4/*`; by default they go to `smoke-out/stepU4/`). The 3D picture is drawn at a third of its size, because the browser has no GPU: `--sharp` for full size screenshots | before merging client work |
| `npm run gate` | the merge gate: phase 1 unit + sim + build together, phase 2 smoke, phase 3 HUD audit (`tools/hud-overlap.mjs`, soldier and commander as two processes), one-screen summary, logs in `smoke-out/gate/`. `--overlap` runs all at once (faster, more flakes), `--hud-moved`, `--smoke-jobs N`; a failed stage prints only its FAIL and error lines (`--verbose` for the last 40 log lines) | before merging |

Worker design (smoke): each worker is `tools/smoke.mjs --worker` with its own server ports (`port + 10 * worker`), own Chromium (a fresh page and
context per scenario), own state dir `smoke-out/.w<N>` (feedback data, sqlite files). Scenarios are dealt out longest-first by last measured time
(`smoke-out/gate-times.json`, else `tools/gate-weights.json`); results print in declared order with per-scenario times. New scenario: one
`scenario(browser, 'name', ...)` call; it must not depend on another scenario having run and must use `stateDir` for scratch files.

## Baseline (before, quiet machine)

| Stage | Time |
|---|---|
| `node --test tests/*.test.js` (115 files, 1370 tests; 14m33s of CPU) | 4m24s |
| `sim --quiet --expect-end` (seed 7, ended at 27.8 min of game time) | 1m18s |
| `vite build` | 2s |
| `npm run smoke`, serial (64 scenarios, sum of scenarios 17m37s) | 18m20s |
| `node tools/hud-overlap.mjs` | about 2m40s |
| Everything one after another | about 27m |

Slowest unit files at baseline: escalation 66s, redeploy 54s, focus-mark 51s, vault-ai 42s, economy-balance 42s, match 40s, fields-ai 39s,
locker 32s (4 in parallel, so inflated). Almost all of it is real AI-only match simulation; 30% of the CPU is `NavGrid.dijkstra` (flow fields),
20% terrain noise. Slowest scenarios: fields 39s, hud-windows 33s, onboarding x3 26-30s, solo-soldier 29s. Per-file and per-scenario baselines are in
`tools/gate-weights.json`.

## After

| Stage | Time | Note |
|---|---|---|
| unit tests (`npm test`, jobs 4, 120 files, 1418 tests) | 2m59s (11m11s CPU) | quiet machine; the suite grew by 5 files since the baseline |
| sim | 1m18s | unchanged: duration and soldiers kept so the check is not weakened |
| build | 2s to 7s | |
| smoke `--jobs 3` | 7m25s, 64 scenarios, 0 failures (first full run, quiet) | under other sessions' load 9 to 12 min and 4 to 7 scenarios flake (see below) |
| smoke `--jobs 4` | 8m00s, 11 failures | slower and flakier than 3: too many Chromiums for 4 cores |
| HUD audit | 3m (loaded) | run after smoke, not during it |
| `npm run gate` end to end | 13m58s measured (with HUD overlapping smoke and heavy external load); expect about 14 min quiet with the final phase order | was about 27 min |

What changed: smoke in parallel workers (18m20s to 7m25s); unit tests scheduled longest-first on all cores plus `runUntil` early exit in
`redeploy` (54s to 17s), `locker` (32s to 2s), `bots-combat`, `focus-mark` (bots mark), `professions` (same assertions, the simulation stops once
they hold; they still fail if the facts never occur in the old time budget); `NavGrid` copies its terrain costs from a per-map cache
(95 ms to 1 ms per `new Match` on a repeated map, exact same numbers); `check` runs its three stages together; tracked screenshots are no longer
rewritten by smoke; deploy in 21 solo scenarios waits for the joined deploy sheet instead of a fixed 3 to 4 s.

## Flakes seen (all pass alone)

Under load from other sessions (load average 5 to 10) 4 to 7 scenarios failed per full run, a different handful each time, and every one passed
when rerun alone (`--retry 1` or `--only`): fields, gathering, commands, services-sticky(-phone), deploy-map(-phone), vault-commander,
construction, vision-fog, minimap-explore, locker, hud-layout, online-reconnect, qchar-spike (once, under a gate with HUD overlapping). Those are
fixed-wait scenarios (`waitForTimeout(800)` after a fast-forward, polling UI) that need a quiet machine; the known leftovers (vision-fog, gathering,
commands, minimap, services-sticky, redeploy, sprint-key) are among them. The runner prints the load average and warns when the machine is busy. `services-sticky` was rechecked on 2026-12-12: 10/10 passes quiet and 3/3 under a synthetic load of 3.6.
`fields` failed most often under load but passes alone every time (42s).

Checked on 2026-12-29 on a 4-core cloud machine (main d2b41e6, two full gates, about 37 min each, scenarios 2 to 3 times slower than the
table above): unit, sim, build and HUD passed both times. Smoke failed `gambits` and `replay` in the first run (both depended on frame speed; fixed)
and `no-scroll` in the second (a 10 s limit on the gear window appearing; raised to 60 s).

## Leftovers

- Under external load the 3-worker smoke is not reliable; use `--jobs 2` or `--retry 1` then, and read FLAKY as "rerun alone".
- The remaining unit time is real simulation (`dijkstra` 29% of CPU, terrain noise 20%): faster flow fields would cut the suite and the sim by a quarter.
- Fixed `waitForTimeout` sleeps after fast-forwards in the smoke scenarios should become `waitForFunction` conditions.
