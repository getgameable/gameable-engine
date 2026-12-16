# Rust

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Survivors gather, build and arm themselves on a hostile island where other players can steal their possessions and raid their homes.

**core loop:** Harvest a node or loot a container, return materials to safety, craft an upgrade and decide whether to explore, trade or fight.

**template:** survival-craft

**template status:** exists

**Base template:** survival-craft

**Start instruction:** Start from the survival-craft template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** survival-craft

**template fit notes:** Candidate survival-craft supplies the intended gather/craft/build loop but is not implemented. Rust adds persistent PvP ownership, upkeep, raiding, blueprints and wipe policy.

## rules

**objective:** Survive and grow a defensible supply base; there is no universal final victory condition.

**lose conditions:** Death from combat, hunger, thirst or environmental hazards drops possessions; a raid can destroy shelter and expose stored loot. Server wipes reset specified progress.

**scoring:** Resources, scrap, researched blueprints and equipment constitute progression; server-specific leaderboards are optional.

**round structure:** Persistent world between server wipes; wipe timing and blueprint resets vary by server.

### key mechanics

- A new survivor starts with a rock and torch; gather wood, stone, ore, food and cloth.
- Craft from required materials; advanced equipment requires blueprints and suitable workbenches.
- Build shelter, lock access and maintain upkeep to resist decay and raiding.
- Death leaves inventory on the body; respawn at a random location or an owned bed/sleeping bag.
- Manage food, water, temperature and radiation; monuments concentrate valuable loot and danger.
- Offline structures persist, making storage, alliances and base defense part of survival.

## players

**min:** 1

**max:** unknown

**mode:** pvp

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse look, clicks use held tool/fire/aim, E interact, R reload, Tab inventory/crafting, number keys hotbar, Space jump, Shift sprint, Ctrl crouch; building selection wheel.

**gamepad:** Proposed PC adaptation: sticks move/look, triggers tool/aim, face buttons use/jump/reload, radial hotbar/build menu; native PC mapping unknown.

**touch:** Twin sticks plus contextual harvest/use, hotbar and build placement mode; complex inventory and precision gunfights are poor fits for small displays.

**movement:** Walk/run/crouch/jump, swim and vehicle traversal; gathering and construction interrupt travel.

**ai:** Wildlife hunts or flees; armed NPCs defend valuable sites and engage threats. Human players supply most strategic danger.

**world:** Persistent island with natural biomes, resource nodes, roads, monuments and player-built compounds.

## ui hud

- Health, hunger and hydration
- Temperature, bleeding and radiation alerts
- Hotbar, ammo and crosshair
- Inventory, crafting queue and recipes
- Build placement preview and material counts
- Tool cupboard authorization/upkeep
- Map, compass and markers
- Loot/container/trade panel
- Team indicators and chat
- Death screen and spawn-point map
- Server browser, queue and settings
- Research/workbench menus

## ui style

**layout:** Six square hotbar slots sit bottom-centre; health, hydration and calories form three colored numeric bars at bottom-right, with condition warnings stacked above them. Compass runs top-centre, team/chat information sits left, and tiny centre reticle/object text expands into interaction choices; inventory opens a large gray grid with character/equipment left and crafting or container contents right.

**typography:** Plain condensed sans serif, bold uppercase panel headings and compact numeric labels; minimal ornament and dark text shadows; Google Font: Roboto Condensed.

**palette:**

- #E2E2D9 item names and prompts
- #393D3D inventory tiles
- #80A34B health and positive state
- #4E91A7 hydration bar
- #C67E3D calories bar
- #B94739 bleeding/radiation danger

**screens:**

- Server browser/title: photographic game backdrop with dark server lists, filters and connection/queue status.
- Waking/start: ground-level view and wake-up prompt, then sparse survival HUD.
- Inventory/crafting/loot: rectangular equipment and item grids with recipe details and crafting queue.
- Build/upgrade: translucent placement ghost and circular building/hammer selection menu with costs.
- Map: full terrain map with grid, team pins and spawn locations.
- Pause: dark navigation/settings overlay.
- Wounded/death: low ground-level camera and wounded notice; death summary leads to map-based bag/bed/beach respawn selection.

**notes:** The utilitarian tile inventory and green/blue/orange survival stack contrast with rough scenery; server mods may add unrelated widgets. Create original icons, monuments, logos, skins and sounds.

