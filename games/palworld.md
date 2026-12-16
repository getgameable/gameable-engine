# Palworld

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A survival sandbox combines creature collection with combat companions and an automated creature-run crafting base.

**core loop:** Gather materials, encounter a creature, fight or capture it, then assign useful workers and craft the next exploration upgrade.

**template:** survival-craft

**template status:** exists

**Base template:** survival-craft

**Start instruction:** Start from the survival-craft template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** survival-craft

**template fit notes:** Candidate survival-craft supplies the intended resource/build/progression loop, not a working implementation. Add creature collection, party combat, job suitability, worker needs and production automation.

## rules

**objective:** Expand a sustainable base, collect useful creatures and overcome exploration/boss challenges; campaign milestones coexist with sandbox play.

**lose conditions:** Health depletion incapacitates the player; death item/equipment penalties depend on world settings. Hunger, temperature and hostile creatures threaten survival.

**scoring:** XP, player/creature levels, technology unlocks, resources and collection progress; no universal timed score.

**round structure:** Persistent open-world progression with repeatable gathering, production, exploration and boss attempts.

### key mechanics

- Weaken wild creatures and attempt capture using crafted capture equipment; success depends on target and equipment.
- Captured creatures assist in combat and have Partner Skills that can require crafted gear.
- Assign creatures to compatible base jobs such as gathering, farming, crafting or cooking.
- Build resource and production facilities, supply food and manage workers' needs.
- Unlock technology and craft stronger equipment to enter harder areas.
- Use melee/ranged weapons, dodge and coordinate creature attacks during encounters; traversal depends on available companion abilities and version.

## players

**min:** 1

**max:** 32

**mode:** coop

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse aim, clicks attack/aim, Space jump, Shift sprint, Ctrl dodge, F interact, Tab inventory; quick slots for tools, capture equipment and companions.

**gamepad:** Sticks move/look, triggers aim/attack/capture by context, face buttons dodge/jump/interact, shoulders cycle creatures/tools and radial build menu; exact version bindings unknown.

**touch:** Proposed twin sticks, lock-on, attack/dodge/capture buttons and companion wheel; base menus need a separate touch-friendly management screen.

**movement:** Walk/run/jump/dodge/climb, with version- and creature-dependent mounted or assisted traversal.

**ai:** Wild creatures graze, flee or attack; companions fight selected targets; base workers seek compatible tasks and recover needs; human NPCs patrol and fight.

**world:** Open archipelago with biomes, resource nodes, bases, dungeons and major boss locations.

## ui hud

- Health, stamina, hunger and temperature warnings
- Weapon/ammo and tool hotbar
- Companion party and selected skill
- Target health/level and capture chance/progress
- Map/compass and waypoints
- Inventory, weight and crafting recipes
- Technology/unlock menu
- Creature collection and storage
- Base level, workers, task suitability and needs
- Build placement preview
- Boss encounter health/timer where applicable
- World settings, multiplayer lobby, save and death/respawn screens

## ui style

**layout:** Player health/hunger and companion selection cluster lower-left; equipped weapon, ammo and selected capture sphere/count occupy lower-right. Compass stretches across the top, tutorial/base tasks stack at right, and target name/level/health float above creatures; aiming a sphere adds a prominent capture percentage near the target while stamina appears close to the player during exertion.

**typography:** Clean moderately rounded sans serif, bold numeric readouts and uppercase category labels with dark edging; Google Font: Noto Sans.

**palette:**

- #FFFFFF HUD labels and pictograms
- #23333E translucent blue-gray panels
- #56C7D9 selection and technology accents
- #60B99B player health/positive state
- #E6BC51 stamina/capture emphasis
- #D85F5C enemy health and warnings

**screens:**

- Title/world select: large landscape/creature art, dark blue menu panels and world/save list.
- Character/world creation: large model and tabbed sliders/options, with difficulty settings in labeled rows.
- Inventory/party: dark translucent item grid, equipment/model preview and companion stat cards.
- Technology/collection: horizontal unlock tiers with square recipe tiles; creature encyclopedia uses portrait grid and detail pages.
- Build/base management: category selection and translucent placement preview; storage/worker panels show creature lists and condition icons.
- Map: full terrain map, pins and fast-travel selection.
- Capture: target-centred circular percentage display persists through sphere shakes and resolves into success/failure.
- Defeat/respawn: prominent defeat message followed by map-based spawn choice; bosses use upper encounter bars and victory reward notices.

**notes:** The contrast between small companion portraits, survival counters and a large capture readout is characteristic. Invent creatures, sphere/device designs, encyclopedia art, icons and sounds; avoid both Palworld and Pokemon assets.

