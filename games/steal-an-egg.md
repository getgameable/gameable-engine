# Steal An Egg

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Train speed, steal guarded eggs, escape home and hatch money-producing pets.

**core loop:** Collect pet income, train on your treadmill, run to a stronger biome, grab an egg and flee to hatch it at your base.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** The candidate tycoon-sim supplies earning and upgrade progression; add weighted carrying, guardian pursuit, hatching and player egg theft. It is not a built template.

## rules

**objective:** Build a collection of increasingly valuable pets and enough speed to retrieve rarer eggs; there is no final match victory.

**lose conditions:** A guardian catching you interrupts the egg run; other players can steal eggs. Exact death, recovery and egg-loss timing is unknown.

**scoring:** Pets produce cash per second; cash upgrades the base and treadmill; Speed gates practical escape range. Egg rarity, size and mutations distinguish catches.

**round structure:** Persistent progression with repeated out-and-back theft runs and training intervals; no fixed round timer.

### key mechanics

- Stealing an egg starts a guardian chase; return along the corridor to your base before it catches you.
- Egg weight slows the return, so reaching a nest does not guarantee a successful escape.
- Hatch recovered eggs into pets that generate money; spend that income on better training and base capacity.
- Standing on a treadmill raises Speed; stronger training lets you attempt farther biomes.
- Other players can steal eggs too; the official description explicitly includes player theft. Exact PvP protection rules are unknown.

## players

**min:** 1

**max:** 7

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse look and click UI; interact with eggs, hatch slots and treadmill prompts. Exact native interaction key unknown.

**gamepad:** Native console support is listed; exact action bindings unknown. Adaptation: sticks move/look, face button jump/interact, trigger confirm.

**touch:** Virtual joystick, drag camera, jump and contextual steal/hatch buttons; tap treadmill/base upgrades.

**movement:** Walk/run/jump with upgradeable speed and slower egg carrying.

**ai:** Pet guardians chase the egg carrier; owned pets supply passive income.

**world:** A safe base area connected to a long corridor of increasingly dangerous biomes, nests and guardians.

## ui hud

- Cash balance and pet income per second
- Speed counter and training feedback
- Egg carry indicator and guardian warning
- Biome speed requirement/recommendation signage
- Pet slots, hatch prompts, rarity/size/mutation reveal
- Base and treadmill upgrade shops
- Pet collection/inventory and settings

## ui style

**layout:** Typical desktop presentation: bold cash and Speed readouts down the left with colorful shop/index shortcuts; numbered equipment slots sit bottom-center. Egg names, rarity, weight and hatch countdowns float over nests and base slots, while biome requirement signs sit in the world; rare-spawn notices cross the upper screen.

**typography:** Heavy rounded sans serif, white with thick dark outlines on counters and floating labels, mixed-case menu copy; Google Font: Fredoka.

**palette:**

- #FFFFFF outlined labels and counters (approximate)
- #202020 text outlines and panel backing (approximate)
- #65E942 cash and affordable upgrades (approximate)
- #FFD34E rarity/reward emphasis (approximate)
- #E94949 close and danger accents (approximate)

**screens:**

- Arrival/tutorial: spawn directly into the bright base area with short steal/train instructions rather than an arcade title screen.
- Index/inventory: centered creature tile grid, rarity labels and claimable discovery rewards; closed with a corner X.
- Training/upgrades: treadmill and pen prompts beside the relevant station, with price and improvement; larger purchase panels cover the middle.
- Hatching: countdown over a placed egg, followed by the pet and its income/rarity information.
- Sell confirmation: central question with Yes! and cancel choices; an empty-handed attempt instead gives a short dismissible message.
- Caught/retry: return to the theft loop; a separate scored game-over/results screen is not established.
- Pause/settings: Roblox system overlay and in-experience settings; the shared world continues.

**notes:** Its defining hierarchy is oversized collectible labels, visible egg timers and a constantly rising Speed statistic. Palette and peripheral positions are approximate; do not copy its title, creatures, egg artwork, interface icons or recorded sounds.

ui sources: https://allthings.how/steal-an-egg-every-pet-and-how-to-get-them/, https://allthings.how/steal-an-egg-beginner-guide-biomes-speed-and-pets-explained/, https://allthings.how/steal-an-egg-on-roblox-how-to-sell-eggs-for-money/

## juice

- Train: the avatar runs on a treadmill while Speed increments; recurring gain text supplies visual rhythm, with exact training sounds unverified.
- Steal: the egg becomes a large carried object and the guardian wakes/chases; movement and proximity convey danger, with chase audio varying by guardian.
- Carry: the oversized egg visibly obstructs part of the avatar and slows the escape; footsteps continue rather than a separate score sequence.
- Get caught: the guardian interrupts the run and can fling the egg away; collision/attack feedback is abrupt, with exact camera and sound treatment unverified.
- Hatch: the egg gives way to a pet reveal with rarity and earning labels; use a short reveal beat, but exact particles and sting are unverified.
- Discover: the Index gains a new tile and claimable Money/Speed rewards; claimed counters rise, with no verified fixed jingle.
- Rare spawn: an on-screen announcement interrupts routine training to direct attention to a valuable egg; exact warning audio is unverified.

