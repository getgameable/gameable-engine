# Phasmophobia

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A paranormal team identifies a hidden ghost type using investigative equipment while avoiding lethal hunts.

**core loop:** Find a suspicious room, measure a reading, place a tool, record evidence in the journal and retreat or hide when activity turns into a hunt.

**template:** horror-coop

**template status:** exists

**Base template:** horror-coop

**Start instruction:** Start from the horror-coop template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** horror-coop

**template fit notes:** Candidate family supplies team exploration and threat; replace extraction quota with hidden ghost identity, evidence deduction, sanity-driven hunts and truck monitoring.

## rules

**objective:** Determine the ghost type, enter the team's evidence-based conclusion in the journal and leave in the truck; optional objectives and recorded media increase rewards.

**lose conditions:** A ghost kills investigators caught during a hunt; dead players cannot continue ordinary equipment work. A wrong identification loses the identification reward; the team may leave without solving instead of being forced to fight.

**scoring:** Money and experience from identification, objectives and media, modified by difficulty. Sanity influences hunt eligibility; zero sanity is not itself instant death.

**round structure:** Lobby loadout and contract selection, one investigation at a haunted location, truck departure and payout, then another contract.

### key mechanics

- 1-4 investigators; one can monitor cameras and sensors from the truck while others search inside.
- Locate the ghost's active area using environmental clues and instruments such as thermometer and EMF reader.
- Record evidence categories in a journal and eliminate incompatible ghost candidates; difficulty can reduce available evidence.
- Tools include Spirit Box, night-vision camera, writing book, UV and other evidence equipment; ghost traits matter alongside readings.
- Darkness and paranormal events can reduce sanity; most hunt thresholds use team-average sanity but ghost-specific exceptions exist.
- Hunts require escape, hiding and managing detectable activity rather than defeating the ghost with gunfire.
- Voice recognition enables some ghost interactions, while local/radio communication separates nearby and remote teammates.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse look, E pick up, click use, placement/drop buttons, J journal, crouch/sprint and local/radio push-to-talk; exact current defaults unknown.

**gamepad:** Proposed: sticks move/look, triggers use/place, shoulders cycle tools, face buttons interact/drop, menu journal and separate radio modifier.

**touch:** Proposed: dual sticks, equipment-use and placement buttons, full-screen evidence journal; provide selectable Spirit Box phrases if speech input is unavailable.

**movement:** walk/sprint/crouch with limited carried investigative equipment; optional VR hand interaction

**ai:** A hidden ghost type performs manifestations and interactions, leaves evidence and enters hunts with type-specific detection, targeting and movement rules.

**world:** Haunted houses or larger buildings divided into rooms, corridors and hiding locations, with a safe monitoring truck outside.

## ui hud

- Minimal first-person reticle and interaction cues
- Physical equipment displays such as temperature and EMF
- Journal: case overview, tools, media, evidence and ghost selection
- Truck screens: sanity, activity, map, sensors and CCTV
- Optional objective checklist
- Lobby equipment loadout, contract and difficulty selection
- Death/spectator state
- Post-contract identity reveal, payout and experience results

## ui style

**layout:** First-person investigation is nearly HUD-free: a tiny centre reticle and contextual interaction prompts sit over visible equipment, whose own lamps, needles, screens or digits provide readings. Evidence and objectives live in an opened journal, while sanity, activity, floor plan and camera feeds occupy physical truck monitors; there is no standard persistent health or sanity bar over the house view.

**typography:** Notebook-like serif/handwritten journal labels paired with plain monitor sans serif and digital equipment numerals; Google Font: Kalam.

**palette:**

- #E5DFCD journal paper
- #292A28 printed/handwritten journal text
- #FFFFFF interaction prompts and monitor labels
- #1C2525 monitor backgrounds
- #75B56C positive equipment/readout accents
- #C2544A crossed evidence and warnings

**screens:**

- Main lobby/contract: physical board/terminal surfaces show contract vote, team cards, difficulty and ready state.
- Shop/loadout/customization: item tiles, tier buttons, equipment details and character preview in practical tabbed panels.
- Journal: open book with index tabs, case overview, equipment/media and evidence checkboxes; ghost candidates are ruled out or selected on the evidence page.
- Truck: CCTV and floor plan monitors alongside sanity percentages, activity graph and sensor information.
- Pause/settings: restrained tabbed lists, sliders and accessibility/voice controls.
- Death/spectator: ghostly altered view after the kill; journal remains accessible.
- Contract results: ghost identity reveal and itemized objective/media payouts, XP and progression replace ordinary level-clear text.

