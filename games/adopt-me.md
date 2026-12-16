# Adopt Me!

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Raise collectible pets through care tasks, trade with other players and furnish a home.

**core loop:** Equip a pet, satisfy its next need with food, a bed, a bath or a trip, earn Bucks and growth, then browse eggs or trades.

**template:** hangout-roleplay

**template status:** exists

**Base template:** hangout-roleplay

**Start instruction:** Start from the hangout-roleplay template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** social-roleplay

**template fit notes:** The candidate social-roleplay supplies town, homes and social interaction; add pet needs, hatching, persistent ownership, pet fusion and secure trading.

## rules

**objective:** Collect and raise pets, complete a desired collection or build a home; no required match victory.

**lose conditions:** No ordinary survival elimination; unfulfilled needs delay rewards/growth. Trading can permanently exchange owned items.

**scoring:** Care tasks award Bucks and pet XP; rarity and growth stages support collecting and Neon/Mega Neon projects.

**round structure:** Persistent town with recurring needs and day/night activities; no fixed rounds in the core game.

### key mechanics

- Hatch eggs and raise pets by completing needs; pets progress Newborn, Junior, Pre-Teen, Teen, Post-Teen, Full Grown.
- Feed, water, wash and rest pets; newer needs include potty, catch, ride and walk.
- Fuse four Full Grown pets of the same species in the Neon Cave to produce one Neon pet.
- Raise four matching Neon pets to Luminous and combine them into a Mega Neon.
- Pet interaction opens care, dress-up, tricks and ride/fly options when applicable; need icons appear above pets/babies.
- Buy furnishings and organize a home; trade pets/items through a two-party confirmation flow rather than dropping ownership on the ground.

## players

**min:** 1

**max:** 35

**mode:** party

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse camera; click pet, need icon, backpack, furniture and trade interfaces. Exact native care shortcuts unknown.

**gamepad:** Exact native menu bindings unknown. Adaptation: sticks move/look, face buttons jump/interact, focused menus for pet care and trade confirmation.

**touch:** Virtual joystick, camera drag and tap pet/need bubbles, backpack, furniture and trade confirmations.

**movement:** Walk/jump; carry pets, use strollers and vehicles; ride/fly eligible pets.

**ai:** Equipped pets follow the owner and run care/trick animations; NPC shops provide eggs/items.

**world:** Social town and activity buildings connected to individually decorated homes and the Neon Cave.

## ui hud

- Bucks balance and shop
- Needs icons above pet/baby
- Pet interaction close-up: needs, dress-up, tricks, ride/fly
- Pet age/XP and inventory/backpack
- Egg hatch result and pet collection/journal
- Trade offers with accept/confirmation screens
- House/build editor and furniture catalog
- Family, avatar/settings and event menus

## ui style

**layout:** Bucks sit upper-right, round menu shortcuts run along the right edge, and the backpack button anchors the lower center. In the revamped UI, need icons float directly above the pet/baby; interacting with a pet brings up a close-up alongside action/needs controls, while backpack, journal and trade panels occupy the center.

**typography:** Friendly rounded sans serif, bold mixed-case headings and large readable numbers; dark text on light cards, little hard-edged decoration; Google Font: Nunito.

**palette:**

- #FFFFFF inventory and dialogue cards (approximate)
- #EE6E89 pink buttons/tabs (approximate)
- #62C7E4 needs and secondary actions (approximate)
- #67BE73 Bucks/accept controls (approximate)
- #F7D968 rewards and highlighted needs (approximate)
- #56515B body text (approximate)

**screens:**

- Welcome/role choice: colorful centered welcome and baby/parent choice before normal town play.
- Pet interaction: close-up pet portrait/view with dress-up, tricks, ride/fly and needs; legacy bubble interaction remains an option.
- Backpack/journal: pale rounded category panels, searchable thumbnail grids and collection silhouettes/rarity information.
- Trade: two side-by-side offer grids, accept state, then a separate safety confirmation stage.
- House editor: top edit controls and a broad furniture catalog, preserving a live view of the room.
- Hatching/age-up: pet-centered reveal or age progress feedback over the world.
- Settings/pause: in-game options and Roblox overlay; no core combat death, level-clear or match-loss screen.

