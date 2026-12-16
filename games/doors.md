# DOORS

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Advance through a haunted hotel, solving room obstacles and learning the survival cue for each monster.

**core loop:** Open the next numbered door, search drawers or find a key, listen for danger, hide or react correctly, then regroup and continue.

**template:** horror-coop

**template status:** exists

**Base template:** horror-coop

**Start instruction:** Start from the horror-coop template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** horror-coop

**template fit notes:** The candidate horror-coop supplies scavenging, shared survival and monsters; add procedural room sequencing, distinct cue-response entities and fixed milestone puzzles.

## rules

**objective:** In the baseline Hotel floor, reach Door 100, restore the elevator and escape into the next floor.

**lose conditions:** Health depletion or a lethal entity encounter kills a player; defeated players spectate or use eligible revives. A failed party must restart.

**scoring:** Door progress, found gold and run-end Knobs/rewards; survival and floor completion matter more than kill count.

**round structure:** Lobby elevator and pre-run shop, 100-room Hotel run with procedural intermediate rooms and fixed milestone puzzles; other floors/events are separate.

### key mechanics

- Standard public Hotel elevators hold 1–4 players; private/custom elevators can expand to 12/50 and the lobby cap is 50.
- Correctly numbered doors advance the run; some require searching for a key or activating a lever.
- Rush is signaled by sound/light cues: break its line of sight in a hiding spot; remaining hidden indefinitely is unsafe because Hide ejects campers.
- Seek encounters force forward movement and route choice through obstacle corridors instead of ordinary closet hiding.
- At Door 50, collect books and the clue paper to assemble the library exit code while avoiding blind, sound-tracking Figure.
- At Door 100, gather 10 breaker switches, solve the displayed circuit states and run to the restored elevator.
- Gold and consumables found in drawers or bought in shops support survival; death guidance teaches entity-specific responses.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** WASD move, mouse look, E/context prompt interact or hide, C/Shift crouch and number hotbar items; exact live full keymap unknown.

**gamepad:** Exact native full bindings unknown. Adaptation: sticks move/look, interact/crouch buttons, shoulders select items and trigger use.

**touch:** Virtual joystick and swipe look; large contextual interact/hide, crouch and item-use buttons; preserve audio and visible danger cues.

**movement:** Walk and crouch through rooms; scripted faster running during chases rather than free unlimited sprint.

**ai:** Entities use different rules: Rush sweeps rooms, Seek pursues a route, Figure patrols by sound, Hide punishes prolonged hiding.

**world:** Procedural hotel corridors/bedrooms with numbered doors, closets, drawers, library at 50 and electrical room at 100.

## ui hud

- Health/damage feedback
- Item hotbar and light/item state
- Gold and Knobs currency
- Door numbers as world-space progress signage
- Interact/hide/crouch prompts
- Library clue/code and circuit-switch puzzle interfaces
- Elevator party countdown and pre-run shop
- Death cause/tips, revive and spectate controls
- Run completion/reward summary

## ui style

**layout:** A tiny central interaction dot and local hand/key prompts leave the hotel view clear; numbered item slots sit bottom-center and gold/Knobs counters toward the upper-right. Health becomes especially noticeable after damage, while door-number plaques in the environment carry progress; death dialogue temporarily replaces the world before a dark run-summary panel appears.

**typography:** Heavy, slightly irregular vintage serif headings and item numerals, cream text with dark shadow; simple supporting labels; Google Font: Merriweather.

**palette:**

- #F1E3CC cream text and item outlines (approximate)
- #32251F brown menu backing (approximate)
- #D8AD50 gold/Knobs accents (approximate)
- #6DCEEF blue death-guidance accents (approximate)
- #CD3E37 damage vignette/warnings (approximate)

**screens:**

- Lobby: hotel reception/elevator setting with achievements, store, settings and custom-elevator tabs.
- Elevator/pre-run shop: brown/cream item cards with prices over the elevator scene and a departure countdown.
- Puzzle interfaces: small collected-clue/code displays or breaker checklist beside the live puzzle, without a map-wide quest log.
- Death guidance: dark watery void, luminous blue symbol and centered incremental instructional text; other routes use different guide colors.
- Run overview: dark summary showing cause/escape status, rooms and Knobs, with revive, lobby, spectate or play-again choices.
- Floor clear: cinematic escape followed by reward summary and, where applicable, continue/save choices.
- Pause/settings: hotel-styled options and Roblox system menu; threats are not reliably paused by opening it.

