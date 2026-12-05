# Game progress (threejs-game-director)

Intent (owner, 2026-12-05): upgrade Starfall from prototype visuals to premium browser-game quality using the
threejs-* skills in `.claude/skills/` (AAA graphics, AAA VFX, UI, image, 3D, audio, debug, QA as needed), with the
visual scorecard (`threejs-aaa-graphics-builder/references/visual-scorecard.md`) and evidence from active-play
screenshots. Premium bar: no scorecard category below 2, average ≥ 2.3.

Constraints (CLAUDE.md wins over skill defaults):
- Free, open-source tools only: no Tripo / Gemini / ElevenLabs generation unless the owner asks. Procedural three.js,
  CC0 assets (Poly Haven, ambientCG, Kenney), Blender, synthesized audio (WebAudio).
- Original IP only; rules stay in `shared/`; every visual setting goes through the quality presets so Low stays fast.
- Keep the game playable at every merge; `npm run check` + smoke on each merge.

Plan (each phase a work package on a `wp/` branch, Sonnet sub-agents unless noted; the lead integrates and scores):
1. Baseline: evidence manifest + canvas inspector on active play (soldier third person, soldier combat, commander,
   aliens/nest, base), desktop and mobile; score all 10 categories before any change.
2. World & look (graphics builder): lighting/IBL + shadows (V.3), terrain materials (V.4), structure and prop
   material kits, character readability.
3. Signature VFX (VFX builder): weapon fire, impacts, explosions, abilities, alien attacks, Tyrant slam (V.6).
4. Interface (UI designer): HUD clusters, menus, respawn/deploy sheet, perk picker, mobile safe areas.
5. Audio: event-driven synthesized SFX and ambience (no paid generation).
6. QA/debug: inspector re-run, motion captures, perf on Low/Medium/High, re-score, `artifacts/final-evidence.md`.

Status:
- Skills installed. Step 1 (baseline) done 2026-12-05: avg 1.2, see artifacts/baseline/scorecard.md. Step 2 next.
- Also pending on the roadmap: P2.8 (bots and AI commander hunt aliens, Opus), then the Phase 2 gate and PR.

- 2026-12-05: owner reworks combat to tab-target (DESIGN §16, roadmap Phase C). The visual upgrade waits until Phase C
  is in, so combat VFX and HUD are built once, for the new combat.
- Visual phase must include a reference study of Anarchy Online media (screenshots/footage) for character movement,
  animation timing and camera distance/height, per the owner; study the feel only, no assets or names.
- Owner: the visual upgrade comes before movement/animation feel (roadmap M.1), which follows it.