ui sources: https://rust.facepunch.com/news/the-combat-update, https://dieselrust.com/en/guide/hud, https://store.steampowered.com/app/252490/

## juice

- Resource hit: tool thud, chips and a moving weak-point marker reward accurate strikes; gathered quantities appear as small inventory notices.
- Pickup/craft: item enters grid/hotbar with a restrained notice and short interface/material sound; crafting queue advances visibly.
- Build placement: preview indicates validity, then becomes solid construction with a wooden/metal placement impact.
- Gunfire: viewmodel punches back, muzzle flashes and cartridge/report reinforce each shot; reload animation also moves the camera.
- Hit target: a brief hit-marker cross accompanies impact audio; a distinct headshot cue provides stronger confirmation.
- Take damage: small directional blood semicircle and screen shake accompany impact, with warning blocks for bleeding or other conditions.
- Wounded/death: camera falls to the ground and control is restricted; death replaces action with a spawn map.
- UI selection: hovered tiles brighten; moving an item or confirming a recipe gives a short click and immediate tile/count change.

**look feel:** Rough natural landscapes, improvised structures and industrial ruins; noisy resource work and anxious travel make distant gunshots threatening.

**session length:** Estimated 30-180 minutes per visit; base progression spans days or weeks and continues while players are offline.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent survival with no universal score/time win; spawn with rock and torch; custom bed/random respawn and server-defined wipe/reset policy; killScore=0.
- **name:** GameState; **role:** Shared world lifecycle and current server wipe epoch; no mandatory competitive winners.
- **name:** PlayerState; **role:** Player identity and survival/death statistics; custom persistence owns possessions, blueprints and base ownership.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move/aim, gather, attack, inventory, craft, placement and owned bed respawn input. Ground driving uses possess(ctx, controller, car) + bindVehicleInput.
- **name:** CharacterActor; **derive:** defineActor; **role:** Survivor and hostile NPC character bundles with custom survival/combat state.
- **name:** AIController; **derive:** defineAIController; **role:** Possess hostile NPCs; runBehaviorTree for patrol, perception and pursuit around monuments. For ground cars, possess WheeledVehicle and use followRacingLine for authored routes, driveTowards for destinations or chaseVehicle for pursuit; navigation/traffic policy stays custom.

### actors

- **name:** PlayerStart; **role:** Tagged random survivor start markers; custom spawn selector also supports owned beds.
- **name:** Pickup; **role:** Resource/food/loot rewards using custom inventory give items; authored respawnSeconds per resource policy.
- **name:** Interactable; **role:** Derived harvest nodes, containers, workbenches and beds; onInteract routes to custom ownership/crafting/spawn rules.
- **name:** Door; **role:** Kinematic shelter doors; lockedBy integrates with custom ownership/key permissions, not a complete lock system.
- **name:** MeshActor; **role:** Resource node, workbench and base-part meshes; derived placed structures get custom damage/decay.
- **name:** Spawner; **role:** Registered hostile actorClass and authored waves at monument TargetPoint tags.
- **name:** TargetPoint; **role:** NPC patrol, monument spawn and random respawn tags.
- **name:** Projectile; **role:** Ranged weapon projectiles with tuned speed/damage/gravityScale.
- **name:** DamageVolume; **role:** Fixed radiation/hazard zones with type, damagePerSecond and interval authored per monument.
- **name:** NavigationBounds; **role:** NPC navigation bounds across authored regions.
- **name:** NavigationModifier; **role:** areaClass=null for impassable built structures; custom building lifecycle creates/removes these markers.
- **name:** BlockingVolume; **role:** Fixed terrain and monument collision.
- **name:** WheeledVehicle; **role:** Use for four-wheel ground driving; possess with PlayerController and bindVehicleInput. Boats, aircraft, mounts and other special traversal remain custom.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** Hostile NPC CharacterActor; **role:** Perception stimuli for hostile AI.
- **name:** cameraComponent; **on:** definition.player body; **role:** First-person gather/build/aim view.
- **name:** worldWidget; **on:** Interactable (containers and workbenches) and Door; **role:** Ownership, lock, health and crafting feedback.
- **name:** audioComponent; **on:** CharacterActor (survivors) and MeshActor (structures); **role:** Gathering, gunfire, construction and raid cues.
- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root; choose arcade, grippy or drift handling presets rather than bespoke ground-car integration.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera.

### custom