**notes:** The important style choice is to put information on instruments, paper and truck screens, preserving uncertainty in the room; equipment and journal presentation vary by version/tier. Invent locations, ghost models, journal art, device assets and audio.

ui sources: https://steamcommunity.com/app/739630/announcements/, https://phasmophobia.fandom.com/wiki/Evidence, https://store.steampowered.com/app/739630/

## juice

- EMF contact: meter lights/needle rise with increasing electronic chatter; the device itself supplies the visual reading.
- Evidence discovery: UV reveals a glowing print, writing appears on paper or a camera shows an orb; each method has its own physical signal rather than a universal success popup.
- Journal mark: checkbox/cross changes state and candidate ghost list narrows, accompanied by a small paper/UI sound.
- Ghost interaction: thrown object, door movement, light flicker and sharply localized sound draw the eye without map markers.
- Ghost event: sudden manifestation and vocal/breathing sting can interrupt quiet exploration; light and electronics may change.
- Hunt: door locks, nearby electronics flicker/distort and footsteps/vocalizations approach; feedback remains spatial, without an arcade damage countdown.
- Death: spectral hands/attack obscure the view, voice participation cuts and perspective changes into the dead state.
- Contract end: truck closes and fades to results; payout/XP rows reveal with modest UI sounds and identity confirmation.

**look feel:** Restrained realistic interiors, sparse interface, creaks and localized disturbances; deliberate evidence gathering builds tension before short dangerous hunts.

**session length:** unknown: map and difficulty strongly affect contract length; no typical duration verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run 1-4-player contracts: lobby loadout/location, investigation, truck departure and payout. Team may leave unsolved; incorrect identity loses identification reward, death prevents ordinary tool work; zero sanity alone does not kill.
- **name:** GameState; **role:** Contract, difficulty, shared journal evidence, optional objectives/media, team-average sanity and payout result.
- **name:** PlayerState; **role:** Alive/dead status, held evidence tools and individual sanity; team journal conclusion entered before truck departure.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, inspect instruments, record evidence/journal conclusion, use truck cameras/sensors, hide during hunts and communicate locally/by radio.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** AIController; **derive:** defineAIController; **role:** runBehaviorTree for hidden ghost identity: ambient room activity, events, hunt and search states.
- **name:** Spectator; **role:** Dead investigators cannot operate ordinary tools; custom privacy/voice policies govern their observation.

### actors

- **name:** PlayerStart; **role:** 1-4 investigator truck starts.
- **name:** Interactable; **role:** Journal, truck departure, loadout and evidence-tool use endpoints.
- **name:** Pickup; **role:** Evidence equipment acquisition backed by custom inventory.
- **name:** Door; **role:** Haunted-room access and hunt closures.
- **name:** NavigationBounds; **role:** Ghost patrol/hunt route navigation.
- **name:** TriggerBox; **role:** Room activity, hiding and sensor occupancy markers.
- **name:** CameraActor; **role:** Placed night-vision/CCTV viewpoints; feeds supplied by custom capture.
- **name:** PointLight; **role:** Room and equipment lights with authored intensity.
- **name:** AmbientSound; **role:** Paranormal/location audio cues.
- **name:** AudioVolume; **role:** Local/radio acoustic treatment; skipped for room authority per catalog, so custom multiplayer voice owns communication effects.
- **name:** MeshActor; **role:** Fixed haunted-location shell and hiding geometry.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** Custom ghost actor; **role:** Sight/hearing for hunt detection; custom traits modify behavior.
- **name:** cameraComponent; **on:** CharacterActor; **role:** First-person instrument and hiding view.
- **name:** worldWidget; **on:** Custom evidence instrument actor; **role:** Networked thermometer/EMF readings and tool state.

### custom

