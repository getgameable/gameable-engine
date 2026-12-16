# Lethal Company

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A disposable crew raids abandoned moon facilities for scrap before the ship leaves and an escalating company quota comes due.

**core loop:** Enter a facility, scan a room, carry scrap toward the exit, warn friends about a creature and decide whether another trip is worth the dwindling daylight.

**template:** horror-coop

**template status:** exists

**Base template:** horror-coop

**Start instruction:** Start from the horror-coop template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** horror-coop

**template fit notes:** Candidate family supplies the scavenge-and-escape premise; add ship operator tools, day/deadline economy, terminal shop, scrap inventory and distinct creature counterplay.

## rules

**objective:** Sell sufficient scrap to meet the current profit quota before its deadline; reinvest credits and continue through increasing quotas.

**lose conditions:** Missing the quota ends the run with the crew dismissed; monsters, falls and environmental hazards kill individual crew. Leaving people behind loses them; a full crew death also loses stored ship scrap.

**scoring:** Scrap has credit values; the company buying percentage rises toward deadline day. Death fines reduce credits and recovering bodies mitigates them. Exact quota growth and fine formulas unknown.

**round structure:** Repeated moon landing days, a quota deadline and company selling trips; the HUD counts down days left. Day-count conventions differ across guides; use the displayed deadline rather than hard-code an unverified cycle length.

### key mechanics

- Base game supports 1-4 workers; someone can remain on the ship to monitor and support the team.
- A ship terminal selects destinations and purchases equipment; higher-risk moons can offer better scrap.
- Finite carry space, heavy two-handed items and stamina limit how much a worker can haul at once.
- A scanner identifies nearby objects and values; darkness requires lights and navigation memory.
- Proximity speech fades with distance; walkie-talkies support separated crew and a ship operator can monitor routes.
- Outdoor danger increases through the day; the ship's departure deadline forces extraction decisions.
- Sell scrap at the company location, buy tools and keep enough resources for the next quota.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** WASD move, mouse look, E interact, right mouse scan, wheel select held item, G drop, Space jump, Shift sprint, crouch and voice buttons; current full default binding set unknown.

**gamepad:** Proposed: sticks move/look, face button interact/jump, triggers use/scan, shoulders cycle slots, d-pad radio; keyboard-like terminal needs a panel.

**touch:** Proposed: dual sticks, scan/use/drop buttons, inventory strip and a destination/shop terminal panel; tiny dark targets need interaction assistance.

**movement:** walk/sprint/crouch/jump with stamina and carried-weight constraints

**ai:** Different creatures patrol facilities or outdoors and react to sight, sound and player behavior; avoid implementing all monsters as identical chasers.

**world:** Ship hub, outdoor moon terrain, entrance and fire-exit links to branching industrial interiors, plus separate company sell destination.

## ui hud

- Health feedback, stamina and carried weight
- Held-item slots and battery charge where applicable
- Scan labels and scrap values
- Outdoor clock and danger feedback
- Quota, credits and days-left monitors
- Terminal destination/store/bestiary screens
- Ship crew monitor and player status
- Daily haul, death deductions and performance results
- Lobby, settings and dismissal screen

## ui style

**layout:** Helmet overlay places a small body silhouette and curved orange health/yellow stamina graphics upper-left, with carried weight nearby; orange outdoor time/day graphic sits near the upper-middle. Four blue-outlined inventory slots run bottom-centre, key prompts sit upper-right, blue chat sits lower-left and scanning places circular labels on objects; quota/deadline and radar live on ship monitors rather than permanent HUD panels.

**typography:** Small rough monospaced terminal lettering and narrow uppercase labels with pixel aliasing/scanline degradation; Google Font: Share Tech Mono.

**palette:**

- #E89035 helmet health/clock outline
- #E6D653 stamina and emphasis
- #6D80D6 inventory/chat outlines
- #69C96E scrap labels and terminal text
- #C85145 creature scan warnings
- #101815 monitor backgrounds

**screens:**

