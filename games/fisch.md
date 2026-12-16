# Fisch

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Explore fishing islands, master a hold-and-release catch minigame and sell catches to upgrade rods.

**core loop:** Choose a fishing spot and bait, charge a cast, attract a bite, keep the control bar on the moving fish, then keep or sell the catch.

**template:** hangout-roleplay

**template status:** exists

**Base template:** hangout-roleplay

**Start instruction:** Start from the hangout-roleplay template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** new:fishing-collection

**template fit notes:** No listed family supplies fishing cast/bite/reel, fish-generation tables and bestiary progression. A new fishing-collection family can borrow exploration from third-person, but its skill loop needs its own template.

## rules

**objective:** Complete the bestiary and pursue valuable/rare catches and equipment; no mandatory final win.

**lose conditions:** Lose a hooked fish when catch progress drains; failed casts/catches do not eliminate you from the social world. Exact current death penalties unknown.

**scoring:** Catches have species, weight and variants; selling earns C$, catching earns XP; bestiary completion and equipment upgrades mark progress.

**round structure:** Persistent exploration with repeated cast–bite–reel attempts; world conditions and special fishing events alter available catches.

### key mechanics

- Hold and release to cast; timing controls cast distance.
- Click the SHAKE prompts while waiting to shorten lure time.
- When a bite starts the minigame, hold click/Space to push the control bar right and release to let it move left.
- Keep the moving fish line inside the control bar to fill catch progress; losing alignment drains progress.
- Rod Control changes control-bar width, Resilience changes fish movement difficulty, and Max Kg limits catchable weight.
- A perfect catch never lets the fish leave the control bar and grants 10 C$ plus 1.5x XP according to the fishing wiki.
- Sell fish for better rods/bait and travel by boat to different islands/abundances.

## players

**min:** 1

**max:** 20

**mode:** mmo

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump; hold/release left click to cast and reel, click SHAKE prompts; Space also moves the reel bar right.

**gamepad:** Exact native binding profile unknown. Adaptation: sticks move/look, trigger hold/release cast/reel and face button SHAKE/interact; focus inventory.

**touch:** Joystick/camera drag for exploration; hold/release fishing action, tap SHAKE prompts, equipment bag and sell prompts.

**movement:** Walk/jump on shores and islands, boats between fishing locations; stationary fishing minigame.

**ai:** Fish target follows a difficulty-dependent moving-bar pattern; shop/quest NPCs provide interactions, not enemy combat.

**world:** Open water linking islands, docks, caves and localized fishing pools with species/environment conditions.

## ui hud

- Cash C$, level and XP
- Rod/equipment bag/bestiary hotbar
- Cast power/distance meter
- SHAKE prompts and bite alert
- Reel control bar, moving fish line and catch-progress meter
- Catch reveal: species, rarity, weight, variant and reward
- Rod/bait stats and inventory
- Merchant sell panel, quests and boat/travel prompts
- Bestiary species/location progress

## ui style

**layout:** Cash C$, level and XP sit in a compact lower-left group; rod, equipment bag and bestiary occupy the bottom hotbar. A narrow cast meter appears beside the avatar, SHAKE prompts jump to different screen positions, and reeling brings a wide horizontal control track plus progress meter across the lower center; catch information briefly overlays the avatar/world.

**typography:** Clean sans serif for compact HUD labels and bold uppercase fishing prompts, white with dark stroke/shadow; Google Font: Roboto.

**palette:**

- #FFFFFF slider, prompts and outlined labels (approximate)
- #252A2D translucent meter tracks/panels (approximate)
- #63BC68 perfect-cast zone and progress (approximate)
- #E7BE5B cash/high-rarity emphasis (approximate)
- #B379D9 rare catch accents (approximate)

**screens:**

- Arrival: island play/tutorial dialogue rather than a match-ready sequence.
- Cast: vertical strength track with a moving white marker and tiny green perfect-release zone.
- Waiting/bite: isolated SHAKE buttons across the world view, then an exclamation alert.
- Reel: large horizontal track, player-controlled white bar, moving fish marker and separate catch-progress fill.
- Catch reveal: held-up fish with species, rarity, weight/variant and XP information; exceptional catches can produce broader announcements.
- Equipment/bestiary: dark item/category panels with rod stats, bait counts and collection/location information.
- Merchant/quest: dialogue choices and selected/all fish selling.
- Failure/death/settings: a failed catch closes the minigame; travel hazards can respawn the avatar; no normal fishing round-clear scoreboard.

**notes:** The changing cast/SHAKE/reel interfaces are its signature rhythm, with calm HUD space between catches. Use original fish illustrations, rods, island art, reveal sounds and branding; colors are approximate and event rods can alter the minigame.

ui sources: https://fisch.wiki/wiki/fishing/, https://beebom.com/all-fish-locations-fisch/, https://fisch.wiki/wiki/stats/

## juice

- Release cast: the line flies outward and the bobber splashes; a short rating from Meh to PERFECT reports release quality.
- Press SHAKE: the isolated prompt disappears/relocates with a small tap cue, shortening the wait.
- Bite: an exclamation appears and a distinct sting announces a hooked fish, sharply interrupting the water ambience.
- Reel on target: the white control region tracks the fish and catch progress fills; reel/line sounds sustain tension.
- Fish escapes control: the marker darts beyond the white region and progress drains, communicating danger without health damage.
- Catch: the fish is pulled up for inspection with species/weight text and a reward sound; rarity controls the prominence.
- Perfect catch: an additional perfect result and bonus XP reward sustained tracking; avoid inventing a fixed freeze duration.
- Lose fish: the meter empties, the catch UI drops away and line/failure feedback ends the attempt.
- Sell: inventory removes sold catches and C$ rises; merchant dialogue supplies the transaction feedback.