ui sources: https://paldb.cc/en/HUD, https://palworld.wiki.gg/wiki/Capture_Power, https://store.steampowered.com/app/1623730/

## juice

- Gather: impacts throw wood/stone fragments and item notifications increment with each successful strike.
- Summon: thrown device opens in a bright particle burst and companion materializes with an electronic cue and creature vocalization.
- Capture attempt: target is absorbed into a sphere; circular chance readout and rhythmic shakes/electronic tones build suspense.
- Capture outcome: successful sphere locks with a bright burst/jingle and capture/XP card; failure bursts open and releases the creature.
- Attack: floating damage numerals, impact sparks and creature flinches accompany weapon or elemental sounds.
- Take damage/exhaustion: red edge feedback and shrinking health or near-player stamina warn of danger, with hurt/breathing audio.
- Build/craft complete: placement ghost becomes a solid object with assembly sound; completion updates task/item counts.
- Level/unlock: experience notification and bright level-up cue bring attention to points and technology unlocks.

**look feel:** Cute expressive creatures contrasted with large wilderness, gunplay and busy production bases; discovery and collecting offset survival pressure.

**session length:** Estimated 30-120 minutes per visit; persistent world and collection span many sessions.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent exploration/base progression with repeatable bosses and no universal timed score; player zero health incapacitates, custom world settings govern death/equipment penalties and respawn.
- **name:** GameState; **role:** Shared world/boss lifecycle, base progression and server world settings.
- **name:** PlayerState; **role:** Player identity, XP/level and creature collection statistics; custom ownership stores party, base and items.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Aim/fire/melee, dodge, capture, companion commands, interaction and build/inventory input.
- **name:** CharacterActor; **derive:** defineActor; **role:** Player, original creature and human NPC character bundles with species-specific animation.
- **name:** AIController; **derive:** defineAIController; **role:** Possess wild/companion/human actors; runBehaviorTree delegates grazing/fleeing/attacks and compatible worker jobs to custom systems.

### actors

- **name:** PlayerStart; **role:** Player entry and base respawn markers.
- **name:** NavigationBounds; **role:** Navigation bounds over exploration and base regions.
- **name:** NavigationModifier; **role:** areaClass=null excludes base structures and other impassable regions.
- **name:** Spawner; **role:** Registered wild creature/enemy classes with authored waves at biome TargetPoint tags.
- **name:** TargetPoint; **role:** Biome spawn, companion rally, worker task and boss arena destinations.
- **name:** Pickup; **role:** Resource/food/item rewards; give item integrates with custom shared inventory.
- **name:** Interactable; **role:** Derived harvest nodes, facilities, workstations and creature storage; onInteract requests custom actions.
- **name:** MeshActor; **role:** Resource nodes and modular base/facility meshes; custom placement/persistence adds ownership and production.
- **name:** Projectile; **role:** Ranged weapons and capture equipment flight; capture probability/ownership is custom, not stock projectile damage.
- **name:** TriggerSphere; **role:** Boss/creature encounter and workstation proximity markers.
- **name:** BlockingVolume; **role:** Fixed world collision proxies.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** CharacterActor (player or mounted companion); **role:** Third-person follow spacing.
- **name:** cameraComponent; **on:** CharacterActor (player or mounted companion); **role:** Combat and traversal view.
- **name:** senses; **on:** Wild creature and human NPC CharacterActor; **role:** Detection stimuli for grazing/fleeing/attack decisions.
- **name:** worldWidget; **on:** CharacterActor (creatures) and Interactable (facilities); **role:** Target HP/level, capture feedback, worker needs and job progress.
- **name:** audioComponent; **on:** CharacterActor (creatures and combatants); **role:** Creature, combat and production cues.

### custom