- Title/lobby: stark distressed title and sparse host/join server lists and settings.
- Ship terminal: physical green-on-black command-line monitor for destinations, store and bestiary, with typed confirmation prompts.
- Ship monitors: radar tracks selected crewmate; separate green-text screens show quota progress and days remaining.
- Scan: blue pulse briefly reveals green scrap labels/values, red creature labels and blue location labels.
- Pause: simple text list and crew/options panels over dimmed helmet view.
- Death/spectate: death notice then spectator camera with teammate names and controls.
- Daily report: dark translucent performance sheet lists crew status, recovered value and penalties.
- Quota failure: employer dismissal notice and airlock ejection replace an ordinary retry modal.

**notes:** Crooked helmet graphics and real CRT screens make information feel like cheap work equipment; avoid adding mod-only numeric health or monster radars. Invent company identity, suits, terminal prose, moons, creatures and all sounds.

ui sources: https://lethal-company.fandom.com/wiki/Scanner, https://lethal-company.fandom.com/wiki/Monitors, https://store.steampowered.com/app/1966720/

## juice

- Scan: blue wave and electronic pulse briefly brighten the dark view; colored circular labels attach to scrap, entities and exits.
- Pickup: scrap moves visibly into the hands, weight/slots update and the object supplies its own clunk or rattle.
- Heavy haul: slower motion and shortened sprint rhythm make weight tangible; metallic objects collide noisily with surroundings.
- Battery warning: flashlight/radio meter drains and device flickers or stops, with handling/electrical sounds.
- Damage: view jolts, blood/red feedback and a more injured body indicator accompany impact and pain audio.
- Death: abrupt attack/fall and death overlay silence normal participation, then spectator view reveals surviving crew.
- Return/report: ship engines and closing doors mark departure; report rows and penalties reveal with interface sounds.
- Sale/quota: delivery-counter sounds and credited total confirm a sale; reaching quota advances the deadline, while failure triggers alarm and physical ejection.

**look feel:** Grainy industrial horror, cheap company equipment and distorted radio speech; slow searching gives way to frantic return trips and deadpan workplace comedy.

**session length:** unknown: sources do not establish a typical landing or multi-quota session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run 1-4-worker landing days, ship return, company sales and purchases against the displayed quota deadline. Missing quota dismisses crew and ends run; deaths/abandonment remove workers, and full crew death loses stored ship scrap.
- **name:** GameState; **role:** Displayed days-left deadline, quota, credits, buying percentage and ship scrap; no hard-coded unverified day-cycle length, fine formula or quota growth.
- **name:** PlayerState; **role:** Alive/dead state, stamina, finite carried slots, weight, two-handed occupancy and equipment battery.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Walk/sprint, carry/use equipment, scan, interact with doors/terminal, select destinations and support crew from ship.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** AIController; **derive:** defineAIController; **role:** runBehaviorTree for facility/outdoor monsters using sensing and day danger state.
- **name:** Spectator; **role:** Dead-worker spectating with restricted communication and no ordinary equipment interaction.

### actors

- **name:** PlayerStart; **role:** 1-4 worker ship spawns.
- **name:** Pickup; **role:** Tools and scrap item acquisition backed by custom weighted inventory; no automatic unlimited carrying.
- **name:** Interactable; **role:** Ship terminal, company sale point and departure/use endpoints.
- **name:** Door; **role:** Facility and ship access.
- **name:** NavigationBounds; **role:** Authored/baked routes within generated facility rooms.
- **name:** TriggerBox; **role:** Ship cargo/return and moon transition bounds.
- **name:** DamageVolume; **role:** Configured environmental interval damage; not the quota evaluator.
- **name:** AmbientSound; **role:** Moon and facility ambience.
- **name:** MeshActor; **role:** Fixed room modules and ship shell.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** Custom monster actor; **role:** Sight/hearing input; custom voice/radio audio stimuli.
- **name:** cameraComponent; **on:** CharacterActor; **role:** First-person navigation and scanner aim.
- **name:** worldWidget; **on:** Interactable; **role:** Terminal/use prompts.

### custom

