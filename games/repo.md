# R.E.P.O.

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A team carefully hauls breakable valuables out of monster-filled buildings using physics grabs and a cart.

**core loop:** Locate loot, grab and rotate it through a doorway, load the cart, keep quiet around a monster, then deliver a load to an extractor.

**template:** horror-coop

**template status:** exists

**Base template:** horror-coop

**Start instruction:** Start from the horror-coop template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** horror-coop

**template fit notes:** Candidate family matches scavenging, monsters and proximity voice; add two-handed-feeling physics grabs, shared carts, impact-to-value damage, sequential extractors and intermission shopping.

## rules

**objective:** Complete every required extraction point's displayed value target, return to the truck, buy upgrades and survive harder jobs.

**lose conditions:** Monsters and hazards kill players; a team wipe ends the run. Breaking loot removes value and may leave insufficient safe cargo to complete the job.

**scoring:** Extracted valuables become shared purchasing power; impacts reduce an object's sale value. Use the displayed targets and remaining extraction count; exact quota scaling formula unknown.

**round structure:** A sequence of looting jobs separated by service-station shopping; later jobs require multiple extraction points before truck departure.

### key mechanics

- 1-6 players use a physics grab tool rather than an instant abstract pickup inventory for valuables.
- Objects have mass and fragile geometry: heavy pianos need teamwork while small ceramics break if knocked around.
- Cart cargo has a displayed total; the cart and objects must be placed inside the extraction area to count.
- Activate and satisfy extraction points in sequence; collecting the overall-looking amount in a cart alone does not finish the level.
- After the final extraction, physically return to the truck and confirm departure; monsters can still threaten the escape.
- Proximity speech, sound-sensitive encounters and physical collision make carrying together risky; shop between jobs for equipment and upgrades.

## players

**min:** 1

**max:** 6

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse look, hold left mouse physics-grab, wheel adjust distance, E interact, Space jump, crouch/sprint buttons, Tab map; native rotation binding unknown.

**gamepad:** Proposed: sticks move/look, trigger hold grab, shoulder plus stick rotate, face buttons jump/interact, map button.

**touch:** Proposed: dual sticks, hold-to-grab, separate distance/rotation sliders and cart interaction; precision hauling needs generous targets.

**movement:** walk/run/crouch/jump with force-based object carrying and wheeled cart pushing

**ai:** Monsters patrol and react through distinct sight, noise or proximity behaviors; attacks disrupt players and physics props.

**world:** Haunted multilevel interiors with connected rooms, stairs, tight doorways, loot spawns, extraction pads and a truck entrance.

## ui hud

- Health and sprint stamina
- Grab reticle and interaction cues
- Loot value label and cart value display
- Required value and remaining extraction counter
- Map with loot, extraction and return information
- Truck departure interaction
- Shop equipment/upgrades and shared funds
- Lobby, settings and failed-run state

## ui style

**layout:** Large lime health numerals with a plus symbol and yellow stamina/lightning readout sit top-left; cyan/green haul-versus-quota money and orange extraction counts sit top-right. Tiny numbered equipment slots sit bottom-centre, grab reticle/tether and object-value labels appear at the centre of attention, and the cart/extraction machine carry their own physical value displays.

**typography:** Tall condensed block sans serif with deliberately degraded chromatic edges, bright numerals and compact uppercase labels; Google Font: Teko.

**palette:**

- #8FE54B health/positive value readouts
- #F0DD3B stamina and interaction emphasis
- #5EDBD5 haul/quota money
- #EB8E3D extraction counts
- #191B1C dark menu surfaces
- #E85145 damage/invalid extraction warnings

**screens:**

- Title/lobby: dark industrial presentation with simple high-contrast lists, room setup and robot customization.
- Level/map: sparse glowing counters; opened map shows explored layout, extraction/return information and relevant loot markers.
- Grab/haul: short item/value labels near held objects and physical total display on cart.
- Extraction: machine monitor shows quota/value and expressive status face/check; red boundary/countdown warns players clear.
- Shop: explorable service station with physical goods and price labels; purchasing uses the extraction platform and shared-money display.
- Pause/settings: compact high-contrast list over a darkened scene.
- Death/failed run: fallen robot/head state and spectator play; run failure replaces hauling with a summary/restart flow.

**notes:** Acid-colored counters, wobbly robot physics and values displayed on real equipment carry its cheap electronic aesthetic. Create original robots, monsters, expressive status graphics, logo, item art and sounds.

ui sources: https://repo-2025horror.fandom.com/wiki/Extraction_Point, https://repo-2025horror.fandom.com/wiki/Purchased_Items, https://store.steampowered.com/app/3241660/

## juice

- Grab: visible grab point/tether attaches and the object follows with physical lag; an electronic/handling sound confirms attachment.
- Carry bump: object clangs or rattles with material-specific audio, wobbles in the grip and may lose displayed dollar value.
- Break valuable: loud crack/shatter, flying fragments and a sudden value reduction make the mistake immediately legible.
- Sprint/exhaustion: yellow stamina readout drains; movement/breathing or mechanical effort communicates strain before recovery.
- Damage/death: impact and red screen feedback accompany health loss; robot tumbles and the head becomes a rescue object.
- Quota met: extraction monitor changes to a positive face/check and displayed total reaches the requirement, with electronic confirmation.
- Extract: countdown and red boundary precede a loud machine sequence that removes valuables and advances the extraction counter.
- Buy/upgrade: platform transaction changes shared cash; acquired item/upgrade gives a short mechanical/electronic confirmation.

**look feel:** Small expressive robots in dark ruined interiors; quiet careful moving repeatedly collapses into loud slapstick physics panic.

