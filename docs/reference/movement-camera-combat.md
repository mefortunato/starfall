# Anarchy Online (AO) feel reference study, for Starfall

Feel only; no names, art or assets to be reused. Honesty key: [CONFIRMED] = stated by a fetched source;
[REPORTED] = single player post; [INFERRED] = my deduction; [NOT FOUND] = I looked and no source gave it.
Research limits: several AO sites were unreachable here (anarchyonline.fandom.com 402, gamerevolution 403,
wiki.anarchy-online.com and forums-archive.anarchy-online.com not resolvable, stardock/mmorpg forums rate-limited).
No video transcripts were reachable. Almost all sources are classic client (pre-2018) or undated; the new
engine (2018+) is not distinguished by any source, so treat everything as classic-client unless noted.

## 1. Controls

### Confirmed (keyboard; source: onlinegamecommands.com, page dated Feb 2016, classic client)
| Action | Default |
|---|---|
| Forward / backward | W / S, Up / Down arrows, Num8 / Num2 (Num Lock off) |
| Turn left / right | A / D, Left / Right arrows, Num4 / Num6 (so A/D TURN in place, they do not strafe) |
| Strafe left / right | Z / C |
| Run / walk toggle | Backspace |
| Sit / stand | X |
| Sneak toggle | H |
| Jump | Space |
| Autorun | Num Lock on + Num0 |
| "Lock" a movement | hold movement key, hold ALT or SHIFT, release in same order; keeps moving until same/opposite key pressed |
| Toggle 1st / 3rd person | F8 |
| Next camera | Ctrl+F8 |
| Camera rotate / up / down | Num Lock on + Num4 / Num6 / Num8 / Num2 |
| Camera reset to default | Num Lock on + Num5 (Steam thread: "NUMPAD 5 centeres and resets the camera") |
| Camera zoom | Num+ / Num- |
| Look straight ahead (1st person) | Num Lock on + Num/ |
| Next / prev hostile target | Tab / Shift+Tab |
| Next / prev friendly target | Ctrl+Tab / Shift+Ctrl+Tab |
| Self / last target | F1; team members F2-F6 |
| Begin/end combat | Q (autoattack toggle); special attacks on single keys (B brawl, N fast attack, K dimach, O aimed shot, L fling, M burst, comma full auto, J sneak attack) |
| Hotbar | 1-9,0 activates slot on shown page; Shift+1-9/0 switches page; Y toggles action bar |
URL: https://www.onlinegamecommands.com/anarchy-online-keyboard-commands/
Note: Num Lock must be ON for camera keys and OFF for numpad movement; a 2007 forum report says a patch
removed numpad camera control and RMB steering in 3rd person [REPORTED, via search summary, not opened].