**look feel:** Bright oversized eggs, toy pets and exaggerated sprint escapes; quiet training alternates with frantic chases.

**session length:** Unknown measured typical session; persistent, with short theft attempts and potentially long training periods.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent theft/training session with no final victory or fixed rounds; guardian capture interrupts a run; leave unverified death and egg-loss timing configurable.
- **name:** GameState; **role:** Shared session lifecycle and elapsed time; custom base/egg state is separate from built-in match fields.
- **name:** PlayerState; **role:** Player identity and session statistics; custom account state owns cash, Speed, pets and base capacity.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route movement, egg interaction, hatch, treadmill and upgrade actions from each supported input scheme.
- **name:** AIController; **derive:** defineAIController; **role:** Possess guardians and follow navigation paths toward the thief; runBehaviorTree drives custom chase/catch states.
- **name:** CharacterActor; **derive:** defineActor; **role:** Derived guardians use character bundles and animation clips; behavior belongs to the AI controller.

### actors

- **name:** PlayerStart; **role:** Base return/spawn markers.
- **name:** TargetPoint; **role:** Nest, biome and guardian patrol/return destinations.
- **name:** Interactable; **role:** Egg theft, hatching and base/treadmill upgrades via derived onInteract; prompts describe the current action.
- **name:** TriggerBox; **role:** Base delivery and treadmill occupancy enter/exit events.
- **name:** MeshActor; **role:** Nest, base, treadmill and corridor scenery; collision=block with authored halfExtents for fixed obstacles.
- **name:** NavigationBounds; **role:** Bake traversable chase corridors and biome paths.
- **name:** AmbientSound; **role:** Loop corridor/base ambience using manifest sound ids.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Walking/jumping collision; custom carrying and Speed logic modifies movement. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** Guardian CharacterActor; **role:** Detect nearby runners; custom theft event starts the chase.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow camera clearance.
- **name:** audioComponent; **on:** Guardian CharacterActor; **role:** Chase/capture cues.
- **name:** worldWidget; **on:** Custom egg and pet actors; **role:** Display rarity, weight, mutation and pet income.

### custom

- **what:** Guardian chase after theft, pursuit and catch interruption; unknown recovery timing remains data-driven.; **capability:** agent-behavior
- **what:** Egg carrying, player theft, base delivery and hatch-to-pet ownership transitions.; **capability:** inventory-ownership
- **what:** Owned pets generate cash per second after hatching.; **capability:** production-scheduling
- **what:** Treadmill occupancy raises Speed; cash upgrades training and base capacity; egg weight slows the return.; **capability:** progression-upgrades
- **what:** Validate cash income and upgrade spending atomically.; **capability:** currency-transactions
- **what:** Biome nests, egg rarity/size/mutations, pet yields and training curves; no invented PvP protection policy.; **capability:** configurable-content-tables
- **what:** Save and restore collection, cash, Speed and purchased base/training upgrades.; **capability:** persistent-state

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Cash balance and pet income per second; Speed counter and training feedback; Egg carry indicator and guardian warning; Biome speed requirement/recommendation signage; Pet slots, hatch prompts, rarity/size/mutation reveal; Base and treadmill upgrade shops; Pet collection/inventory and settings. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places each base PlayerStart, return/treadmill TriggerBoxes, nest Interactables, biome TargetPoints, fixed corridor MeshActors, navigation bounds and ambient audio; custom actors hold eggs and pets. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime movement and guardian pursuit for 7 players; server-authoritative carry/steal/hatch ownership, low-rate income updates and persistent saves.

**ip note:** Avoid the Steal An Egg title, pet models, guardian designs, UI and sound recordings; use original creatures and egg art.

## gsplat fit

**score:** 3

**why:** A photographed corridor or park supports the escape loop, but enormous speed and collectible pets need readable dynamic overlays.

**adaptation:** Use a captured zoo trail with invisible collision and original animated guardians; keep pets, eggs and treadmill as separate mesh actors.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- TargetPoint
- Interactable
- TriggerBox
- MeshActor
- NavigationBounds
- AmbientSound
- characterMovement
- senses
- cameraArm
- audioComponent
- worldWidget

### missing

- Guardian chase after theft, pursuit and catch interruption; unknown recovery timing remains data-driven.
- Egg carrying, player theft, base delivery and hatch-to-pet ownership transitions.
- Owned pets generate cash per second after hatching.
- Treadmill occupancy raises Speed; cash upgrades training and base capacity; egg weight slows the return.
- Validate cash income and upgrade spending atomically.
- Biome nests, egg rarity/size/mutations, pet yields and training curves; no invented PvP protection policy.
- Save and restore collection, cash, Speed and purchased base/training upgrades.

## capabilities missing

- agent-behavior
- authoritative-network-validation
- configurable-content-tables
- currency-transactions
- inventory-ownership
- item-interaction-states
- progression-upgrades

**id:** steal-an-egg

## aliases

- steal an egg
- steal a egg
- egg stealing simulator
- steal eggs and hatch pets
- roube um ovo

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 870,250 concurrent players (rank 1); 9,556,140,371 lifetime visits (rank 17) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- simulation
- collection
- survival

### keywords

- eggs
- pets
- treadmill
- speed training
- guardian chase
- hatching
- stealing