**session length:** unknown: job duration depends on map and extraction requirements; no typical duration verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run 1-6-player looting jobs; require each displayed extraction target in sequence, then living players return to truck and confirm departure; a team wipe ends the run; shop at service stations between increasingly difficult jobs.
- **name:** GameState; **role:** Shared extraction index/target, deposited value, cart total, run credits and shop phase; breaking cargo reduces usable value.
- **name:** PlayerState; **role:** Alive/dead status, equipment, upgrades and active physics-grab ownership.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, aim force grab, rotate/release valuables, push cart, activate extraction and confirm truck departure.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** AIController; **derive:** defineAIController; **role:** runBehaviorTree for monsters using senses and custom audible stimuli.

### actors

- **name:** PlayerStart; **role:** Up to 6 truck spawns.
- **name:** Interactable; **role:** Truck departure, extraction activation, equipment and upgrade shop endpoints.
- **name:** PhysicsJoint; **role:** Joint scaffolding for cart assemblies; actorA/actorB name custom rigid bodies, not fixed scenery.
- **name:** TriggerBox; **role:** Cart/extraction bounds and truck-return validation.
- **name:** Door; **role:** Facility and truck access.
- **name:** NavigationBounds; **role:** Monster routes across extraction interiors.
- **name:** MeshActor; **role:** Fixed room shell; fragile moving valuables require custom physics actors.
- **name:** AmbientSound; **role:** Looping facility/truck atmosphere; sound assets and bus configured.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** physicsJoint; **on:** Custom cart actor; **role:** Cart joints; network ownership and solver stability supplied by custom grab code.
- **name:** senses; **on:** Custom monster actor; **role:** Sight/hearing input for sound-sensitive encounters.
- **name:** worldWidget; **on:** Custom cart actor; **role:** Displayed current cargo value and extraction target.
- **name:** cameraComponent; **on:** CharacterActor; **role:** First-person force-grab aiming.

### custom

- **what:** Replicated force grab, rotation and cart interactions for mass-bearing valuables, including heavy objects needing multiple players.; **capability:** networked-grab-constraints
- **what:** Dynamic rigid-body valuables and cart collision; impact-based fragility reduces sale value instead of using an instant Pickup inventory.; **capability:** mutable-world-collision
- **what:** Count cart and objects only inside active extraction bounds, satisfy sequential displayed targets, then require truck return and departure confirmation; quota scaling remains unspecified.; **capability:** mission-puzzle-graphs
- **what:** Proximity speech and audible gameplay/voice stimuli delivered to sound-sensitive monster AI.; **capability:** voice-chat-policies
- **what:** Harder-job progression and equipment/upgrade effects between extractions.; **capability:** progression-upgrades
- **what:** Shared extracted-value purchasing power and service-station shop transactions.; **capability:** currency-transactions
- **what:** Save run progression, equipment and shared shop state.; **capability:** persistent-state
- **what:** Monster pursuit and sound-sensitive reactions while players loot or escape.; **capability:** agent-behavior

**hud:** matchSummary() plus: Health and sprint stamina; Grab reticle and interaction cues; Loot value label and cart value display; Required value and remaining extraction counter; Map with loot, extraction and return information; Truck departure interaction; Shop equipment/upgrades and shared funds; Lobby, settings and failed-run state

**level:** src/level.json places facility shell, Door access, NavigationBounds, extraction/truck TriggerBox and Interactable endpoints, cart PhysicsJoint joints, PlayerStart and AmbientSound; custom valuables/cart bodies and monsters spawn in job layouts. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Six-player realtime physics sync with authoritative object ownership, cooperative lifting, cart contacts, damage/value changes, AI and proximity voice.

**ip note:** Avoid the R.E.P.O. name, robot designs, monster identities, Taxman, original levels and UI art; reproduce hauling rules with original assets.

## gsplat fit

**score:** 5

**why:** Captured mansions and industrial interiors provide convincing horror spaces; the important moving valuables can be separate physics meshes.

**adaptation:** Use a captured derelict interior with authored collision and navigation, replace all cargo with original breakable mesh props, and add extractor pads and a truck.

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
- PhysicsJoint
- TriggerBox
- Door
- NavigationBounds
- MeshActor
- AmbientSound
- physicsJoint
- senses
- worldWidget
- cameraComponent
- characterMovement

### missing

- Replicated force grab, rotation and cart interactions for mass-bearing valuables, including heavy objects needing multiple players.
- Dynamic rigid-body valuables and cart collision; impact-based fragility reduces sale value instead of using an instant Pickup inventory.
- Count cart and objects only inside active extraction bounds, satisfy sequential displayed targets, then require truck return and departure confirmation; quota scaling remains unspecified.
- Proximity speech and audible gameplay/voice stimuli delivered to sound-sensitive monster AI.
- Harder-job progression and equipment/upgrade effects between extractions.
- Shared extracted-value purchasing power and service-station shop transactions.
- Save run progression, equipment and shared shop state.
- Monster pursuit and sound-sensitive reactions while players loot or escape.

## capabilities missing

- agent-behavior
- currency-transactions
- inventory-ownership
- mission-puzzle-graphs
- mutable-world-collision
- networked-grab-constraints
- persistent-state
- progression-upgrades
- voice-chat-policies

**id:** repo

## aliases

- repo
- r e p o
- r.e.p.o
- repo game
- robot lethal company
- juego repo

**category:** friendslop

**platform:** Steam (Windows), unmodded co-op

## popularity

**evidence:** 271,571 all-time peak concurrent Steam players, 23 March 2025; rank 4 of this selection by Steam peak

**source:** https://steamdb.info/app/3241660/charts/

**as of:** 2026-10

## routing

### genres

- horror
- coop
- physics

### keywords

- valuables
- cart
- fragile
- extraction
- quota
- monsters
- proximity voice

