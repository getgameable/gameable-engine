# Stardew Valley

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A daily-life farming RPG turns crops, livestock, fishing, mining and village relationships into a growing homestead.

**core loop:** Water or harvest a patch, collect animal goods, choose a town or mine trip, sell produce and return home before bedtime.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** Candidate tycoon-sim matches build/earn/reinvest more closely than combat survival. Add day/season simulation, crop lifecycle, energy, social schedules, fishing and optional mine combat; no such candidate is built yet.

## rules

**objective:** Develop a productive farm and complete chosen community, collection and relationship goals; play can continue indefinitely.

**lose conditions:** No overall game over. Exhaustion limits work; staying awake until 2am forces sleep with penalties; combat defeat can lose money/items.

**scoring:** Gold, skill XP, collections, friendship and completion milestones; no mandatory competitive ranking.

**round structure:** Days run 6am-2am and end with sleep/save; four seasons of 28 days repeat each year.

### key mechanics

- Till soil, plant seasonal seeds, water as needed and harvest after each crop's growth time; rain and sprinklers can handle watering.
- Most crops die on an incompatible season change, so planting time matters.
- Spend energy on work and recover through food or sleep.
- Sell goods and reinvest in seeds, tools, animals and processing machines.
- Fish with a catch minigame, explore mines with combat, and gift/talk to villagers.
- Co-op shares the farm; money can be shared or separate and players need cabins.

## players

**min:** 1

**max:** 8

**mode:** coop

**local or online:** online; local split-screen up to 4

**camera:** top-down

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, left click/C use tool, right click/X interact, number keys/scroll hotbar, E inventory/menu, M map; click/hold fishing input.

**gamepad:** Left stick move, face buttons tool/interact/menu, shoulders cycle hotbar; repeated/held catch input for fishing.

**touch:** Tap-to-move and tap-to-interact or virtual stick, contextual tool button, hotbar and press/hold fishing control; strong fit with larger inventory targets.

**movement:** Free walking within a tile-organized world; tile-targeted farming and object placement; horse traversal later.

**ai:** Villagers follow schedules and respond to relationships; farm animals wander and produce goods; mine monsters chase or attack.

**world:** Player farm linked to a compact town, woods, beach, shops and descending mine areas; season and calendar alter activity.

## ui hud

- Day, date, season, weather and clock
- Gold
- Energy and context-dependent health
- Tool/item hotbar
- Inventory, crafting, skills and collections
- Map and journal
- Social/friendship panel and calendar
- Shop and building upgrade menus
- Crop/animal interaction prompts
- Fishing catch meter
- End-of-day earnings and save transition
- Farm creation, co-op/cabins, settings and pause menu

## ui style

**layout:** A wood-framed day/date/weather/clock block occupies top-right, with gold in an odometer-like strip below and small journal controls beside it. Twelve item slots form a bottom toolbar that can move to avoid the player; a slim vertical energy bar sits lower-right, joined by health in dangerous areas, leaving the farm largely unobstructed.

**typography:** Friendly low-resolution pixel lettering, mixed-case body copy, blocky numerals and dark brown strokes; Google Font: Pixelify Sans.

**palette:**

- #F4D49A parchment panel interiors
- #A95C2D wooden borders
- #542D20 text and pixel outlines
- #E4AF35 gold/currency accents
- #75A83C energy fill
- #C4473A health and exhaustion warnings

**screens:**

- Title: large wooden sign against blue sky, clouds and mountain landscape; wood-plaque New/Load/Co-op/Exit buttons.
- Farm creation/load: parchment framed forms, pixel character preview, farm-type illustrations and save slots.
- Pause tabs: beige inventory grid with icon tabs for crafting, skills, social hearts, map, collections and options.
- Dialogue/shop: wide bottom parchment box with portrait at right; shops use framed stock lists and prices.
- Fishing: narrow vertical minigame with bouncing fish, controllable green catch region and progress meter.
- Calendar/journal: paper-like date grid or quest list with pixel icons and rewards.
- Sleep/results: dark night backdrop, category earnings and item breakdown, animated money tally, then save/new-day transition.
- Incapacitation: fade to recovery dialogue or letter, rather than a conventional game-over scoreboard.

**notes:** Wood corners, cream paper, tiny seasonal pictograms and crisp pixel spacing matter more than a generic farming UI. Invent portraits, crops, frame details, town layout, title art and audio rather than copying ConcernedApe assets.

