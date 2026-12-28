# Gemini prompts for the Hauler (the commander's worker and builder)

One design for both teams: the flat blue parts take the team's color in the game (`paint` in `client/src/creature-models-data.js`), so nothing
else on it may be blue or cyan. The hands are empty because the pick and the welder are added in code. Do the prompts in one chat, in this
order, and do not go on until the front view is right: the others copy it.

## 1. Front view (no attachments)

```
Concept art of a single character for a science fiction strategy game: a hired cargo worker who digs ore, carries it home and puts up buildings. Seen most often from high above and far away, so the shape must be simple and easy to recognize.

View: straight front view, camera level, no perspective, the whole figure from the top of the helmet to the soles, centered, square image. Neutral standing pose, perfectly symmetric: arms straight and held away from the body at about 35 degrees, feet apart, a wide clear gap of empty background between each arm and the body and between the legs.

Design: a short, very stocky, strong worker in a thick padded work suit, friendly and hard-working, not a soldier. About four heads tall, with broad shoulders, thick arms and short sturdy legs.
- Head: a big, round, wide-brimmed hard helmet with one thick ridge from front to back, and one wide horizontal visor. No face visible.
- Body: a thick, plain padded suit with a broad, heavy chest harness made of two wide shoulder bands and one wide belt with a square buckle.
- Arms: big rounded shoulder pads, thick sleeves, huge work gloves closed into loose fists. The hands are empty.
- Legs: thick padded trousers, one big square knee pad on each knee, huge, wide, flat-soled boots.
- Back: a big, open-topped cargo hopper, a thick metal basket like a square bucket, wider than the shoulders. From the front its thick rim is visible on both sides behind the shoulders, below the top of the helmet. It is empty.

Colors, flat and consistent, each part one single color: suit warm mid brown #8A6F52; helmet, shoulder pads and the thick rim of the hopper pure strong blue #2F5FD0; hopper walls, knee pads and buckle neutral grey #8C8C8C; harness, gloves, boots and soles near-black #1C1C1E; visor pale warm yellow #FFE9A8, painted color only, not glowing. There is no blue anywhere except the helmet, the shoulder pads and the rim of the hopper.

Every part is solid and opaque, thick and chunky, like a carved wooden toy with softly beveled edges. Few large shapes, no small details. Plain flat background #D9D9D9, soft even studio light.
Do not add: tools, weapons, thin straps, cables, hoses, antennae, lamps, pockets full of items, ore, text, letters, numbers, symbols, logos, scratches, dirt, glow, cast shadow, ground.
```

## 2. Back view (same chat, with the finished front view attached)

```
Draw exactly the same character as in the attached picture, seen from directly behind. Same pose, same proportions, same scale, same position in the frame, camera level, no perspective, whole figure, square image. Every part keeps the same height, size, thickness and color as in the attached picture.

What is seen from behind: the round back of the blue helmet with its thick ridge and brim; the blue shoulder pads; the big grey cargo hopper, a thick metal basket with plain flat walls and a thick blue rim, covering the back from the shoulders down to the belt; the near-black belt; the brown suit; the backs of the near-black gloves; the heels of the near-black boots. The visor, the buckle and the knee pads cannot be seen from here.

A wide clear gap of empty background between each arm and the body and between the legs. Every part solid and opaque. Plain flat background #D9D9D9, soft even studio light. No tools, straps, cables, text, symbols, glow, cast shadow or ground.
```

## 3. Side view (same chat, with the front and back views attached)

```
Draw exactly the same character as in the two attached pictures as a flat side elevation, like a technical drawing. The character faces the left edge of the picture and the camera is level, at exactly 90 degrees. This is not a three-quarter view. Same scale, same proportions, whole figure, square image. Only one arm and one leg can be seen, because the near ones exactly cover the far ones. The near arm hangs straight down.

In profile: the blue helmet with its brim and the edge of the pale yellow visor at the left; the thick brown body; the near-black belt; the grey knee pad sticking out to the left; the big flat boot. The grey cargo hopper sits flat against the back, at the right, about as deep as the body is thick, open at the top, with its thick blue rim level with the shoulders.

Same flat colors. Every part solid and opaque. Plain flat background #D9D9D9, soft even studio light. No tools, straps, cables, text, symbols, glow, cast shadow or ground.
```
