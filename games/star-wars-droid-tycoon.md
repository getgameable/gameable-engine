# Star Wars Droid Tycoon

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A workshop tycoon about assembling robots, assigning them work and missions, and expanding production.

**core loop:** Find a blueprint, craft a robot, assign it to earning or a mission, collect credits and buy workshop upgrades.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** Tycoon-sim provides earning, unlocks and upgrades; add blueprint crafting, robot task assignments and companion following.

## rules

**objective:** Build a larger workshop and collect robot types; no final win state published.

**lose conditions:** No advertised match elimination; crafting failures, mission losses and bankruptcy rules unknown.

**scoring:** Credits from working robots; unlock/collection progress; exact costs, rates and mission rewards unknown.

**round structure:** Continuous workshop growth; mission durations and persistence details unknown.

### key mechanics

- Blueprint pickups unlock robot construction.
- Crafted robots can work to earn credits.
- Send robots on missions.
- Keep a chosen creation alongside the player.
- Upgrade and expand the workshop; full production recipe tree unknown.

## players

**min:** unknown

**max:** 6

**mode:** solo

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** Working robot and companion behavior is advertised; mission navigation/combat details unknown.

**world:** Workshop plots, blueprint pickup locations and expansion areas; missions may be off-screen, presentation unknown.

## ui hud

- Proposed HUD: credits, blueprint inventory, robot collection, recipe and missing ingredients, craft interaction, work/mission assignments and status, upgrade costs, companion selection.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Credits and their multiplier sit lower-left above a compact portrait/name/health-shield card; the selected companion appears beside it, XP at bottom-center and the equipment hotbar lower-right. Selecting a droid opens a tall charcoal card slightly left of center with a large portrait/income header, stacked action rows and a grey Close button; a white-topped explanatory tooltip opens to its right.

**typography:** Very heavy italic geometric sans serif for droid names, action headings and currency, mostly uppercase, with small upright supporting text; white with dark shadow in the HUD and black on yellow buttons; Google Font: Montserrat.

**palette:**

- #FFFFFF HUD amounts and tooltip headers (approximate screenshot match)
- #484848 droid-card background (approximate screenshot match)
- #F6D500 available action rows and coin emphasis (approximate screenshot match)
- #929292 inactive rows and Close button (approximate screenshot match)
- #141414 tooltip body and button text (approximate screenshot match)
- #9D00EF rarity/class badge accent (approximate screenshot match)

**screens:**

- Workshop entry: small starting factory, claim/work prompts and visible production stations rather than a combat-ready screen.
- Blueprint/craft: blueprint/droid details and depot crafting state; carried blueprints identify the correct droid.
- Droidex: collection interface with droid portraits/variants and navigation controls.
- Droid actions: portrait and income at the top of a tall charcoal card, then Work, Companion, Lounge, Customize and Sell rows; yellow rows contrast with grey unavailable rows and an adjacent tooltip explains the hovered action.
- Sell confirmation: confirmation panel includes the specific droid icon.
- Mission: assignment/status interface, timed world-event objectives and a result rating out of four stars; Protocol Crate Ready! notification follows eligibility.
- Rebirth/upgrades: requirements, credit multipliers and permanent benefits; event icons may add temporary credit/chip boosts.
- Pause/death: Fortnite system menu and normal recovery where combat applies; core factory progression has no single final victory.

**notes:** The observed droid card uses a large portrait, heavy italic lettering and yellow action rows, while production labels remain attached to machines. Screenshots represent particular versions; replace all Lucasfilm/Disney droids, names, logos, voices, music and FOAD/Fortnite assets with original machines.

ui sources: https://x.com/PhillSnerdsFN/status/2051809990789513342, https://fortnite.fandom.com/wiki/Droid_Tycoon, https://allthings.how/fortnite-droid-tycoon-how-to-get-and-use-protocol-droids/

## juice

- Mine scrap: repeated pickaxe strikes produce native sparks/impact sounds and credits; the regenerating node makes the short repeat cycle explicit.
- Pick blueprint: the carried object and its droid-name label identify the recipe, with a pickup cue.
- Craft: depot progress resolves into a physical droid; the appearance and updated collection state provide the payoff, exact fabrication sting unverified.
- Assign worker: the droid takes a visible station position and contributes credits; production numbers above it indicate output.
- Collect credits: the wallet advances after collection with native/custom transaction feedback; exact particle amount unverified.
- Companion: the selected droid follows the avatar, giving ownership a persistent physical expression and model-dependent mechanical audio.
- World mission: timer/objective changes structure the action; the ending screen reports up to four stars before returning to base.
- Crate ready: the HUD explicitly announces Protocol Crate Ready!, then opening the crate grants a blueprint reveal.
- Upgrade/rebirth: credit/chip totals and multipliers change; droid variant portraits/labels make the increased value visible.