ui sources: https://wiki.stardewvalley.net/Day_Cycle, https://wiki.stardewvalley.net/Health, https://store.steampowered.com/app/413150/

## juice

- Harvest/pickup: crop/item springs upward before entering inventory, with a bright pluck/pop and small item-count notification.
- Chop/mine: repeated woody/stone impacts shake the target; final hit bursts into chips and collectible resource pieces.
- Water/hoe: a short tool wind-up ends in splash/thud, visibly darkened soil or a new tilled tile.
- Gift/talk: character portrait/dialogue appears with text ticks; hearts or reaction emotes convey response.
- Fish bite/catch: exclamation mark and alert sound precede the meter; success pops the fish up with catch summary and cheerful cue.
- Damage: character flashes/recoils and health drops with an impact sound; floating damage numbers distinguish hits in mines.
- Skill increase: overnight level-up panel and musical cue announce unlocked recipes.
- Day end: earnings count upward with coin-like ticks, category panels reveal totals and a save transition closes the day.

**look feel:** Warm pixel-art countryside and gentle seasonal music; repetitive chores feel rewarding because growth, neighbors and exploration vary each day.

**session length:** Estimated 10-20 minutes per played day depending on pauses; 30-120 minutes per session.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Open-ended farm with no overall game over; days 06:00-02:00 then forced sleep/save with penalties; four seasons of 28 days; custom calendar owns clock rollover and crop season transitions.
- **name:** GameState; **role:** Shared day/season/weather, active farm phase and co-op sleep readiness.
- **name:** PlayerState; **role:** Farmer identity, skill/collection milestones and wallet selection; custom data owns energy, friendship and gold.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Tile-targeted tools, plant/water/harvest, interact, inventory/build menus and fishing input.
- **name:** CharacterActor; **derive:** defineActor; **role:** Farmer, villager and mine-enemy bundles with authored work/combat animations.
- **name:** AIController; **derive:** defineAIController; **role:** Possess villagers and mine enemies; runBehaviorTree follows custom schedules or hostile states.

### actors

- **name:** PlayerStart; **role:** Farmer spawn markers at farmhouse/cabins and mine entry.
- **name:** Interactable; **role:** Derived plots, processing machines, shops and villagers; onInteract requests the custom tool/dialogue/transaction action.
- **name:** Pickup; **role:** Harvest, forage and mine loot rewards using custom inventory item give.
- **name:** MeshActor; **role:** Farm buildings, cabins, crops, rocks and processing machine meshes; crop appearance updated by custom growth state.
- **name:** TriggerBox; **role:** Farm/building/mine transitions and bed interaction regions.
- **name:** Door; **role:** Kinematic doors for buildings and cabins.
- **name:** TargetPoint; **role:** Tagged villager destinations and mine paths.
- **name:** NavigationBounds; **role:** Villager and mine-enemy walkable bounds.
- **name:** CameraActor; **role:** Fixed elevated farm/interior view.
- **name:** AmbientSound; **role:** Season/location ambience.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** worldWidget; **on:** Interactable (plots and machines); **role:** Growth, watering and production-ready feedback.
- **name:** audioComponent; **on:** Custom tool actors and CharacterActor (farmer); **role:** Tool, harvest, fishing and mine combat cues.

### custom

- **what:** Tile plot targeting, tilling, seeds, placement validation and shared-farm cabin/building placement.; **capability:** construction-placement
- **what:** 06:00-02:00 day clock, forced sleep penalties, four 28-day seasons, weather/rain, crop growth times and death of season-incompatible crops.; **capability:** world-calendar-scheduling
- **what:** Daily watering via farmer/rain/sprinklers, harvest readiness, animals and processing-machine input/output timers.; **capability:** production-scheduling
- **what:** Work consumes energy; food/sleep recover energy; exhaustion limits work and combat defeat applies money/item penalties.; **capability:** survival-hazard-systems
- **what:** Sell goods, buy seeds/tools/animals, upgrade equipment and atomically manage shared or separate co-op wallets.; **capability:** currency-transactions
- **what:** Craft recipes, material consumption and processing recipes.; **capability:** recipes-crafting
- **what:** Skill XP, collection/community goals, friendships, gifts and optional tool upgrades.; **capability:** progression-upgrades
- **what:** Villager daily schedules and interaction targets; integrate custom friendship/dialogue state.; **capability:** navigation-job-ai
- **what:** Fishing catch minigame and catch-quality outcome.; **capability:** timing-input-minigames
- **what:** Mine attacks, enemy damage, player defeat and item-loss outcomes.; **capability:** combat-abilities
- **what:** Seeds, tools, harvests, gifts and shared farm chest transfers.; **capability:** inventory-ownership
- **what:** Day-end save/load of crops, farm structures, machines, collections, wallets and co-op cabin ownership.; **capability:** persistent-state
- **what:** Optional mine-floor assembly and level transitions without making farm plots procedural.; **capability:** procedural-level-assembly
- **what:** Validate co-op tool actions, plot edits, harvests, sleep agreement and wallet transfers.; **capability:** authoritative-network-validation

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Day, date, season, weather and clock; Gold; Energy and context-dependent health; Tool/item hotbar; Inventory, crafting, skills and collections; Map and journal; Social/friendship panel and calendar; Shop and building upgrade menus; Crop/animal interaction prompts; Fishing catch meter; End-of-day earnings and save transition; Farm creation, co-op/cabins, settings and pause menu

