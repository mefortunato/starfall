# Starfall

A browser-based sci-fi **RTS/FPS hybrid**. Two factions fight for frontier world K-7: on each side one player is the
**commander**, who builds and defends a base from a top-down view, and everyone else is a **soldier** fighting in first
person. Buildings unlock weapons and powers for the whole team; turrets, walls and shield pylons make a well-planned
base much harder to crack. **A team wins when its soldiers destroy the enemy stronghold.**

Play solo against bots or join the online battle. Every empty seat on both teams, commander included, is filled by an
AI player, so a solo match is a full 5 v 5 (or any size from 2 v 2 to 10 v 10).

**Starfall is played on a desktop or laptop with a mouse and keyboard.** Phones and tablets without a keyboard get a short
notice first; **Try anyway** opens the game (remembered), but touch play is not supported yet and some screens may not fit.

## Run it

```bash
npm install
npm run dev          # http://localhost:3000, hot reload for the client
```

Pick **Solo vs AI** (the whole match runs in your browser) or **Join online battle** (the match runs on the server;
open more tabs or machines to fill seats). `/?solo` and `/?online` skip the menu. **Match browser** (online) lists the running matches, joins one or creates your own (gear budget, team size 2-10, bot skill, 3 or 5 Control Fields, alien pressure); a pre-deploy screen shows the match, its gear budget and, when signed in, your stash: pick the gear you bring (up to three one-click buttons reselect the last loadouts you brought; soldier gear and commander modules each up to the budget; win and you keep it, lose and it is gone unless banked in the Vault, leaving early counts as a loss). When an online match with accounts ends, the winners draft the loot (everything found and not banked, plus the losers' brought gear) one item each in contribution order, 20 s per pick; your result (kept, lost, banked, picked) is saved to your stash. Signed-in players also earn **catalysts** for feats in online matches (kills, structure damage, healing, field holds, banking and more; up to 3 per match plus 1 for a win), stored per family. **Menu → Workshop** (signed-in players) spends them: merge two copies of an item into a higher tier, fuse a trait onto another item, reroll a trait's roll, or salvage a tier 3+ item into a catalyst, each with a preview of the cost and result. Guests and solo play keep nothing. When the server has accounts, the menu offers **Sign in / Create account** (username and password); otherwise it says guests only.

Checks (see `CLAUDE.md` for details):

```bash
npm test             # unit tests for the shared simulation (one process per file, all cores)
npm run sim          # headless AI-vs-AI match with a per-minute report
npm run smoke        # drives the real client in headless Chromium in parallel workers (--jobs N, default 3; --only a,b; --list), screenshots in smoke-out/
npm run check        # tests + an AI-only match that must end + production build, run together
npm run check:quick  # while iterating: the unit tests that can see your change + a small smoke subset (not the merge gate)
npm run gate         # the full merge gate: check + full smoke + HUD audit, with a one-screen summary (see docs/GATES.md)
```

Production:

```bash
npm run build
npm start            # serves dist/ and the game server on one port
```

### Hosting and accounts

Online play works with no setup: everyone joins as a guest. To enable accounts (username and password, no email) and a
persistent stash, set `STARFALL_DB_URL`: a local file path (`./data/starfall.db`, needs Node 22.13+) for development,
or a Turso database (`libsql://...` plus `STARFALL_DB_TOKEN`) in production. Solo play never uses the database and
never grants permanent items. Setup steps, every variable and backups are in `docs/DEPLOY.md`.

Environment variables: `PORT` (default 3000), `WORLD_SEED` (map of the first online match; each later match uses the
next seed), `TEAM_SIZE` (soldiers per team online, default 5), `BOT_SKILL` (0–1, default 0.5), and for public hosting
`DISABLE_ONLINE=1`, `MAX_PLAYERS`, `MAX_CONNECTIONS`, `MSG_RATE`, `FEEDBACK_DIR` and more (all in `docs/DEPLOY.md`, with a
Dockerfile, a systemd unit and TLS notes). The server starts a new default match on a new map 20 s after one ends. It can hold several matches at once (`MAX_MATCHES`, default 4): the default public match that **Join online battle** enters, plus matches created with the lobby protocol (budget, team size, bot skill, fields, alien pressure); `GET /api/matches` lists them. The menu's **Match browser** lists them, joins one by id and creates one. `GET /healthz`
reports its state. If a server is full or online is off, the menu says so and solo still works.

## Feedback, privacy and licence

- **Report a bug or idea:** the link in the menu footer (and a button on the key-binding screen) opens a short form.
  Contact is optional, and "Attach diagnostics" adds only the game version, browser, graphics preset, map seed, the last
  20 console errors and the last 5 server notes. Reports are appended to a size-capped file on the server
  (`docs/FEEDBACK.md`).
- **Privacy:** the server logs only match start and end, connection counts, refusals, `aim_flag` anti-cheat review flags (seed and player ID only, never names or IPs) and errors, as JSON lines on stdout.
  It never records IP addresses (they are used in memory for rate limits and forgotten), player names or chat. Your
  callsign, race and settings stay in your browser's local storage; there are no accounts, cookies or analytics. A
  report stores only what you type, plus the diagnostics if you ticked the box.
- **Licence:** the code is MIT (`LICENSE`). Where every asset comes from is in `docs/ASSETS.md`. Starfall uses only its
  own names, factions and designs (`npm test` runs an original-IP check). Changes per release: `CHANGELOG.md`.

## The match

| | |
|---|---|
| **Stronghold** | Each team starts with one (Command Spire / War Hall, 8000 hp). It is the spawn point, earns flux, claims territory. Destroy the enemy's to win. |
| **Flux** | Team money spent by the commander. Comes from the stronghold, from **Flux Extractors** built on the glowing wells scattered over the map, and from kills. |
| **Credits** | Personal money for soldiers, earned over time and by kills, assists and damage to structures. Spent on your loadout each time you deploy. |
| **Territory** | Structures can only be built inside territory, which comes from the stronghold and **Field Relays** (which are also forward spawn points). |
| **Brood camps** | In the open land (some around the abandoned outposts) stand small camps of wild beasts, not Vey, around the shaggy alpha **Hoarfur**: 4 to 8 Sporecaps, Gloomtoads and later Gravelmaws. Mobs notice you one by one, but a shot into the ring calls the mobs next to it and wakes Hoarfur: pull them one at a time with the **Lure**; Hoarfur only wakes when it is hit, when half its ring is dead or if you walk right up to it. **While its mobs live it reflects a share of all damage back at you (60% with a full ring, falling in equal steps as they die, zero with the ring gone)**, shown as a blue shield around it and "Reflect N%" on its nameplate: clear the ring, then kill the boss. Each camp has a tier (1–3 by distance and outpost proximity) and a seeded armor signature (one family and two favoured pieces, shown on the map marker tooltip). Mobs have a 35% chance to drop Tier 1–2 items; Hoarfur always drops two items (Tier 1–2 and Tier 2–3) plus a 50% chance at Tier 3–4 that rises with consecutive clears by the same team. Camps are marked on the minimap and fill again after 4 minutes. You can't snipe them from beyond their reach: shoot a nest or camp from past its leash and the pack comes after you until you stop hitting it for a few seconds, die, or get far enough away. |
| **Lanes** | The map is a lane network, not open ground. Each base sits in a **keep**, a sunken bowl ringed by cliffs that only two **gates** open. From the gates four lanes (two per side) wind through the highland, which nobody can climb, and merge at **The Confluence**, the open point of interest in the middle of the map. Side pockets off each lane hold the wells, outposts and brood camps. The layout is procedural (by the map seed) but always mirrored, so both sides get the same map. Every route to a stronghold runs through its gates, so walls and turrets at the gates decide how a base holds. |
| **Control Fields** | Lane maps have 5 fields: one in a clearing on each lane and the centre field in The Confluence (open maps, used by some tests and tools, have 3 or 5 on level ground between the bases). Each has a **Control Tower** (indestructible; its beam shows the owner's colour, white while nobody holds it), a 20 m capture zone and 3 building pads, and a type (Flux, Forward, Salvage, Hive or Uplink). A field changes hands only in a **window**: at 3:00 every field opens for 90 s (announced from 1:30), then one field opens every 3 minutes for 90 s, announced 30 s ahead. In an open window the soldiers standing in the zone capture it: 1 soldier 40 s, 2 soldiers 28 s, 3 or more 22 s. If both teams stand in the zone it is contested and the bar freezes; the holder alone in the zone undoes the bar; a contested window stays open up to 30 s past its end; a field can flip more than once in a window. Capturers get 120 credits each. The HUD shows the window list in the top left (what opens when, who holds what; each field has its own icon and tower shape), announcement banners at the top centre (window opening soon, open, captured, lost, contested, with a sound for each), a capture bar while you stand in an open zone, and hexagon markers with the type icon on the minimap (dashed ring = announced, pulsing = open); a tower glows brighter as its capture bar fills and flashes red while contested. Bots answer windows too: a share of each team's idle bots walks to the zone and holds it, spread out. **Outposts:** the commander of the team that holds a field builds on its 3 pads (click near a pad and the building snaps onto it): Sentry Turret, Bastion Cannon, Barrier Wall, Shield Pylon or one Field Relay per field, which is a spawn point and a redeploy target; when the field changes hands the old holder's outpost collapses and the attackers collect credits. **Bonuses** while you hold a field: Flux +1.2 flux/s, Forward respawn -2 s (relays there build in 5 s), Salvage +15% kill-drop chance and a cache at the capture, Hive +40% alien XP, Uplink: enemies within 50 m of your fields are visible and power cooldowns -15%; the 3rd, 4th and 5th field count for less (80, 60, 50%); holding most fields gives the commander one more perk card. Both strongholds have a **Bulwark** (-30% damage taken) that halves while the enemy holds most fields and is gone while it holds all of them. Held fields earn dominance (1 per field per 10 s); every 30 points a supply cache drops on one of your fields, and taking a field from the team that is ahead pays a bounty. The field list shows your bonuses, both Bulwarks and dominance. |
| **Personal perks** | Every soldier levels up during the match (20 levels; XP from kills, assists, structure damage, healing, repairs, revives and alien kills; +30% while below your team's average level). Each level offers **3 cards**: one for your profession's role (tank, healer, support, damage, pet), one that builds on the tags you already own, and a wild one that may be a **keystone** (bends a rule at a cost: at most 3). Take one; picks wait until you open the picker with **K** or the XP strip under your health (keys **1/2/3** pick, **R** rerolls; one reroll every 5 levels), and the picker opens by itself on the respawn screen. Cards stack passives, unlock perk actions (Charge Placement, Called Shot, Triage Field, Taunt ...), or add effects such as a kill-streak buff, a shield, an aura for nearby allies, or a stronger pet. Nothing carries over to the next match. |
| **Alien escalation** | The Vey grow bolder: the threat level rises from 1 to 8 (a step every 3 minutes, shown under the clock). From threat 5 alien raids hit whichever team is ahead, and at threat 7 the Hive Surge makes structures take escalating damage, so every match ends. |
| **Aliens** | Nests of the Vey sit around the map: two weak ones near each base, a pair on the flanks and the lair in the centre, where the Hive Tyrant wakes at threat 4. Aliens attack both teams; a cleared nest regrows after 3 minutes. Home and flank packs notice you only up close (about 20-30 m) and a hit or lured member calls only the mates within 12 m of it, but walking into a nest or hitting its Broodmother wakes the whole pack. Nest kills are the team's alien XP source (boosted, flank nests most) and drop little loot (flank nests the better tiers); camp kills give no alien XP. |
| **Lure** | Every soldier has the **Lure** action from the start (on the action bar, in the action book under basic actions). Aim at one camp mob or one home or flank nest creature within 45 m that you can see and use it: that one creature comes for you alone for 9 seconds, so you can fight it away from the others (10 s cooldown; refused while a creature you lured is alive within 25 m of you). It does nothing to camp bosses, Broodmothers, the centre lair, soldiers or structures, and tells you why. Sometimes (1 in 4) a creature standing right next to it notices too. If you die or run more than about 70 m from its spot, it goes home. Shooting into a camp ring instead brings the ring mates near it and wakes the Warden, and a camp creature walking home cannot be hurt. |

### Structures (Aurex / Unbound names)

| Structure | Cost | Needs | Does |
|---|---|---|---|
| Flux Extractor / Flux Rig | 120 | a flux well | +flux income (1.0/s) |
| Armory / Gunworks | 200 | | Carbine and Scattergun (Deadeye), Frag Grenades, your race's second unit |
| Nanotech Lab / Nano Den | 240 | | Nano Mender (Lifewright and Dronewright: heal allies, repair structures), Rail Lance (Deadeye), Recall Beacon |
| Siege Foundry / Wrecking Yard | 300 | Armory | Breach Ram, Bastion Cannons |
| Field Relay / Rally Totem | 150 | | Territory + forward spawn (max 3) |
| Sentry Turret / Scrap Sentry | 90 | | Fast short-range turret |
| Bastion Cannon / Hellmouth | 220 | Siege Foundry | Long-range explosive turret |
| Barrier Wall / Barricade | 30 | | 10 m wall section; blocks movement and shots |
| Shield Pylon / Ward Pylon | 160 | Nanotech Lab | Halves damage to friendly structures nearby |
| Ore Depot / Scrap Cache | 80 | an ore seam within 32 m | Forward drop-off for ore (max 3, key **0**); needs no territory |

Armory and Nanotech Lab together unlock the **Rail Lance** and every race's **top unit**. Commander powers: **Orbital Lance / Skyfall Barrage**
(delayed bombardment, 350 flux) and **Nano Surge / Patch Wave** (heals soldiers and repairs structures, 200 flux).

### AI

Bots pick a style (rifleman, breacher, marksman, sapper, medic), path with flow fields that route around (or through)
enemy defences, defend when the base is raided and attack in waves. The AI commander follows a build order, grabs
wells, rings the base with turrets, walls and pylons, uses powers, and switches to defence when under attack. On lane maps it walls its gates, and its soldiers
bring Breach Rams to break the enemy's gate walls on the way to the stronghold.

## Controls

**Soldier looks:** every race has its own build on a shared soldier body (Terran baseline, Graven heavy and wide, Lumen tall with glowing suit lines, Kestrel long-legged and light), in Aurex or Unbound colours; bodies, skins, hair and helms vary per player. The race picker previews both factions and lets you choose your body (male or female) and helm (open or closed); for now only you see that choice, others see a look picked from your id. `?oldchar` in the URL brings back the old models. The Body and Helm you pick in the race picker are what other players see too ('auto' keeps the per-player random look).

**Running look (undecided, for the owner):** two looks, Sprinter (true to the game speeds, both feet leave the ground) and Runner (feet stay down longer, a little foot slide). Set it under Controls > Movement options > Running look (saved as `starfall.gait`; Sprinter by default).

**Moving the HUD windows:** the combat log, team window, Control Fields list, chat and kill feed can be moved (soldier and commander view). Drag a window by its title bar (the dotted grip; the chat and kill feed have a small tab on top); it snaps flush (a 4 px gap) to the edges of other windows, aligns with their tops, bottoms, lefts and rights, and snaps to the screen and column edges. A faint line and outline show what it will snap to. **Hold Alt** while dragging to turn snapping off; **Esc** cancels a drag. A window stays on screen and clear of the action bar and vitals row, and never lands on top of another window. Double-click a title bar to fold the window (the log also has a fold button); the log and chat have a resize corner. Positions are saved in your browser per screen type (desktop, phone landscape, phone portrait) and follow the screen edges when the window is resized. **Controls (F10) > HUD windows > Reset layout** puts everything back. On touch screens windows only move after **Unlock layout** in the same place (it locks again after 45 s idle).

**First run:** a small tips card walks you through the soldier controls (6 steps) or the commander's (4 steps) once; it never
blocks play, and **Skip tips** ends it. The same text is under **How to play** on the menu and in the key-binding screen
(**F10** or the Keys button), which also has **Show tips again** to replay it. The menu shows the game version (Release 0).

**Soldier** (tab-target combat; no aiming; every key below is remappable in the key-binding screen, **F10** or the
Keys button, and saved for your callsign):

- **Mouse:** the cursor is free. **Hold the right button** to mouse-look: the cursor hides and the camera and character
  turn together, and **A/D strafe** while it is held. **Hold the left button** to orbit the camera around your
  character without turning them. **Both buttons** run forward. **Wheel** zooms from first person (fully in) to a far
  third-person view; the camera pulls in when a wall is behind you. **Left click** a soldier, alien or building to
  aim at it; **double-click** it to engage it; clicking empty ground clears your aim.
- **Move:** W/S forward and back (back is slower) · **A/D turn in place** · **Z/C strafe** · Space jump · **Shift**
  sprints while held (two gears: a free jog, and a faster sprint that drains the **stamina bar** under your health bar; it
  refills after a second of not sprinting, and a sprint cannot start below 15%; the key-bindings screen has a Hold/Toggle setting) · **combat face assist** (key-bindings screen, on by default): in combat your view eases toward your fighting target about once a second, never while you hold the right mouse button to look around, turn with the keys, or are moving (it only works while you stand still) · **Y** autorun (any move key stops it) · **H** resets the camera.
- **Sound:** all sound is synthesized in your browser (no downloads). The key-bindings screen has **Master**, **Effects** and **Ambient** volume sliders and a **Mute** box, remembered in your browser. Audio starts after your first click or key press (browser rule). World sounds fade and pan with distance, and Low graphics keeps fewer simultaneous sounds.
- **Two targets: your aim and your fight.** The **aim** is what Tab, clicks and the target frame select (white corner
  brackets); actions act on it. The **fighting target** is what your weapon auto-attacks (a red ring and an "Engaged"
  tag); only Q, a double-click or Chain combat change it, never Tab. With no aim of your own the aim follows your fight;
  once you Tab or click, your aim stays until its target dies or you clear it. When the two differ, the target frame shows
  your aim with your fight as a small "Engaged" line beneath.
- **Health bars and the team window:** a thin **health bar floats over every character you can see**: soldiers (friends blue, enemies red, you green in third person), pets, hired hands and Vey (amber); enemies and Vey also show their name up close. It fades out past a distance, dimmer while the character is unhurt, and turns yellow then red as hp drops. The **aim** and the **fighting target** instead get a big **framed plate** with a bobbing chevron, the name and hp numbers: white "Target" for the aim, red pulsing "Engaged" for the fight (the same colours as the minimap marks). A badge on its top right says whether **your equipped weapon reaches it**: green "In range", amber "Out of range" or red "No sight". The key-bindings screen (F10) has a **Display** section: health bars on/off and their distance (Near 30 m, Medium 55 m, Far 90 m), remembered. The **team window** (right edge, under the kill feed; on a phone it starts collapsed, tap its arrow) lists every teammate, people and bots, with profession and race, an hp bar with numbers, "down" for the dead and "?" when no hp has arrived lately. **Click a name to aim that teammate** (then use your heal on it; the usual refusals apply); the aimed and fighting rows are lit. Its header has a sort button (join order or lowest hp first) and a collapse arrow, and the Display section can hide it. **Alt+H** aims the next teammate by lowest hp.
- **Aim:** **Tab** / Shift+Tab nearest enemies in line of sight, closest first, in front or behind · Ctrl+Tab (or ] and [) friendlies · **F1** yourself ·
  **F2-F6** your nearest teammates · **Esc** (or Backspace) clears your aim.
- **Game menu (Esc):** press **Esc** when it has nothing else to do (no panel to close, no aim to clear, no build or ward to cancel; in aim mode the first Esc releases the mouse) to open the game menu: **Resume**, **Settings and controls** (the F10 screen; closing it returns to the menu), **How to play**, **Report a bug or idea** and **Leave match** (click twice) back to the title screen. Solo pauses the battle while the menu or its settings are open; online the battle goes on. Esc or Resume closes it.
- **Exploration (fog of war):** the minimap and the commander's map start with only your base area visible; camps, nests, Control Fields, outposts, ore seams, wells and the enemy base appear as marks once someone on your team (or a Scout Beacon) has seen them, then stay as dimmed remembered marks without live state; moving dots, who holds a field and what a camp or nest is doing show only while a teammate or beacon is close. The ground your team has seen is lighter than the unexplored shade. Solo against the AI plays by the same rules, and so does the AI.
- **Minimap:** you are the big cyan arrow with a white halo (it pulses for a moment when you deploy), and the cone in front of it is your field of view, turning with the camera. Teammates are pale dots, enemies red dots, camps diamonds, structures squares. **M** (or the small Fix/Turn button on the map) switches between a fixed map with your base at the bottom and a map that turns so you always face up; **O** (or the 1x button) steps the zoom 1x, 1.8x, 3x. Both are remembered, remappable in the key screen, and a white arrow on the rim points home when your base is off the map.
- **Team commands:** the **` key** (backquote, under the left pinky so the mouse hand stays put; remappable): **tap it** and, in combat, it orders the team to attack your fighting target, otherwise it calls a **rally where you stand**; **hold it** to open the command list (below). The scoreboard is **Tab** for the commander and **hold ;** for soldiers (Tab is targeting) to open the command list beside the crosshair (Attack, Defend, Rally, Retreat, Hold, Follow me, Need help, Clear camp, Clear nest, Focus on key 0); press its digit **1-9** (or hover and let go of the key) to send it. Attack and Defend use what you have aimed at (an enemy or a structure), the point commands (Rally, Retreat, Clear camp, Clear nest) use **your own position**, where you stand when you open the menu. Typed in chat: **/attack /defend /rally /retreat /hold /follow /need /focus** (also /camp, /nest, /mark) do the same. Hold the command key and **click the minimap** to ping a Rally there (right-click: Attack). The team's active command shows as a coloured marker in the world (with the name of whoever gave it) and on the minimap, a line in the log and a short toast; bots obey most of the time and say why when they can't. The commander (and only they) sets who may command and appoints up to two **field commanders** from the Commands chip above the chat; a ◆ marks field commanders on name plates and the scoreboard. **Alt+Q** marks your target for team focus (the commander hovers or clicks an enemy, or uses the Mark enemy button) (a chevron and ring that follow it, up to 3 per team, 20 s; press again to clear); bots prefer the marked enemy, and a Kestrel Deadeye with chain combat on switches to it automatically. The chat bar also has a bot-chat filter: all, orders only, or bots off (remembered).
- **Fight:** **Q** is the one combat key. Out of combat it engages your aim, or with no aim the closest enemy in sight;
  in combat with a different target aimed it switches your fight to the aim and keeps fighting; otherwise it leaves
  combat. Engaging works at any distance: your weapon attacks by itself while the target is in range and sight (hits
  are rolls, so movement, cover and size matter) and waits otherwise. Two **combat buttons** sit beside the action bar,
  always visible (click or tap them, or use the keys): **Combat** (**Q**) shows Idle or the name of your fighting
  target, and **Chain** (**U**) is chain combat: when your fighting target dies, you engage the closest enemy in range
  and sight (soldiers, then aliens, then structures) and stay in combat; off, combat ends at the kill (an old
  persistent or auto-target setting turns it on). Both keys are remappable in the key-binding screen. The **action bar** has slots **1-9, R, F, V, B, G**; each holds an
  action (weapon special, program, utility, perk action, reload, grenade, weapon switch) or a usable item. Open the
  **action book (N)** and drag actions onto slots (or click one, then a slot); right-click a slot to clear it. Every action has its own icon; while the action book is open, each slot also shows the action's name above it. Your bar is
  saved per callsign and per profession, so it survives deaths and weapon changes, and it is never reordered: new actions
  only go into slots you have never used. Empty slots start filled with what you have. Hostile actions use your aim, or
  your fighting target when you aim at nothing hostile; healing actions use an aimed friend, else yourself. The target frame shows
  name, faction, health (coloured by threat), distance and whether the target is in range and sight; casts show a bar.
- **Team locker:** at the stronghold services screen (soldiers) or the commander's module panel, a shared locker holds found items: put spare pack items in, take what a teammate left, and the commander can reserve items for a soldier or a profession. Bots use it too. **Alt+L** (remappable) opens and closes the locker sheet.
- **Aim mode** (when the match allows it; match option Combat: player choice, tab-target only or aim only): **Alt+`** (rebindable) or the **Aim** button switches between tab-target and aim mode (2.5 s switch). In aim mode the view is first person, the mouse always looks (Esc releases the mouse, click resumes), **A/D** strafe, and the left mouse button fires or swings the held weapon (hold to repeat at the weapon's rate); hits never miss on a roll and deal +10% damage, head hits crit, and shots reach the weapon's normal range. Abilities and the Nano Mender act on what is under the crosshair. On touch screens aim mode can be switched on but has no touch aiming yet. An **Attack timing bar** below the crosshair (in both tab and aim mode, toggleable in Settings) shows the weapon's attack/swing interval, reload progress with rounds left, and out-of-range/LOS pauses in tab mode. In aim mode the bottom hint line lists the aim-mode controls for your key bindings, and killing a creature shows the same kill marker as killing a soldier. The **Q** combat key and the **Combat** and **Chain** buttons do nothing in aim mode (greyed out), and entering aim mode leaves tab combat.
- **Vault:** the commander builds a Vault (Vault Uplink / Stash Drop, 250 flux, **-** key in the build bar; one per team). A soldier within 5 m of it presses **E** (or **Alt+V**, remappable, which also works where E opens the stronghold services; on a phone tap the prompt) to open its sheet: **Bank** moves one of your pack or equipped items into the Vault after a 4 s channel (stand still; damage, moving or Esc cancels), **Withdraw** takes back an item you banked into a free pack slot. Banked items are safe whatever the result; the Vault holds about 0.6 slots per soldier, shared by the team, and spills its contents around it if destroyed. The commander sees the contents from the **Vault** button in the module panel; the team is alerted when it is attacked.
- **Recall Beacon:** a consumable in the **Extras** of the loadout window (¤ 180, needs the Nanotech Lab; one per life, lost on death; also buyable or sellable back for half at the Stronghold services). Once carried it is an action you can put on any hotbar slot (it fills an empty one by itself): a 6 s channel (shown as a cast bar, with a ring and a light column that nearby enemies can see and hear) that returns you beside your stronghold. It is refused while you are in combat (you have a fighting target, or took or dealt damage in the last 8 s) or stunned, and it is interrupted by any damage (the charge is kept); press the slot again to cancel. One race and profession pairing, the **Lumen Herald**, may use it in combat (a 9 s channel that hits under 12 damage do not interrupt). Bots buy one with spare budget and use it instead of the long walk home.
- **Ore gathering:** up to twelve ore seams lie on the map in mirrored pairs (two safe ones near each base, two on each flank, and a richer pair beside Brood camps or ruins, guarded by Vey). Stand within 5 m of one and press **E** (or click the prompt) to gather for 4 s; moving or being hit stops it. You carry up to 100 ore; while full you are 15% slower and cannot sprint. Walk the ore to your own stronghold or one of your team's finished **Ore Depots**: it pays your team's flux at once. A killed carrier drops the ore where they fall and anyone, the enemy too, can pick it up and deliver it. Seams regrow slowly. Bots gather when their team is poor (every team has at least two who will), carry it to the nearest drop-off, and once a Brood camp is cleared a gatherer may take its rich seam with one or two escorts. **Economy balance:** the stronghold earns 1.2 flux/s and an extractor 1.0/s and a team starts with 560 flux, so gathered ore is about half of a team's income; Terran soldiers gather faster (3.2 s).
- **Hired workers (commander):** press **B** or the **Hire Hauler** button in the build bar to hire a Hauler at your stronghold (90 flux, up to 6, 150 health, no upkeep). Haulers work by themselves: they walk to the nearest safe ore seam on your side, gather, carry the ore home and pay your flux, and keep doing it. **Click a worker** (shift adds, or use the panel on the right; **V** selects all) and **right-click** to order it: a seam to gather there (even a guarded one), one of your soldiers to follow, the ground to go and hold. **G** puts them back on auto, **T** sends them home to deliver, **H** holds them still, **F** follows the soldier under the cursor. They run to the stronghold when hit, but enemy soldiers and the Vey can kill them (a killed worker drops its ore); an enemy sees them only inside its vision. A loaded worker walks to the nearest drop-off (stronghold or depot). The AI commander hires three (one more while it is poor and one per depot, up to five), replaces lost ones, moves a gatherer off a seam the enemy contests and puts depots beside its far seams.
- **Construction sites:** a structure the commander places is now a **construction site**: its flux is spent at once, but it only advances while builders work on it. A match starts with an extractor and a sentry already standing; everything after that needs builders. **Hired workers build** (one worker takes the structure's build time, two are about twice as fast, the fourth and later add less) and **repair** damaged structures (repairs cost 1 flux per 50 hp): an idle worker helps the nearest own site by itself and repairs badly damaged structures; the commander can also click **Send workers** (or **Repair**) in the selection box, or select workers and **right-click** a site or a damaged structure. **Soldiers can help:** stand next to your team's unfinished structure and **hold E** to build at half a worker's speed (moving or being hit stops it; the build prompt shows beside the site); a Nano Mender beam on a site counts the same way. An unfinished site claims no territory until it is done. A site nobody is building shows **Needs a builder** (orange) over it and a progress bar; select it and press **Del** (or click **Cancel site**) to cancel it for a 50% refund. Idle bots with the knack for it (sappers, supports) pitch in on a site that has been left without a worker. The AI commander hires workers first, queues builds only while it has builders, and re-hires lost workers.
- **Redeploy:** standing next to your stronghold or a finished Field Relay, press **Alt+E** (or **E** at a relay) to move to another of your team's spawn points after a 4 s channel (¤ 25, 20 s cooldown; not in combat; damage or moving cancels it). You keep your gear. The Redeploy sheet shows the same map as the deploy screen: click a spawn point on it (or hover or pick one in the list) to select where you will arrive, then press **Redeploy to ...**.
- **Other keys:** **E** interacts (pick up loot, open crates, open **Stronghold services** next to your own stronghold: a safe loadout and gear screen where you can't be hurt or attack; later the Vault and reviving) · **I** gear · **K**
  personal perk picker (**1/2/3** pick a card, **R** rerolls) · **L** combat log (damage numbers also float over targets) · ` (backquote) scores · Enter chat
  (T team chat).

While dead, pick a loadout and a spawn point, or take the empty commander seat; press **Deploy** (or Space) when you're
ready. If you pick nothing you get a sensible default for your profession (the **Aegis** fields the best unit it can pay for; a **Deadeye** buys a gun first, everyone else the best unit they can pay for); your own pick is remembered per profession
and used again at every respawn while the team and your credits allow it. You can deploy once the respawn wait is over, and pressing it earlier queues the deploy.

Pointing at (or tapping) a **Deploy at** option shows where it is: a round map on the sheet and the minimap both mark the spawn
point with a gold ring and its name, and the sheet's map pans to it; you can also click a spawn point on that map. The marker
goes away once you deploy. Every weapon card lists its **special attacks**; hover a card (or tap its **i** button on a phone) to
read what each does: effect, cost, cooldown, cast time, range and what your race and profession change. The deploy sheet and
the Stronghold services screen split the loadout into three tabs, **Unit**, **Primary weapon** and **Extras** (each tab names what you
picked), so they fit the screen without scrolling; the deploy map sits beside them. The menu likewise has **Character**,
**Profession** and **Match & options** tabs, and the gear window **Weapons & abilities** and **Commander modules** (hold a
dragged item over a tab to open it); arrow keys move between tabs.

**Gear:** I opens your gear (equipment, pack, commander modules): click to equip or unequip, drag between slots,
right-click to drop. Tier 1 and 2 gear can be changed anywhere; tier 3 to 5 gear only at your stronghold, a Field Relay or one of your outposts, or while dead. E picks up the item shown next
to a loot crate (X cycles through a crate with several). Programs and utilities are used from the action bar (they
appear in the action book once equipped). Commanders fit modules in the panel top-left. Loot drops from kills and from
supply crates in the middle of the map; dying drops ONE item you found (a random mid-rated one, never your best or worst) in a backpack anyone can loot. Found items
become attuned (a lock on the item, with a ring that fills while you carry it) after 2 minutes (tier 1) to 10 minutes (tier 5)
of staying alive with them, and attuned items never drop. Gear you brought stays with you.

**Commander:** W/S or screen edges pan · A/D (or the left/right arrows) turn the camera, like the soldier · Z/C strafe (as for the soldier) · wheel zoom · 1–9 and 0 (the Ore Depot) pick a building, R rotate it, click to place
(Shift keeps placing) · right-click to order the team to attack, defend or move there · Q/X powers · E clear order ·
Space back to base · click a building to inspect or demolish it · "Leave the chair" to fight.

**Duel Yard (solo prototype):** a one-on-one blade duel against a bot, built to practise swinging and guarding with any unit. Open it from the title screen
or with `/?duel=1` to `/?duel=5` (the bot's level). **Left mouse** swings after a short windup, **right mouse** guards: raise it just before the
blow lands to stagger the attacker, then strike. A guard drains stamina and is beaten by a guard break (**E**), which any quick hit
interrupts. **F** lunges, **Shift** sprints, the wheel zooms out. **U** changes your unit, **I** the
bot's unit and **J** the bot's level. **K** picks the profession whose extra moves you fight with and **L** the bot's (with **Shift**: the rank I to III); **Q** and **R** are
those moves (for a Deadeye: gun or blade, and reload). **O** sets how far apart a round starts (5, 12, 20 or 40 m).

**Sandbox Armory (solo):** on the title screen, open **Armory** to practise with any gear. Pick a gear budget
(Fresh 0 · Skirmish 8 · Veteran 24 · Unlimited), then fill your soldier slots (6 armor pieces, 3 implant sockets, two weapon mods, a
program, a utility) and your four commander module slots with any item at any tier, choosing its traits and their rolls.
Soldier gear and modules each get the full budget. Presets fill everything in one click. The loadout is remembered and
used when you press **Solo vs AI**; it is never used online and nothing from a solo match carries over.

**Graphics:** the title screen has a Low / Medium / High selector, chosen automatically on first run and saved once
you pick one; everything applies at once except anti-aliasing, which needs a reload. F3 shows frame rate and frame time.

## Factions and cities

The factions' look comes from their capitals, Aurex Prime and Cinderhold. Their asset kits now also build each side's base structures (gold-and-white spires for the Aurex Consortium, salvage and containers for the Unbound). The capitals can still be browsed in `/gallery.html`.

| | **Aurex Prime** | **Cinderhold** |
|---|---|---|
| Faction | Aurex Consortium: the megacorp that holds the K-7 charter | The Unbound: colonists who walked out on it |
| Look | White panels, blue glass, gold trim, cyan light; strict grid inside an octagonal wall | Rust, salvage, shipping containers, tarps, firelight and string lights, grown organically inside a scrap barricade |
| Centrepiece | The Aurex Core HQ tower with a halo crown, a reflecting-pool plaza and holo-emblems | The Wreck: a crashed Aurex ore hauler turned town hall, with a bonfire market in front |
| Assets | Spire towers (3 crowns), hab blocks, landing pads + shuttles, gates with scanners, wall, skybridges, holo billboards, patrol drones, pylons, lamps, planters | Container homes, scrap shacks, market stalls, watchtowers with searchlights, wind turbines, barricades, salvage dishes, bonfires, burn barrels, banners, murals, string lights |

## Combat pace

Fights are deliberately slow (B.3): a duel between two equal soldiers with the starting Pulse Pistol takes about 25 s, so
where you stand matters more than how fast you react. Get behind something (a soldier partly hidden by a wall or barricade is
much harder to hit), keep only one enemy in sight at a time, time your actions (a 1.5 s global cooldown between them) and
heals, and focus the weakest foe. A soldier that several enemy soldiers are attacking at once is harder to hit for each
attacker beyond the first, so a skilled player can beat two careless ones; numbers still win when both sides play alike.

## Melee and ranged

- **Ranged weapons cannot fire while you move.** Start moving and your auto-attack waits (nothing is spent or lost); once you
  have stood still for a moment it fires again. The target frame says **Settling… (moving)** while it waits. The wait is
  about 0.9 s and differs by weapon: the Pulse Pistol (0.5 s) and Scattergun are quicker, the Rail Lance and Siege Launcher take 1.5 s.
  Spitters, bots and weapon specials follow the same rule; the Nano Mender, grenades, turrets and the Wisp Drone (it hovers) do not.
- **Every race fields three units**, and the unit decides your melee weapon. You choose one each time you deploy, on the **Unit** tab;
  it is lost when you die. Melee weapons are not sold on their own. A gun is a separate purchase, for the Deadeye only.

  | Unit | Needs | Price per deploy | Plays |
  |---|---|---|---|
  | First: Picket, Hewer, Glint, Darter | nothing | free | **Quick:** by far the fastest swing, the fastest guard, the weakest blow; full speed |
  | Second: Shieldhand, Bulwarker, Lattice Guard, Talonguard | Armory | ¤ 150 | **Steady:** the best guard; a well-timed guard makes your next swing hit 30% harder; +60 health |
  | Top: Groundbreaker, Deepcrusher, Null Bearer, Skyfaller | Armory + Nanotech Lab | ¤ 350 | **Crushing:** slow, wide, very hard swings that hit up to three and push through a guard; slow to guard, 10% slower on foot; +130 health |

- **Swinging and guarding.** A swing has a visible windup, then hits whoever is in front of you within about 3.5 m. There is no hit roll, and
  you can move while you swing. **Hold the left mouse button** to keep attacking at your unit's pace (in tab mode, hold it still for a moment;
  dragging still turns the camera). Hold **right mouse** in aim mode, or **J** in either mode, to **guard**: raise it just before the blow lands and the attacker
  staggers. That gives the first unit time for two swings and the second for one; the top unit's block only stops the blow. A guard held too long only softens the blow, it covers only your front, and it drains stamina. It also softens creature bites.
- **Lunge** dashes up to 18 m to the target and swings. **Stagger** is a slow blow that breaks a raised guard (and briefly stuns a
  creature; the Hive Tyrant shrugs it off); any hit during its windup stops it.
- **Breach Ram** (Siege Foundry): a heavy two-handed melee siege weapon. It does little to soldiers but tears through
  structures, faster than the Siege Launcher a Dronewright's drone carries at rank III. Holding it adds a third action, **Breaching Blow**:
  a charged strike that only works on a structure and hits it for a large share of extra damage, then needs a long cooldown.
  It is the tool for breaking walls and turrets at a gate. Bots pick it up when their team is pushing a base and go for walls.
- **Professions:** the Aegis (tank) does extra damage and is more accurate with melee weapons; the Deadeye is more accurate with
  ranged weapons and is ready to fire sooner after stopping.

## Professions

**Extra combat.** Everybody starts with the blade alone. As the match goes on, each profession opens three ranks of a second way to fight: rank I at
personal level 3 with an Armory, II at level 8 with a Nanotech Lab, III at level 11. They last for the rest of the match. The moves sit on the action
bar and cost **charge**, which you only get by fighting hand to hand: landed swings, timed guards, creatures killed with the blade.

| Profession | I | II | III |
|---|---|---|---|
| Aegis | Shockwave: a slam that staggers through a guard (jump it) | Chain: drags a foe to you | Bastion: your guard covers allies behind you and throws damage back |
| Lifewright | Envenom: your hits poison | Lethargy: a cloud that slows swings | Contagion: poison spreads and heals you |
| Herald | Standard: a banner that quickens your side | Hold: roots an enemy | Compel: a weakened creature fights for you |
| Ravager | Vault: leap behind a foe | Veil: 4 s nearly unseen | Bloodletting: hits from behind hurt more and heal |
| Deadeye | The only guns: Pulse Pistol, Carbine, Scattergun | Rail Lance | Dead Rest: stand still 2 s for a sure critical shot |
| Beastcaller | Call Beast | Pounce: the beast pins its prey | Great Ridgeback, with a Shrieker that keeps guards down |
| Dronewright | Wisp Drone | Tripwire: a mine | Siege Rig: the drone fires at structures |

Guns carry three spare magazines, refilled at the stronghold, at relays and at the Vault; each blow you land gives some rounds back. Everyone may buy
grenades and the Breach Ram.

On the menu, soldiers also pick a **profession** (tank, healer, support, damage or summoner; hidden for the Commander seat). It is locked for the match and remembered for next time. Each gives passive bonuses and 2 to 3 signature actions that fill the first perk slots of the action bar (6 to 9) and have their own section in the action book. Your profession shows by your health bar; other players' in the target frame and scoreboard.

### Race x profession pairings

Every race and profession pair has an effect, written out in plain numbers. The menu shows it in a **Pairing** panel under the race, with a badge (**Natural fit**, **Specialist** or **Balanced**) and a warning line when the pair is clearly weaker than the field; in a match, click your profession badge by the health bar to see it again. The action bar shows your real cast times, cooldowns and ranges. Generated from `shared/game/synergies-data.js` by `node tools/pairing-table.mjs --write`.

<!-- pairings:begin (generated by tools/pairing-table.mjs) -->
**Natural fits** (always on, about +10% in the profession's job; marked "Natural fit" in the picker):

| Pairing | Name | Effects |
|---|---|---|
| Graven Aegis | Immovable | No size penalty (+2.5 DEF, Graven Aegis are not easier to hit). Iron Stance costs no speed. Second Wind heals 34.5% of max hp (30% base). |
| Lumen Lifewright | Wired Healer | Mending Touch heals 50% more and its cooldown is 18 s (20 s base). Renewal ticks 25% stronger. |
| Lumen Beastcaller | Link | Your Ridgeback regenerates 6 hp/s like you and bites 20% harder. Call Beast casts 1.2 s (1.5 s base). |
| Lumen Dronewright | Link | Your Wisp Drone regenerates 6 hp/s like you, has 142 hp (95 base), shoots 30% harder and mends 50% more (9 hp per tick). Deploy Drone casts 1.2 s (1.5 s base). |
| Kestrel Ravager | Quick Kill | +12% damage to soldiers, +5% crit. Frenzy gives +20% speed (+10% base) and no extra damage taken (+10% base). Rend reaches 40 m (35 m base). |
| Kestrel Deadeye | Skirmisher | Ranged weapons ready 30% sooner after you stop (on top of the Deadeye 40%). +10% attack rating, +4% crit. Spotter: with chain combat on, you switch to a team focus mark in range and sight. |

**Specialists** (one signature trick and at most one small cost; not better or worse, strong when you play to the trick; marked "Specialist"). A pairing that is clearly weaker than the field carries a warning in the picker:

| Pairing | Name | Effects |
|---|---|---|
| Graven Lifewright | Steadfast | Resurrection is not broken by damage, only by moving or stun. Mending Touch cooldown 21 s (20 s base). |
| Graven Herald | Great Banner | Battle Chant reaches 30 m (20 m base). Battle Chant cooldown 50 s (45 s base). |
| Graven Ravager | Rage | Frenzy adds up to +22% damage dealt as your hp falls (full at 0 hp, none at full hp). Frenzy: 21% more damage taken (10% base). |
| Graven Deadeye | Entrenched | Attack rating +2% per second standing still, up to +5%; -15% while moving. |
| Graven Beastcaller | Heavy Handler | Your Ridgeback hits 15% harder. Call Beast cooldown 36 s (30 s base). |
| Graven Dronewright | Hardened Frame | Your Wisp Drone has 142 hp (95 base). |
| Lumen Aegis | Nano Plate | Regeneration 8.1 hp/s (6 base). While Iron Stance lasts it doubles (16.2 hp/s) and you take 40% less damage (35% base). |
| Lumen Herald | Long Chant | Battle Chant lasts 21 s (15 s base). Beacon: the Recall Beacon works in combat (9 s channel instead of 6 s; hits under 12 hp do not break it). |
| Lumen Ravager | Overclock | Profession cooldowns 20% shorter when you use them at 90% hp or more. |
| Lumen Deadeye | Overclock | Profession cooldowns 20% shorter when you use them at 90% hp or more. |
| Kestrel Aegis | Kiting Tank | Iron Stance costs no speed. -20 hp. **Warning:** Thin tank: 170 hp against 215 for a Terran Aegis (135 base race hp). Iron Stance costs no speed. |
| Kestrel Lifewright | Quickhands | Mending Touch cast 0.7 s (1.2 s base) and cooldown 14 s (20 s base), and it works while you move. Renewal ticks every 1.1 s (1.5 s base). Every heal is 20% smaller. |
| Kestrel Herald | Pathfinder | Fleetfoot reaches 21 m (15 m base) and lasts 8 s (6 s base). Battle Chant lasts 18 s (15 s base). |
| Kestrel Beastcaller | Packrunner | Your Ridgeback runs 12% faster (11.8 m/s) and bites 20% harder. |
| Kestrel Dronewright | Swift Wisp | Your Wisp Drone flies 12% faster (13.4 m/s), has 114 hp (95 base) and shoots 20% harder. |

**Terran** pairs with every profession and is always "Balanced": Profession cooldowns 5% shorter; Gather Ore takes 3.2 s (4 s base). No trick, no cost.
<!-- pairings:end -->

## Races

Pick a race on the menu. Each has its own model, gait, movement profile, health and hitbox size:

| Race | Focus | Look | Movement and combat |
|---|---|---|---|
| Terran | Balanced | Baseline human colonist in a uniform | Baseline, 160 hp |
| Graven | Strength | Heavily muscled gene-forged giant (~2.6 m) in plate armour over a bodysuit | −8% speed, −12% jump, heavy rolling walk, 225 hp, big target |
| Lumen | Intelligence | Tall, gaunt researcher with an enlarged cranium, in a long robe | −3% speed, slow fall, 145 hp, fast regeneration |
| Kestrel | Agility | Lean, long-legged athletic scout in a bodysuit | +12% speed, +25% jump, quick sprint, 135 hp, small target |

Each race has a male and a female body. The anatomy comes from MakeHuman (CC0); the undersuit, all armour and the weapons
are modelled by code in this repository. See [tools/characters/README.md](tools/characters/README.md) for how to rebuild or
change the soldiers and `tools/weapons/` for the weapons.

Open `/models.html` to see all four side by side (buttons for idle/walk/run/jump; `?focus=graven&dist=4.5` for a close-up).

## How it works

```
shared/    terrain.js   Seeded noise → height, biome and colour; flattens bases and wells (options.flats)
           collision.js Solids (boxes with sloped tops, cylinders), spatial grid, sliding/stepping, raycasts
           races.js     Race stats: speed/jump/gravity, health, regeneration, size
           game/data.js Every rule number: match, teams, structures, powers, weapons, projectiles
           game/map.js  Seeded battle map: base positions and mirrored flux wells
           game/rules.js Tech, territory and placement checks (commander ghost and server agree)
           game/match.js The authoritative match: players, bots, combat, structures, economy, snapshots
           game/physics.js, arsenal.js, ray.js  Movement, weapons and hit tests shared by client and server
           game/nav.js, bots.js, commander.js   Flow-field navigation, soldier bots, AI commander
           game/systems/ Pluggable mechanics hooked into the match (escalation today; items, aliens, fields next)
server/    index.js     HTTP + WebSocket server; lobby.js holds the Matches (a default public one that restarts after each game, plus created ones)
client/    src/main.js  Menu, solo/online start
           src/net.js   WebSocket connection, or the in-page Match for solo play
           src/game.js  Scene, message handling, interpolation of other players, input
           src/fps.js, viewmodel.js  Soldier view: prediction, firing, held weapon
           src/commander.js  Top-down camera, building placement, orders, powers
           src/structures.js Aurex and Unbound building models (built with the city kit)
           src/systems/  Client halves of match systems
           src/hud.js, effects.js, sfx.js  HUD, minimap, shop, scoreboard; tracers/explosions; synthesized sound
           src/world.js, sky.js, character.js, humanmodel.js, racepicker.js, cities/  Terrain, sky, characters, asset kit
           src/gallery.js, models.js  Asset gallery and model viewer pages
tests/     Unit tests (node --test)
tools/     sim.mjs, smoke.mjs  Headless AI match and browser smoke test; gate.mjs, check-quick.mjs, run-tests.mjs  merge gate tooling (docs/GATES.md)
           characters/  Blender + MPFB script that generates client/public/models/*.glb
```

- **One simulation, two hosts.** `Match` never touches the network: it takes messages and calls `send` for each client. The server wraps it in WebSockets; solo play runs the same object in the page, so bots, rules and balance are identical.
- **Bases and wells flatten the terrain.** `Terrain.heightAt` eases the ground to each flat's height, so server checks, bot navigation and what players see all agree.
- **Assets are functions** that draw into a `Builder` in local space (`b.at(x, y, z, rotY, () => watchtower(b))`). Static geometry is merged per material, so a whole city costs a couple of hundred draw calls; moving parts (rotors, holograms, drones, flames, cloth) are separate objects with an animate callback.
- **Collision.** Each asset declares invisible solids next to its visuals (`b.solid(w, h, d, …)`, `b.solidCyl(r, h, …)`, `b.ramp(…)` for walkable slopes). The player is an upright cylinder sized from their race's model (Graven and Lumen are wider and taller than Kestrel): anything within a step (0.65 m) of their feet can be walked onto, such as curbs, ramps, stairs, the landing pads and the Wreck's hull; anything taller pushes them out sideways so they slide along walls. Fast movement is split into short substeps so nothing can be skipped through, and the camera is pulled in so it never ends up inside a building. Tick **Show solids** in the gallery (or open `gallery.html?solids`) to see them in red.

- **The world is never sent over the network.** The server sends one seed. Client and server run the same deterministic `Terrain` code, so every player sees identical hills, crystals and landmarks; the battle map (bases, wells) is derived from the same seed. The server uses the same heights to check movement.
- **Three biomes** blend into each other: Rust Wastes (dunes, rock spires), Verdigris Flats (stepped mesas, glowing crystals) and Shardspine Highlands (ridged mountains with frosted peaks). There are also low basins of acid sea and rare glowing obelisks to use as landmarks.
- **Networking:** JSON over WebSocket at 20 Hz. Each soldier moves itself for instant response; the server checks every step against speed, terrain and structures and corrects cheats. Hits are decided by the server (hitscan rays against terrain, structure solids and player cylinders; rockets, shells and grenades are simulated identically on both sides). Other players are drawn about 120 ms in the past, blended between snapshots.

## Next steps

The planned next layer (gear that carries over between matches, extraction-style risk, aliens with commander perks, and Control Fields) is designed in [docs/DESIGN.md](docs/DESIGN.md). [docs/ROADMAP.md](docs/ROADMAP.md) splits it into phases and work packages, [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains the code and protocol, and [docs/AGENTS.md](docs/AGENTS.md) is the playbook for building it with parallel agents.


- Lag compensation for hitscan (shots are checked against current, not past, positions)
- More structures (vehicles, a research tree), more maps, area-of-interest filtering for big matches
- Persistence: accounts, stats, unlockable cosmetics