**look feel:** Busy science-fiction workshop and collection satisfaction; use original machine hums and readable production stations.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 6 seats with continuous workshop growth and robot collection; no advertised elimination or final win. Craft failures, bankruptcy, mission losses and durations remain unknown.
- **name:** GameState; **role:** Workshop plots, active station/mission status and expansion availability.
- **name:** PlayerState; **role:** Credits, unlocked blueprints, owned robots, upgrades and selected companion.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.
- **name:** AIController; **derive:** defineAIController; **role:** Possess each original robot; use runBehaviorTree and navigation for station travel or companion following; custom job selection supplies targets. No assumed on-screen mission combat.

### actors

- **name:** PlayerStart; **role:** Workshop plot entry points for up to 6 players.
- **name:** MeshActor; **role:** Workshop benches, plot slots and expansion scenery with fixed collision.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Pickup; **role:** Blueprint pickup; onPickedUp unlocks a recipe in custom blueprint inventory; repeat pickup policy unknown.
- **name:** Interactable; **role:** Craft, assign work/mission, select companion and upgrade/expand stations; onInteract delegates validation to custom systems.
- **name:** TargetPoint; **role:** Tagged station slots and companion/workshop destinations.
- **name:** NavigationBounds; **role:** Bake accessible workshop paths with halfExtents over plot floors; cellSize/agentRadius fit the original robot bodies.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** worldWidget; **on:** Interactable (workshop station); **role:** World-space station earnings, recipe needs and mission status.

### custom

- **what:** Blueprint unlocks and recipe validation/ingredient consumption for robot crafting; full recipe tree unknown.; **capability:** recipes-crafting
- **what:** Owned robot collection and selected companion, tied to the owning player.; **capability:** inventory-ownership
- **what:** Work assignments, credit generation and production rates; earnings/costs unknown.; **capability:** production-scheduling
- **what:** Mission assignment and resolution/reward workflow; presentation, duration and loss rules unknown.; **capability:** mission-puzzle-graphs
- **what:** Select robot work slots and companion-follow targets for AIController navigation.; **capability:** navigation-job-ai
- **what:** Workshop upgrades and plot expansion unlocks; exact costs and effects unknown.; **capability:** progression-upgrades
- **what:** Workshop/robot/credit save adapter; persistence scope and cadence require verification.; **capability:** persistent-state

**hud:** matchSummary() progression summary plus credits, blueprint/robot collection, recipe ingredients, craft actions, job/mission status, upgrade costs and companion selection.

**level:** src/level.json places workshop MeshActors/BlockingVolumes, plot PlayerStarts, blueprint Pickups, station Interactables, tagged TargetPoints and NavigationBounds. Crafting spawns original robot representations derived with defineActor, controlled by AIController. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 6 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use Star Wars Droid Tycoon only as a reference/search label. Do not ship its title, creator branding (foad), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters. Star Wars, Disney/Lucasfilm droid designs, names, logos, sounds and story material require separate rights; Fortnite creator licensing does not transfer to Gizmo.

## gsplat fit

**score:** 4

**why:** A real captured workshop naturally supplies benches and industrial atmosphere; robots and expanding stations must remain separate dynamic assets.

**adaptation:** Capture a garage; fill clear station slots with original small utility robots and display mission status on world-space boards.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- MeshActor
- BlockingVolume
- Pickup
- Interactable
- TargetPoint
- NavigationBounds
- characterMovement
- cameraArm
- cameraComponent
- worldWidget

### missing

- Blueprint unlocks and recipe validation/ingredient consumption for robot crafting; full recipe tree unknown.
- Owned robot collection and selected companion, tied to the owning player.
- Work assignments, credit generation and production rates; earnings/costs unknown.
- Mission assignment and resolution/reward workflow; presentation, duration and loss rules unknown.
- Select robot work slots and companion-follow targets for AIController navigation.
- Workshop upgrades and plot expansion unlocks; exact costs and effects unknown.
- Workshop/robot/credit save adapter; persistence scope and cadence require verification.

## capabilities missing

- inventory-ownership
- mission-puzzle-graphs
- navigation-job-ai
- persistent-state
- production-scheduling
- recipes-crafting

**id:** star-wars-droid-tycoon

## aliases

- droid tycoon
- star wars tycoon
- robot workshop tycoon
- 7865-8305-9184

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 15,457 players right now in retrieved island-page snapshot; 124,592 all-time peak on 2026-05-09. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/7865-8305-9184

**as of:** 2026-10

## routing

### genres

- tycoon
- simulator
- collection

### keywords

- blueprints
- robots
- droids
- workshop
- missions
- credits