**notes:** Care requests visibly belong to the pet, and the soft rounded panels reinforce its expressive close-up. Use original animals, need icons, reveal art and music; do not copy the Adopt Me logo or recognizable pet designs.

ui sources: https://www.playadopt.me/news/pet-needs-revamp, https://adoptmewiki.com/wiki/guide/, https://www.playadopt.me/news/stormy-ducky-drama-notes

## juice

- New need: a colored icon appears above the pet, giving an immediately readable request; pet expressions/animations reinforce it rather than an alarm HUD.
- Care action: eating, drinking or sleeping animates in the world while the need progresses; use the corresponding gentle action sound.
- Need complete: the need resolves and Bucks/age progress increase with bright positive reward feedback; exact burst timing is unverified.
- Hatch: the egg shakes/transforms through a short reveal beat, exposing the new pet with celebratory sound and rarity information.
- Age up: age/progress information advances with a positive notification; it is a small collecting milestone rather than a combat-level explosion.
- Pet interaction: the camera closes in on the animal when its interactive window opens, making the pet face the main feedback.
- Trade confirm: accepted offers visibly lock/change state before final confirmation; countdown/confirmation feedback makes the transaction deliberate.

**look feel:** Pastel toy-town warmth, expressive original pets and frequent positive reward cues; relaxed social collecting.

**session length:** Unknown measured typical session; care loops recur throughout an open-ended visit.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent care/collection/home session; no survival elimination, required match victory or fixed rounds. Unmet needs delay growth and rewards.
- **name:** GameState; **role:** Shared session elapsed time; custom world clock drives recurring needs and day/night activities.
- **name:** PlayerState; **role:** Player identity; custom account owns Bucks, pet roster, growth and furnishings.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route care, pet selection, dress-up, tricks, ride/fly, furnishing and trade-confirmation input. Ground driving uses possess(ctx, controller, car) + bindVehicleInput.
- **name:** AIController; **derive:** defineAIController; **role:** Possess active pets and follow their owner or care targets; runBehaviorTree drives custom pet behavior. For ground cars, possess WheeledVehicle and use followRacingLine for authored routes, driveTowards for destinations or chaseVehicle for pursuit; navigation/traffic policy stays custom.
- **name:** CharacterActor; **derive:** defineActor; **role:** Derived pets use original character bundles/animations and carry need widgets; care and growth are custom components.

### actors

- **name:** PlayerStart; **role:** Town/home arrival markers.
- **name:** Interactable; **role:** Food/water/bath/bed, pet and Neon Cave interactions through derived onInteract.
- **name:** TriggerBox; **role:** Home and care-activity regions.
- **name:** MeshActor; **role:** Town, home and furniture visuals with fixed collision where needed.
- **name:** TargetPoint; **role:** Pet follow, care-station and cave interaction destinations.
- **name:** AmbientSound; **role:** Town/home ambience.
- **name:** WheeledVehicle; **role:** Use for four-wheel ground driving; possess with PlayerController and bindVehicleInput. Boats, aircraft, mounts and other special traversal remain custom.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Town walking/jumping. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person view, handed to custom mount modes when applicable.
- **name:** worldWidget; **on:** Pet CharacterActor and baby player body; **role:** Care/need icons above the affected pet or baby.
- **name:** audioComponent; **on:** Pet CharacterActor; **role:** Care/trick feedback.
- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root; choose arcade, grippy or drift handling presets rather than bespoke ground-car integration.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera.

### custom