- **what:** Capture attempts require crafted equipment and weakened target; calculate target/equipment-dependent success and atomically convert wild target to owned creature.; **capability:** item-interaction-states
- **what:** Creature collection/storage, active party, inventory weight, loot and world-setting-specific death item/equipment penalties.; **capability:** inventory-ownership
- **what:** Player melee/ranged attacks, dodge, companion target commands/attacks and Partner Skills with crafted-gear requirements; boss combat and incapacitation.; **capability:** combat-abilities
- **what:** Wild graze/flee/attack and human patrol behaviors; worker suitability, compatible job selection, route planning and recovery needs.; **capability:** navigation-job-ai
- **what:** Assign gathering/farming/crafting/cooking jobs; consume supplied food and schedule automated facility production.; **capability:** production-scheduling
- **what:** Validate and place owned base resource/production facilities.; **capability:** construction-placement
- **what:** Gather materials, craft capture equipment, tools, gear and facility recipes.; **capability:** recipes-crafting
- **what:** Player/creature XP and levels, technology unlocks and harder-area/boss milestones.; **capability:** progression-upgrades
- **what:** Hunger, temperature and worker needs threaten survival/production.; **capability:** survival-hazard-systems
- **what:** Aim, weapon/ammunition and ranged attack handling.; **capability:** weapon-handling
- **what:** Creature-specific mounts with player/companion possession and entry/exit.; **capability:** vehicle-controllers
- **what:** Climb and version/companion-specific assisted traversal.; **capability:** specialized-traversal
- **what:** Save/reconnect world, creatures, base structures, production and player progression.; **capability:** persistent-state
- **what:** Open-world streaming and interest management for dedicated-server co-op up to 32.; **capability:** large-session-streaming
- **what:** Validate captures, creature/item ownership, shared build edits and combat.; **capability:** authoritative-network-validation

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Health, stamina, hunger and temperature warnings; Weapon/ammo and tool hotbar; Companion party and selected skill; Target health/level and capture chance/progress; Map/compass and waypoints; Inventory, weight and crafting recipes; Technology/unlock menu; Creature collection and storage; Base level, workers, task suitability and needs; Build placement preview; Boss encounter health/timer where applicable; World settings, multiplayer lobby, save and death/respawn screens

**level:** src/level.json places collision, PlayerStarts, biome/boss/task TargetPoints, creature Spawners, gathering Pickups/Interactables, facility MeshActors, TriggerSpheres and navigation volumes; custom placement/saves restore mutable bases and creature ownership. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Authoritative co-op movement/combat, capture ownership, inventory transfers, worker/base simulation and world persistence; dedicated-server scale up to 32 needs interest management.

**ip note:** Avoid Palworld names, creature designs, branded equipment and factions; also avoid Pokémon designs and branding when creating original companions.

## gsplat fit

**score:** 4

**why:** Captured outdoors supports exploration and 3D companions, but whimsical creatures and editable production bases need a coherent separate art layer.

**adaptation:** Use a scanned woodland clearing and rocky route, add wholly original mesh creatures, modular workstations and harvestable nodes, then prototype capture plus one automated production chain.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- NavigationBounds
- NavigationModifier
- Spawner
- TargetPoint
- Pickup
- Interactable
- MeshActor
- Projectile
- TriggerSphere
- BlockingVolume
- cameraArm
- cameraComponent
- senses
- worldWidget
- audioComponent
- characterMovement

### missing

- Capture attempts require crafted equipment and weakened target; calculate target/equipment-dependent success and atomically convert wild target to owned creature.
- Creature collection/storage, active party, inventory weight, loot and world-setting-specific death item/equipment penalties.
- Player melee/ranged attacks, dodge, companion target commands/attacks and Partner Skills with crafted-gear requirements; boss combat and incapacitation.
- Wild graze/flee/attack and human patrol behaviors; worker suitability, compatible job selection, route planning and recovery needs.
- Assign gathering/farming/crafting/cooking jobs; consume supplied food and schedule automated facility production.
- Validate and place owned base resource/production facilities.
- Gather materials, craft capture equipment, tools, gear and facility recipes.
- Player/creature XP and levels, technology unlocks and harder-area/boss milestones.
- Hunger, temperature and worker needs threaten survival/production.
- Aim, weapon/ammunition and ranged attack handling.
- Creature-specific mounts with player/companion possession and entry/exit.
- Climb and version/companion-specific assisted traversal.
- Save/reconnect world, creatures, base structures, production and player progression.
- Open-world streaming and interest management for dedicated-server co-op up to 32.
- Validate captures, creature/item ownership, shared build edits and combat.

## capabilities missing

- construction-placement
- inventory-ownership
- item-interaction-states
- navigation-job-ai
- persistent-state
- production-scheduling
- progression-upgrades
- recipes-crafting
- specialized-traversal
- survival-hazard-systems
- teams-roles-loadouts

**id:** palworld

## aliases

- pal world
- palword
- pals survival
- pokemon with guns
- monster survival like palworld

**category:** steam

**platform:** Steam PC; solo/co-op survival and dedicated servers; capacity described as up to 32 in retrieved overview

## popularity

**evidence:** SteamDB snapshot retrieved 2026-10-26: 49,172 current players; 63,336 24-hour peak; 2,101,867 all-time peak dated 2024-01-27. Separately, SteamCharts (https://steamcharts.com/app/1623730) reports January 2025 peak 208,927, July 2026 peak 956,613 and last-30-days peak 82,413. Its current reading of 0 was rejected as anomalous; sources are not merged into one measurement.

**source:** https://steamdb.info/app/1623730/charts/

**as of:** 2026-10

## routing

### genres

- survival
- crafting
- creature-collector
- coop

### keywords

- capture
- companions
- base workers
- automation
- technology
- bosses
- monster taming

