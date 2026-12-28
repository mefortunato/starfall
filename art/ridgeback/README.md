# Ridgeback (the Beastcaller's pet): source art

- `three-quarter.jpg`: concept art made with Google Gemini (Nano Banana) by the project owner from a prompt written for this game
  (2026-12-28). The far back leg came painted half transparent and was made solid with `tools/art/solid.py`.

Back and side views to come; not converted yet. For the build: the five blue plates are the only blue, so they can be masked and take the
owner's colour; at rank III a small Shrieker rides on the shoulders (`dress` in `client/src/systems/pets.js`), so set the first plate back
to leave it room; one model serves all three ranks (`PET_RANKS` size).