**level:** src/level.json places farmhouse/cabin PlayerStarts, farm plot and machine Interactables/MeshActors, Pickup forage, Doors/transition TriggerBoxes, schedule TargetPoints, navigation bounds, fixed CameraActors and AmbientSounds; custom tile data and save state own crops. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Up to eight co-op players: low-rate authoritative crop/time/economy state, realtime movement and mine combat, synchronized sleep and persistent farm saves.

**ip note:** Avoid Stardew Valley name, town layout, named villagers, dialogue, sprites, music and UI art; create an original farm town and cast.

## gsplat fit

**score:** 3

**why:** A scanned farm translates the place well but replaces the original's pixel clarity; crop growth, seasonal changes and tile interactions cannot live in the static capture.

**adaptation:** Use a captured garden and cottages as background, overlay level planting plots with mesh growth stages, use 3D villagers and a high oblique camera, and mask baked-in vegetation in editable areas.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- Interactable
- Pickup
- MeshActor
- TriggerBox
- Door
- TargetPoint
- NavigationBounds
- CameraActor
- AmbientSound
- worldWidget
- audioComponent
- characterMovement

### missing

- Tile plot targeting, tilling, seeds, placement validation and shared-farm cabin/building placement.
- 06:00-02:00 day clock, forced sleep penalties, four 28-day seasons, weather/rain, crop growth times and death of season-incompatible crops.
- Daily watering via farmer/rain/sprinklers, harvest readiness, animals and processing-machine input/output timers.
- Work consumes energy; food/sleep recover energy; exhaustion limits work and combat defeat applies money/item penalties.
- Sell goods, buy seeds/tools/animals, upgrade equipment and atomically manage shared or separate co-op wallets.
- Craft recipes, material consumption and processing recipes.
- Skill XP, collection/community goals, friendships, gifts and optional tool upgrades.
- Villager daily schedules and interaction targets; integrate custom friendship/dialogue state.
- Fishing catch minigame and catch-quality outcome.
- Mine attacks, enemy damage, player defeat and item-loss outcomes.
- Seeds, tools, harvests, gifts and shared farm chest transfers.
- Day-end save/load of crops, farm structures, machines, collections, wallets and co-op cabin ownership.
- Optional mine-floor assembly and level transitions without making farm plots procedural.
- Validate co-op tool actions, plot edits, harvests, sleep agreement and wallet transfers.

## capabilities missing

- agent-behavior
- construction-placement
- currency-transactions
- grid-wrapping-movement
- navigation-job-ai
- persistent-state
- procedural-level-assembly
- progression-upgrades
- recipes-crafting
- timing-input-minigames
- world-calendar-scheduling

**id:** stardew-valley

## aliases

- stardew
- stardewvalley
- star dew valley
- sdv
- farming like stardew
- fazendinha tipo stardew

**category:** steam

**platform:** Steam PC; current PC co-op supports up to eight, split-screen up to four

## popularity

**evidence:** 67,087 current players at 2026-10-26T15:02:35Z; last-30-days peak 107,711; July 2025 peak 157,704. All-time peak is separately listed as 236,614.

**source:** https://steamcharts.com/app/413150

**as of:** 2026-10

## routing

### genres

- farming
- life-sim
- rpg
- coop

### keywords

- crops
- seasons
- farm
- villagers
- fishing
- mining
- daily chores
- relationships