**look feel:** Peaceful water and ambient nature interrupted by tense rare-fish catches; discovery and collecting rather than combat.

**session length:** Unknown measured typical session; individual catches repeat throughout open-ended fishing and travel.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent exploration/collection; repeated cast-bite-reel attempts, no mandatory win or fixed rounds. A failed catch ends the attempt without eliminating the player; unknown death penalties stay unspecified.
- **name:** GameState; **role:** Shared session lifecycle and elapsed time; custom environment schedule exposes fishing-event conditions.
- **name:** PlayerState; **role:** Player identity; custom state stores C$, XP, rods/bait, catches and bestiary entries.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route held/released casting, SHAKE clicks, hold-click/Space reel input, interactions and boat possession.

### actors

- **name:** PlayerStart; **role:** Island/dock arrival markers.
- **name:** Interactable; **role:** Fishing spots, fish sales, rods/bait vendors and boat boarding through derived onInteract.
- **name:** TargetPoint; **role:** Fishing water targets, docks and boat spawn destinations.
- **name:** MeshActor; **role:** Rod/float visuals and fixed island/dock collision; does not provide bobber physics.
- **name:** CameraActor; **role:** Fishing-focused view selected during a cast.
- **name:** AmbientSound; **role:** Water/harbor ambience.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk/jump on islands. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person exploration view.
- **name:** audioComponent; **on:** definition.player body; **role:** Cast, bite, reel and sale cues.
- **name:** worldWidget; **on:** Custom bobber actor; **role:** Bite/catch indicators at the fishing location.

### custom

- **what:** Hold/release selects cast distance; SHAKE clicks reduce lure time; hold click/Space moves the bar right, release left; aligned fish line raises progress, misalignment drains it and zero progress loses the catch.; **capability:** timing-input-minigames
- **what:** Cast trajectory, float placement and water contact beyond static rod/float meshes.; **capability:** ball-projectile-physics
- **what:** Environment/event-conditioned species, weight/variant tables; Rod Control changes bar width, Resilience fish motion and Max Kg catch limit.; **capability:** configurable-content-tables
- **what:** Catch XP and equipment upgrades; perfect alignment for the entire catch awards +10 C$ and 1.5x XP.; **capability:** progression-upgrades
- **what:** Fish/rod/bait inventory, weight/variant records and bestiary registration.; **capability:** inventory-ownership
- **what:** Fish sales and rod/bait purchases in C$.; **capability:** currency-transactions
- **what:** Boat steering, boarding/dismount and island travel.; **capability:** vehicle-controllers
- **what:** World conditions and special fishing events select catch tables.; **capability:** world-calendar-scheduling
- **what:** Save bestiary, equipment, fish inventory, C$ and XP.; **capability:** persistent-state
- **what:** Support the 20-player shared session with interest management and synchronized visible actors.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Cash C$, level and XP; Rod/equipment bag/bestiary hotbar; Cast power/distance meter; SHAKE prompts and bite alert; Reel control bar, moving fish line and catch-progress meter; Catch reveal: species, rarity, weight, variant and reward; Rod/bait stats and inventory; Merchant sell panel, quests and boat/travel prompts; Bestiary species/location progress. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places island PlayerStarts, fishing/vendor Interactables, water/dock TargetPoints, fixed meshes, fishing CameraActors and ambience; custom bobber and boat actors spawn at runtime. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders.

**multiplayer needs:** 20-player realtime social movement/boats; fishing inputs resolved per player with server-validated catches and persistent inventory; low-rate event state.

**ip note:** Avoid Fisch title/logo, specific fish artwork, island layouts, rod designs and sounds; use an original fishing world and equipment.

## gsplat fit

**score:** 5

**why:** Photographed lakes, harbors and coastlines are ideal scenery for a mechanically compact fishing interaction.

**adaptation:** Capture a lakeshore/dock network; add rods, bobbers and original fish as dynamic actors and put the precise catch minigame in screen-space HUD.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- PlayerStart
- Interactable
- TargetPoint
- MeshActor
- CameraActor
- AmbientSound
- characterMovement
- cameraArm
- audioComponent
- worldWidget

### missing

- Hold/release selects cast distance; SHAKE clicks reduce lure time; hold click/Space moves the bar right, release left; aligned fish line raises progress, misalignment drains it and zero progress loses the catch.
- Cast trajectory, float placement and water contact beyond static rod/float meshes.
- Environment/event-conditioned species, weight/variant tables; Rod Control changes bar width, Resilience fish motion and Max Kg catch limit.
- Catch XP and equipment upgrades; perfect alignment for the entire catch awards +10 C$ and 1.5x XP.
- Fish/rod/bait inventory, weight/variant records and bestiary registration.
- Fish sales and rod/bait purchases in C$.
- Boat steering, boarding/dismount and island travel.
- World conditions and special fishing events select catch tables.
- Save bestiary, equipment, fish inventory, C$ and XP.
- Support the 20-player shared session with interest management and synchronized visible actors.

## capabilities missing

- agent-behavior
- ball-projectile-physics
- configurable-content-tables
- currency-transactions
- inventory-ownership
- item-interaction-states
- persistent-state
- progression-upgrades
- timing-input-minigames
- vehicle-controllers
- world-calendar-scheduling

**id:** fisch

## aliases

- fisch
- fish roblox
- fisch fishing
- fisch simulator
- pesca fisch
- fishing game like fisch

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 63,584 concurrent players (rank 18); 5,068,605,641 lifetime visits (rank 40) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- fishing
- simulation
- collection
- exploration

### keywords

- cast
- shake
- reel
- control bar
- rods
- bait
- bestiary
- boats