- **what:** Egg hatch and care actions for hunger, thirst, washing, sleep, potty, catch, ride and walk.; **capability:** item-interaction-states
- **what:** Care XP advances Newborn -> Junior -> Pre-Teen -> Teen -> Post-Teen -> Full Grown; Neon growth reaches Luminous.; **capability:** progression-upgrades
- **what:** Consume four Full Grown matching-species pets to create one Neon; four matching Luminous Neon pets create one Mega Neon.; **capability:** recipes-crafting
- **what:** Pet/item roster and two-party confirmed trades with atomic ownership transfer.; **capability:** inventory-ownership
- **what:** Care tasks award Bucks; validate furnishing and item purchases.; **capability:** currency-transactions
- **what:** Place purchased furnishings within an owned home.; **capability:** construction-placement
- **what:** Pet dress-up, tricks and character appearance attachments.; **capability:** avatar-customization
- **what:** Eligible pet riding/flying with player possession and dismount transitions.; **capability:** vehicle-controllers
- **what:** Pet follow and care-station behavior rather than automatic combat AI.; **capability:** agent-behavior
- **what:** Save pets, eggs, growth, Bucks, trades and decorated homes.; **capability:** persistent-state
- **what:** Schedule recurring needs and day/night activities without core match rounds.; **capability:** world-calendar-scheduling
- **what:** Support the 35-player shared session with interest management and synchronized visible actors.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Bucks balance and shop; Needs icons above pet/baby; Pet interaction close-up: needs, dress-up, tricks, ride/fly; Pet age/XP and inventory/backpack; Egg hatch result and pet collection/journal; Trade offers with accept/confirmation screens; House/build editor and furniture catalog; Family, avatar/settings and event menus. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places town/home PlayerStarts, care and fusion Interactables, activity TriggerBoxes, follow TargetPoints, home meshes and ambience; custom pet roster spawns the active pet. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 35-player realtime social state, pet following and vehicles; low-rate needs/economy; persistent inventory with atomic trade/fusion transactions.

**ip note:** Avoid Adopt Me branding, recognizable pet species designs, house layouts, item artwork and music; create original animals and town.

## gsplat fit

**score:** 4

**why:** Town interiors work well, while stylized pets and flexible clothing require dynamic character assets separate from the capture.

**adaptation:** Use a captured village and cozy home interior, add original animated companion animals, furniture anchors and activity stations.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- Interactable
- TriggerBox
- MeshActor
- TargetPoint
- AmbientSound
- characterMovement
- cameraArm
- worldWidget
- audioComponent

### missing

- Egg hatch and care actions for hunger, thirst, washing, sleep, potty, catch, ride and walk.
- Care XP advances Newborn -> Junior -> Pre-Teen -> Teen -> Post-Teen -> Full Grown; Neon growth reaches Luminous.
- Consume four Full Grown matching-species pets to create one Neon; four matching Luminous Neon pets create one Mega Neon.
- Pet/item roster and two-party confirmed trades with atomic ownership transfer.
- Care tasks award Bucks; validate furnishing and item purchases.
- Place purchased furnishings within an owned home.
- Pet dress-up, tricks and character appearance attachments.
- Eligible pet riding/flying with player possession and dismount transitions.
- Pet follow and care-station behavior rather than automatic combat AI.
- Save pets, eggs, growth, Bucks, trades and decorated homes.
- Schedule recurring needs and day/night activities without core match rounds.
- Support the 35-player shared session with interest management and synchronized visible actors.

## capabilities missing

- avatar-customization
- construction-placement
- currency-transactions
- inventory-ownership
- item-interaction-states
- progression-upgrades
- recipes-crafting
- world-calendar-scheduling

**id:** adopt-me

## aliases

- adopt me
- adoptme
- adopt me pets
- adopt a pet
- adote me
- adoptame

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 239,720 concurrent players (rank 4); 45,222,982,052 lifetime visits (rank 4) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- roleplay
- collection
- simulation

### keywords

- pets
- care tasks
- eggs
- neon fusion
- trading
- houses
- Bucks

