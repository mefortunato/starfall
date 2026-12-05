# Project skills

`threejs-*` skills come from https://github.com/majidmanzarpour/threejs-game-skills (commit 8cbda8b, MIT; see
`LICENSE-threejs-game-skills`). Starfall's rules in `CLAUDE.md` take precedence over skill defaults, in particular:

- **Free, open-source tools only:** the 3D, image and audio generator skills call paid services (Tripo, Gemini,
  ElevenLabs). Don't use them unless the owner explicitly asks; build procedurally (three.js), with CC0 assets, or with
  free local tools instead.
- **Original IP only**, and **rules in `shared/`**: the gameplay-systems scaffold is a reference, not a template to
  replace Starfall's architecture.
- Visual work runs through the quality presets (`client/src/quality.js`) so Low stays fast.