**notes:** Cream vintage lettering and diegetic room numbers preserve the hotel mood; warnings are often audiovisual events in the room itself. Do not copy entity likenesses, symbols, exact death art/dialogue, title, hotel assets or music.

ui sources: https://doors-game.fandom.com/wiki/Death_Screen, https://doors-game.fandom.com/wiki/Lobby_Menu, https://doors-game.fandom.com/wiki/Players

## juice

- Drawer/door interaction: close-up hand/prompt feedback leads to a short opening animation and wooden/mechanical sound.
- Loot gold: small coins vanish into the inventory and the gold total ticks up with a bright metallic cue.
- Threat approaches: lights flicker and an escalating rushing/rumbling sound cues a hiding response before the entity passes.
- Hide too long: heartbeat/edge effects and escalating warnings pressure the player to leave cover.
- Look-response threat: a quiet whisper/call draws attention; a quick look resolves it, while failure produces a sudden close-range scare and damage.
- Take damage: red edge vignette and health loss coincide with the attack sound, rather than a permanent large combat HUD.
- Chase: camera movement, loud pursuit music and environmental guidance accelerate together; obstacles remain the focal point.
- Die: an abrupt entity-specific scare/sound cuts into a quieter dark guidance scene, then itemized run rewards.
- Menu confirm: hover/press/leave sounds and shop-open/close cues provide unusually distinct UI audio.

**look feel:** Warm old-hotel woodwork, darkness and sparse HUD; footsteps, flickers and audio cues build dread before sudden chases.

**session length:** Unknown measured typical Hotel clear time; one run spans 100 rooms and can end early on death.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Baseline Hotel lobby/elevator -> pre-run shop -> 100-room run -> restored elevator escape. Public run admits 1–4; private/custom caps 12/50 are distinct policies and lobby cap is 50. Disable automatic respawn; party wipe restarts, eligible revives are custom.
- **name:** GameState; **role:** Run lifecycle, elapsed time and winners on floor completion; custom run state holds room progress, puzzle flags and gold.
- **name:** PlayerState; **role:** Identity/deaths; custom state owns health, run gold/consumables, revive eligibility and persistent Knobs.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route doors/drawers, keys/levers, hiding, route choices, puzzle interactions and consumables; possess Spectator after death.
- **name:** AIController; **derive:** defineAIController; **role:** Possess entities; runBehaviorTree drives their distinct cue, hide, sound-tracking and chase rules.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original hotel entities and animations; custom controller, perception and kill logic implement each encounter.
- **name:** Spectator; **role:** Defeated players spectate until an eligible revive or party restart; no automatic combat respawn.

### actors

- **name:** PlayerStart; **role:** Lobby and Hotel entry markers.
- **name:** Door; **role:** Numbered room doors; lockedBy supports inventory keys, custom puzzles gate special exits.
- **name:** Interactable; **role:** Drawers, levers, hiding spots, books, clue paper and breaker switches via derived onInteract.
- **name:** Pickup; **role:** Gold, keys and consumables with custom shared inventory/ledger; one-shot per run.
- **name:** TriggerBox; **role:** Room entry, chase routing and hiding-region signals.
- **name:** Spawner; **role:** Registered entity classes at TargetPoints; custom room/entity director schedules appearances.
- **name:** TargetPoint; **role:** Entity routes, room connectors, chase exits and elevator destinations.
- **name:** NavigationBounds; **role:** Navigation bounds updated for assembled hotel corridors.
- **name:** AmbientSound; **role:** Hotel ambience and positional warning sounds.
- **name:** AudioVolume; **role:** Solo acoustic presets only; documented room-session skip means custom cue audio must work without it.
- **name:** PostProcessVolume; **role:** Hotel/chase visual overrides with vfx feature enabled.
- **name:** MeshActor; **role:** Hotel room shells and precise fixed collision.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Exploration/chase collision. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** definition.player body; **role:** First-person hotel view.
- **name:** senses; **on:** Entity CharacterActor; **role:** Perception input; custom states distinguish sight, sound and scripted chase rules.
- **name:** audioComponent; **on:** Entity CharacterActor; **role:** Entity-specific warning, pursuit and sound stimuli.
- **name:** particleEffect; **on:** Custom cue actor; **role:** Visual flicker/warning effects without relying on placeholder light commands.

### custom