- **what:** Shared world/inventory saves, reconnect, offline bases/bodies and server-specific wipe epochs including configurable blueprint resets.; **capability:** persistent-state
- **what:** Gather wood/stone/ore/food/cloth; rock/torch starter kit, material recipes, blueprint requirements, workbench tiers and craft queues.; **capability:** recipes-crafting
- **what:** Body inventory death drops, loot containers, equipment, owned beds and structure/access permissions.; **capability:** inventory-ownership
- **what:** Snapped shelter placement, overlap/support checks, locks, upkeep and owned building parts.; **capability:** construction-placement
- **what:** Raid damage, decay and destroyed shelter geometry/collision reveal stored loot.; **capability:** mutable-world-collision
- **what:** Food, water, temperature and radiation accumulation; volume damage is only the fixed hazard source.; **capability:** survival-hazard-systems
- **what:** Scrap spending and research transactions with resource-safe deductions.; **capability:** currency-transactions
- **what:** Melee/tools and gun ammo, reload, aim and damage validation requests.; **capability:** weapon-handling
- **what:** Persistent world scene streaming and server-population interest management.; **capability:** large-session-streaming
- **what:** Validate gathering, crafting, building, looting, locks and raid combat on the server.; **capability:** authoritative-network-validation

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Health, hunger and hydration; Temperature, bleeding and radiation alerts; Hotbar, ammo and crosshair; Inventory, crafting queue and recipes; Build placement preview and material counts; Tool cupboard authorization/upkeep; Map, compass and markers; Loot/container/trade panel; Team indicators and chat; Death screen and spawn-point map; Server browser, queue and settings; Research/workbench menus

**level:** src/level.json places terrain BlockingVolumes, random PlayerStarts, monument meshes/Interactables, resource Pickups and harvest nodes, DamageVolume radiation areas, TargetPoints/Spawners and navigation volumes; player structures/doors are placed dynamically and saved. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Persistent dedicated-server authoritative combat, ownership, inventory transfers and building edits; capacity unknown and server-configurable, commonly beyond small room scale.

**ip note:** Avoid Rust logos, monument layouts, item art, skins and distinctive audio; use original survival setting and equipment.

## gsplat fit

**score:** 5

**why:** Captured wilderness and derelict sites suit survival exploration, but gathering and construction require independent editable actors.

**adaptation:** Keep a scanned island district as the immutable ground; add resource nodes, doors, cupboards and modular bases as mesh actors with authored collision and persistence.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- Pickup
- Interactable
- Door
- MeshActor
- Spawner
- TargetPoint
- Projectile
- DamageVolume
- NavigationBounds
- NavigationModifier
- BlockingVolume
- senses
- cameraComponent
- worldWidget
- audioComponent
- characterMovement

### missing

- Shared world/inventory saves, reconnect, offline bases/bodies and server-specific wipe epochs including configurable blueprint resets.
- Gather wood/stone/ore/food/cloth; rock/torch starter kit, material recipes, blueprint requirements, workbench tiers and craft queues.
- Body inventory death drops, loot containers, equipment, owned beds and structure/access permissions.
- Snapped shelter placement, overlap/support checks, locks, upkeep and owned building parts.
- Raid damage, decay and destroyed shelter geometry/collision reveal stored loot.
- Food, water, temperature and radiation accumulation; volume damage is only the fixed hazard source.
- Scrap spending and research transactions with resource-safe deductions.
- Melee/tools and gun ammo, reload, aim and damage validation requests.
- Persistent world scene streaming and server-population interest management.
- Validate gathering, crafting, building, looting, locks and raid combat on the server.

## capabilities missing

- construction-placement
- currency-transactions
- inventory-ownership
- large-session-streaming
- matchmaking-session-policy
- mutable-world-collision
- persistent-state
- progression-upgrades
- recipes-crafting
- survival-hazard-systems
- world-calendar-scheduling

**id:** rust

## aliases

- rust survival
- rust game
- facepunch rust
- survival like rust
- base raiding game

**category:** steam

**platform:** Steam PC; card scope: persistent survival PvP server, capacity and wipes server-dependent

## popularity

**evidence:** 112,623 current players at 2026-10-26T16:00:58Z; last-30-days peak 162,249; January 2025 peak 259,646 (also all-time peak).

**source:** https://steamcharts.com/app/252490

**as of:** 2026-10

## routing

### genres

- survival
- crafting
- sandbox
- pvp

### keywords

- base building
- raid
- scrap
- blueprints
- wipe
- upkeep
- gather