### Confirmed (mouse)
- Steam discussion (https://steamcommunity.com/app/396280/discussions/0/1639789306581181328/), quoted:
  "You hold your right mouse button to move the camera and character with it, and the left mouse button to free look."
  and "By default, holding down left click and moving the mouse unlocks the angle its at" (view character from side/front).
  F8 switches to first person; F10 > Control has an option to show your own character in first person.
  => RMB-drag = mouselook that steers the character (character faces camera heading); LMB-drag = orbit camera without turning the character. [CONFIRMED by players, not an official manual]
- Steam "Mouse Look?" thread (https://steamcommunity.com/app/396280/discussions/0/133258593381999697/): there is NO persistent
  FPS-style mouselook without holding RMB; "not made for mouse look". Workaround posted: AutoHotkey that holds RMB.
  One poster warned "align it straight else you run in circles" (character turns with the camera while RMB held).
  One user recalled an older auto-centering mouselook (~2003), unconfirmed.
- Second Life forum (https://forums-archive.secondlife.com/13/dd/42194/1.html), quote: in AO and EverQuest "once you've switched
  your camera into 1P mode ... you can trivially either use the UI or perform Mouselook-style camera movement simply on
  the basis of whether you have one of the mouse keys held down or not. You're never moded in!" -> releasing the button
  gives a free cursor immediately, no mode switch. [CONFIRMED, player opinion, ~2004]
- Blog (https://whyigame.wordpress.com/2013/03/30/1010-project-anarchy-online/): author remapped A/D "from the default turn on the
  spot to strafe"; says RMB mouselook "didn't react or got jerky from time to time, especially in third-person mode", first person was better.
- Mouse wheel zoom: [NOT FOUND] in any fetched source (only Num+/Num- zoom confirmed). Wheel over hotbar flips pages; wheel scrolls sidepanel (ao-universe GUI guide).
- Both buttons together = move forward: [NOT FOUND]; common MMO convention, [INFERRED] only.
- Left click on world = select/target; click hostile target bar starts attack (GUI guide). Exact LMB-click-to-move: [NOT FOUND]; AO is not click-to-move [INFERRED].

## 2. Movement and camera feel
- Numbers (run/walk/backpedal/strafe speed, turn rate, FOV, camera distance/height/lag, wall collision): [NOT FOUND] in any source.
- Confirmed qualitative: there are separate walk/run toggle, sneak, jump and sit; strafe is a separate key pair from turn;
  autorun and "movement lock" exist; cameras: 1st person, 3rd person, and "next camera" cycle (Ctrl+F8) [names of extra modes not found].
- Camera is an orbitable 3rd-person chase camera (LMB drag orbit, numpad rotate/up/down, zoom keys, reset on Num5) [CONFIRMED by keys/posts].
- [INFERRED, flag as design choices not facts]: classic AO combat is stationary tab-target autoattack ("it mainly seemed to be autoattacking", blog),
  so movement is slow-paced, no sprint-stamina; jump is cosmetic. Backpedal presumably slower than forward (MMO norm), unverified.

## 3. Combat presentation
- Targeting: Tab cycles hostiles, Ctrl+Tab friendlies. Separate hostile and friendly target bars (not a ring). Click hostile bar to attack. [ao-universe GUI guide]
- Target bar: HP bar colour = level con: grey (far lower), green, yellow (even), orange, red (higher). Semicircles either side of
  the HP bar turn red when in range of current weapon (weapons only, not nanos). Target's target can show beneath the bar. [CONFIRMED]
- Attack bar and Nano bar (top-left, fixed position): show attack charge and recharge progress. A distinct nano cast-bar look: not described. [CONFIRMED partly]
- Combat log: text lines in chat such as "X hits a small rat for Y amounts of damage!" (blog, 2013). Floating damage numbers / crit text: [NOT FOUND]; do not assume. Classic AO is known to have floating combat text as an option but I found no source here.
- Special attacks / perks: live in the Controls/Actions window and can be dragged to hotbars; also have default hotkeys (list above). Icon style: [NOT FOUND].
- Weapon fire visuals/muzzle effects/animations: [NOT FOUND].
- Chat: separate windows, settings Shift+C.

## 4. HUD layout (ao-universe Basic GUI Guide, classic client)
- Top-left: friendly target bar, Attack bar and Nano bar (fixed).
- "Left Wing" and "Right Wing" frame the central Control Center; hostile target bar is in the Right Wing.
- Right side: Sidepanel holding most windows (inventory, skills, team, etc.), scrollable by wheel.
- Hotbars: 1 to 10 hotbars, each 10 pages of 10 slots (1-9,0), vertical or horizontal (right-click left edge), page via Shift+# or wheel.
- Stats window: HP, Nano, XP bars configurable.
- Default resolution mentioned: 1024x768, UI "more in your face" (blog).
- Exact pixel/screen positions of chat and hotbars: [NOT FOUND]; no screenshot descriptions retrieved.

## 5. Suggested takeaways for Starfall (inferred, mine)
1. A/D turn, Z/C strafe is the default AO feel; offer a rebind. 2. RMB held = mouselook and steer, release = free cursor with no mode switch.
3. LMB drag = orbit camera without turning body. 4. Tab / Shift+Tab hostile cycling, Ctrl+Tab friendly, Q toggles autoattack, 1-0 hotbar with Shift+# paging.
5. Hostile target bar with level-con colour and range semicircles; top-left attack/nano charge bars; chat-log damage lines.
Unknown values (speeds, FOV, camera distance) must be chosen by the designer; no source supports specific numbers.

## Sources
- https://www.onlinegamecommands.com/anarchy-online-keyboard-commands/ (keys, Feb 2016)
- https://www.ao-universe.com/guides/classic-ao/gameplay-guides-6/basic-gui-guide (GUI, classic)
- https://steamcommunity.com/app/396280/discussions/0/1639789306581181328/ (mouse behaviour, Steam era)
- https://steamcommunity.com/app/396280/discussions/0/133258593381999697/ (mouselook)
- https://forums-archive.secondlife.com/13/dd/42194/1.html (mouse-held mouselook, ~2004)
- https://whyigame.wordpress.com/2013/03/30/1010-project-anarchy-online/ (blog, 2013)
- Seen only as search-result summaries, not opened: anarchyonline.fandom.com/wiki/Controls, forums.mmorpg.com/discussion/166021/camera-lock, forums.stardock.com/433403, forums-archive.anarchy-online.com showthread 486874