- **what:** Assemble a numbered 100-room Hotel with procedural intermediates and fixed Door 50/100 milestones.; **capability:** procedural-level-assembly
- **what:** Rush sound/light cue then line-of-sight hiding response; Hide ejects prolonged hiding; Seek forces forward route choice; blind Figure tracks sound; custom cue presentation supplies light changes absent from placeholder lights.; **capability:** agent-behavior
- **what:** Key/lever doors; Door 50 books plus clue-paper library code; Door 100 collect 10 breaker switches, solve displayed circuits and escape to restored elevator.; **capability:** mission-puzzle-graphs
- **what:** Authoritative keys, gold/consumable inventory, purchases and item use.; **capability:** inventory-ownership
- **what:** Hide occupancy/duration, consumables, eligible revives and death guidance tailored to the encountered entity.; **capability:** item-interaction-states
- **what:** Pre-run shops, drawer gold and run-end Knobs/rewards.; **capability:** currency-transactions
- **what:** Save Knobs and eligible account unlocks independently of a failed Hotel run.; **capability:** persistent-state
- **what:** Public 1–4 elevators, private/custom 12/50 caps and separate-floor modifiers; keep other floors/events outside baseline Hotel rules.; **capability:** matchmaking-session-policy
- **what:** Support the 50-player lobby/custom parties with interest management and assembled-room streaming.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Health/damage feedback; Item hotbar and light/item state; Gold and Knobs currency; Door numbers as world-space progress signage; Interact/hide/crouch prompts; Library clue/code and circuit-switch puzzle interfaces; Elevator party countdown and pre-run shop; Death cause/tips, revive and spectate controls; Run completion/reward summary. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places lobby/entry PlayerStarts, room prefab Doors/Interactables, one-shot Pickups, room/chase TriggerBoxes, route TargetPoints, entity Spawners, hotel meshes, nav bounds, ambience, solo AudioVolumes and PostProcessVolumes; custom generator instantiates intermediate rooms and fixed milestones. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime 4-player baseline coop; authoritative doors, puzzles, monster paths and hiding occupancy; synchronized audio cues, death and revives.

**ip note:** Avoid DOORS branding, Rush/Seek/Figure likenesses, exact hotel layouts, death art and music; preserve generic cue-response horror rules with original entities.

## gsplat fit

**score:** 5

**why:** A captured hotel provides exactly the material detail, tight sightlines and atmosphere this horror loop needs.

**adaptation:** Capture modular hotel rooms and assemble transitions with doors/fade gates; overlay closets, puzzle objects, lights and original animated entities with accurate collision.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- Spectator
- PlayerStart
- Door
- Interactable
- Pickup
- TriggerBox
- Spawner
- TargetPoint
- NavigationBounds
- AmbientSound
- AudioVolume
- PostProcessVolume
- MeshActor
- characterMovement
- cameraComponent
- senses
- audioComponent
- particleEffect

### missing

- Assemble a numbered 100-room Hotel with procedural intermediates and fixed Door 50/100 milestones.
- Rush sound/light cue then line-of-sight hiding response; Hide ejects prolonged hiding; Seek forces forward route choice; blind Figure tracks sound; custom cue presentation supplies light changes absent from placeholder lights.
- Key/lever doors; Door 50 books plus clue-paper library code; Door 100 collect 10 breaker switches, solve displayed circuits and escape to restored elevator.
- Authoritative keys, gold/consumable inventory, purchases and item use.
- Hide occupancy/duration, consumables, eligible revives and death guidance tailored to the encountered entity.
- Pre-run shops, drawer gold and run-end Knobs/rewards.
- Save Knobs and eligible account unlocks independently of a failed Hotel run.
- Public 1–4 elevators, private/custom 12/50 caps and separate-floor modifiers; keep other floors/events outside baseline Hotel rules.
- Support the 50-player lobby/custom parties with interest management and assembled-room streaming.

## capabilities missing

- agent-behavior
- currency-transactions
- inventory-ownership
- item-interaction-states
- matchmaking-session-policy
- mission-puzzle-graphs
- procedural-level-assembly
- round-phase-orchestration

**id:** doors

## aliases

- doors
- roblox doors
- doors hotel
- doors horror
- portas roblox
- puertas roblox
- hotel door 100

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 55,409 concurrent players (rank 21); 7,957,692,668 lifetime visits (rank 23) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- horror
- coop
- survival
- exploration

### keywords

- hotel
- numbered doors
- hide
- audio cues
- room 100
- keys
- monster chase
- library puzzle