- **what:** Keep ghost identity and unrevealed evidence server-private; journal filters candidates using discovered categories and difficulty-limited evidence.; **capability:** private-player-state
- **what:** Room activity, ghost traits, type-specific hunt thresholds and pursuit; detectable activity and hiding decide survival, not combat.; **capability:** agent-behavior
- **what:** Darkness/events reduce sanity; compute team average and ghost exceptions for hunt eligibility, with no instant death at zero sanity.; **capability:** survival-hazard-systems
- **what:** Thermometer, EMF, Spirit Box, writing, UV and other instruments produce authoritative evidence/readings rather than generic pickups.; **capability:** item-interaction-states
- **what:** Night-vision/CCTV render feeds, truck sensor dashboard and captured media.; **capability:** camera-feeds-recording
- **what:** Journal identity, optional objectives and media determine money/XP rewards with difficulty modifiers; permit leaving unsolved.; **capability:** objective-scoring
- **what:** Local/radio voice, recognition-driven ghost interactions and life-state communication policies.; **capability:** voice-chat-policies
- **what:** Optional VR hand interaction with tools if enabled.; **capability:** specialized-traversal
- **what:** Equipment loadouts, carried instruments and dead-player loss of ordinary equipment access.; **capability:** inventory-ownership

**hud:** matchSummary() plus: Minimal first-person reticle and interaction cues; Physical equipment displays such as temperature and EMF; Journal: case overview, tools, media, evidence and ghost selection; Truck screens: sanity, activity, map, sensors and CCTV; Optional objective checklist; Lobby equipment loadout, contract and difficulty selection; Death/spectator state; Post-contract identity reveal, payout and experience results

**level:** src/level.json places truck PlayerStart, journal/departure Interactable, haunted-room MeshActor/Door, NavigationBounds, activity/sensor TriggerBox, CameraActor viewpoints, PointLight, AmbientSound and optional local AudioVolume; custom instruments/ghost spawn per contract. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Four-player authoritative hidden ghost state, consistent instrument evidence, synchronized doors/hunts and equipment, local/radio voice, per-player journal choices and payout.

**ip note:** Avoid Phasmophobia name, original locations, ghost models, journal art, named cursed objects and sounds; use original hauntings and equipment artwork.

## gsplat fit

**score:** 5

**why:** Familiar photographed houses make subtle supernatural changes unsettling and naturally support room-based investigation.

**adaptation:** Capture a house with clean room volumes and authored doors, add instrument meshes and hidden ghost logic, and use independent lights and audio sources for phenomena.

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
- Interactable
- Pickup
- Door
- NavigationBounds
- TriggerBox
- CameraActor
- PointLight
- AmbientSound
- AudioVolume
- MeshActor
- senses
- cameraComponent
- worldWidget
- characterMovement

### missing

- Keep ghost identity and unrevealed evidence server-private; journal filters candidates using discovered categories and difficulty-limited evidence.
- Room activity, ghost traits, type-specific hunt thresholds and pursuit; detectable activity and hiding decide survival, not combat.
- Darkness/events reduce sanity; compute team average and ghost exceptions for hunt eligibility, with no instant death at zero sanity.
- Thermometer, EMF, Spirit Box, writing, UV and other instruments produce authoritative evidence/readings rather than generic pickups.
- Night-vision/CCTV render feeds, truck sensor dashboard and captured media.
- Journal identity, optional objectives and media determine money/XP rewards with difficulty modifiers; permit leaving unsolved.
- Local/radio voice, recognition-driven ghost interactions and life-state communication policies.
- Optional VR hand interaction with tools if enabled.
- Equipment loadouts, carried instruments and dead-player loss of ordinary equipment access.

## capabilities missing

- agent-behavior
- authoritative-network-validation
- camera-feeds-recording
- item-interaction-states
- mission-puzzle-graphs
- networked-grab-constraints
- private-player-state
- survival-hazard-systems
- tactical-status-ui
- voice-chat-policies

**id:** phasmophobia

## aliases

- phasmo
- phasmofobia
- phasmophobia game
- ghost hunting co op
- ghost evidence game
- a game like phasmo

**category:** friendslop

**platform:** Steam; supports flat-screen and VR play; also consoles

## popularity

**evidence:** 112,717 all-time peak concurrent Steam players, 31 October 2020; rank 10 of this selection by Steam peak

**source:** https://steamdb.info/app/739630/charts/

**as of:** 2026-10

## routing

### genres

- horror
- coop
- investigation

### keywords

- ghost
- evidence
- journal
- sanity
- EMF
- spirit box
- hunts

