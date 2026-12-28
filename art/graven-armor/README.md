# Graven armor: source art

- `body-front.png`, `body-back.png`, `body-side.png`: the Graven male body from the game, without armor, to attach in Gemini so the armor
  matches his proportions. No perspective, 2048 px, background #D9D9D9.
- `front.jpg`, `back.jpg`, `side.jpg`, `helmet-*.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written for this game (2026-12-27).
- `reference.json`: the shots behind them. The pose in it is exact, so armor converted from art in this pose can be turned back to the
  pose the game's armor is modeled in. To redraw one, keep only its entry in the list:
  `node tools/soldier-view.mjs <file.json> --out body-front.png --w 2048 --h 2048 --cols 1`
- `prompts.md`: the Gemini prompts. all of them done. The helmet has flat sides as in `helmet-side.jpg`, not the round ear parts of the other two.

Not converted: the set is rebuilt from this art by code, as six pieces that fit every body (`graven` in
`tools/characters/soldiers/families.py`), so it needed no image-to-3D run. The color key in the prompts tells the armor classes of `client/src/soldier-data.js` apart: grey = plate,
rust red = second, black = dark, yellow = trim, green = cloth, cyan = glow, blue = undersuit (cut away).