- **what:** Finite carry slots, weighted stamina burden and two-handed equipment; scrap transfers into persistent ship cargo.; **capability:** inventory-ownership
- **what:** Stamina, equipment batteries, outdoor danger escalating with day clock and departure deadline.; **capability:** survival-hazard-systems
- **what:** Ship destination/shop terminal, scanner object/value identification and remote crew monitoring.; **capability:** tactical-status-ui
- **what:** Landing-day clock, displayed quota deadline, increasing company buying percentage and timed ship departure.; **capability:** world-calendar-scheduling
- **what:** Quota sales, credits, tool purchases, death fines mitigated by body recovery; quota/fine formulas remain configurable unknowns.; **capability:** currency-transactions
- **what:** Quota-run ship scrap, credits, destinations and equipment; full wipe clears stored scrap and quota failure ends run.; **capability:** persistent-state
- **what:** Seeded modular moon facility assembly with navigable connected rooms.; **capability:** procedural-level-assembly
- **what:** Proximity speech, walkie-talkie channels and sound/voice stimuli for monsters.; **capability:** voice-chat-policies
- **what:** Moon/facility monster detection, pursuit and lethal encounters.; **capability:** agent-behavior

**hud:** matchSummary() plus: Health feedback, stamina and carried weight; Held-item slots and battery charge where applicable; Scan labels and scrap values; Outdoor clock and danger feedback; Quota, credits and days-left monitors; Terminal destination/store/bestiary screens; Ship crew monitor and player status; Daily haul, death deductions and performance results; Lobby, settings and dismissal screen

**level:** src/level.json places ship PlayerStart, terminal/sale Interactable, return/cargo TriggerBox, doors, fixed facility modules, NavigationBounds, hazard DamageVolume and AmbientSound; custom assembly populates jobs. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Four-player realtime movement, authoritative loot and monster state, ship controls, separated local/radio voice, dead-player spectating and persistent host run.

**ip note:** Avoid original company branding, suit/helmet design, moon names, creature designs, terminal text and sounds; use an original salvage employer and setting.

## gsplat fit

**score:** 5

**why:** Photoreal industrial captures naturally support exploration horror and a contrast between familiar corridors and moving creatures.

**adaptation:** Capture warehouse interiors and an exterior yard, add authored doors and collision, place modular scrap and monsters, and make each landing an authored or remixed route.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- Spectator
- PlayerStart
- Pickup
- Interactable
- Door
- NavigationBounds
- TriggerBox
- DamageVolume
- AmbientSound
- MeshActor
- senses
- cameraComponent
- worldWidget
- characterMovement

### missing

- Finite carry slots, weighted stamina burden and two-handed equipment; scrap transfers into persistent ship cargo.
- Stamina, equipment batteries, outdoor danger escalating with day clock and departure deadline.
- Ship destination/shop terminal, scanner object/value identification and remote crew monitoring.
- Landing-day clock, displayed quota deadline, increasing company buying percentage and timed ship departure.
- Quota sales, credits, tool purchases, death fines mitigated by body recovery; quota/fine formulas remain configurable unknowns.
- Quota-run ship scrap, credits, destinations and equipment; full wipe clears stored scrap and quota failure ends run.
- Seeded modular moon facility assembly with navigable connected rooms.
- Proximity speech, walkie-talkie channels and sound/voice stimuli for monsters.
- Moon/facility monster detection, pursuit and lethal encounters.

## capabilities missing

- agent-behavior
- currency-transactions
- inventory-ownership
- item-interaction-states
- objective-scoring
- procedural-level-assembly
- survival-hazard-systems
- tactical-status-ui
- voice-chat-policies
- world-calendar-scheduling

**id:** lethal-company

## aliases

- lethal
- lethalcompany
- lethal co
- company game
- compañía letal
- companhia letal
- a game like lethal company

**category:** friendslop

**platform:** Steam (Windows), base four-player game without lobby mods

## popularity

**evidence:** 240,817 all-time peak concurrent Steam players, 3 December 2023; rank 5 of this selection by Steam peak

**source:** https://steamdb.info/app/1966720/charts/

**as of:** 2026-10

## routing

### genres

- horror
- coop
- survival

### keywords

- scrap
- quota
- moons
- ship
- terminal
- proximity voice
- extraction

