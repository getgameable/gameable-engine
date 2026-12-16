# Content Warning

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Friends film dangerous encounters underground, bring the camera home and turn the footage into enough views to fund another expedition.

**core loop:** Point the camera at a creature or a friend's mishap, manage oxygen, retreat toward the diving bell, then watch the uploaded clip together.

**template:** horror-coop

**template status:** exists

**Base template:** horror-coop

**Start instruction:** Start from the horror-coop template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** horror-coop

**template fit notes:** Candidate family supplies group exploration and danger; replace loot valuation with camera evidence/view scoring and add actual recording, synchronized replay and a three-day audience target.

## rules

**objective:** Accumulate the required video views within each three-day period, earning ad money to buy better recording and survival equipment.

**lose conditions:** Missing the three-day view target ends the career. Death or depleted oxygen stops a player's dive; losing the camera prevents that day's upload unless recovered. A team wipe need not end the career: the camera can remain underground for recovery on the next dive.

**scoring:** Recorded scary events generate views after upload, which produce ad revenue; sponsorships also award MC for island upgrades and hats. Exact per-event view formula unknown.

**round structure:** Surface preparation, diving-bell descent, oxygen-limited filming, extraction, upload/watch party and shopping; repeat across three-day targets.

### key mechanics

- Official store advertises 2-4-player online co-op; this card uses that advertised group size.
- A real in-game handheld camera records the visible scene; who holds it and where it points determine captured footage.
- Camera battery and suit oxygen are separate expedition constraints; filming friends is valuable but staying too long risks the recording.
- Return the camera through the diving bell, upload the clip and watch it at the surface to receive views and money.
- Buy lights, props and medical or other useful equipment between dives.
- Voice chat and physics monsters make mishaps part of the content; ASCII face customization distinguishes teammates.

## players

**min:** 2

**max:** 4

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse look, E interact, click camera record/use held item, wheel select item, Space jump, sprint and voice buttons; exact native mapping unknown.

**gamepad:** Proposed: sticks move/look, trigger record, face button interact, shoulders select equipment, separate zoom control.

**touch:** Proposed: dual sticks, large record toggle, equipment strip, oxygen prominently visible; camera aiming requires stable sensitivity.

**movement:** walk/run/jump with handheld recording and carried equipment

**ai:** Underground creatures stalk, chase, ambush or physically interfere with players, creating filmable encounters.

**world:** Safe surface house and shopping area linked by diving bell to dark branching underground ruins.

## ui hud

- Suit oxygen and health feedback
- Held equipment and interaction prompts
- Camera viewfinder, recording state and remaining recording resource
- Day and required/cumulative views
- Upload progress and shared video playback
- View count, comments and earned revenue results
- Equipment shop and sponsorship/MC panels
- ASCII face editor, lobby and settings

## ui style

**layout:** A thin amber suit/viewfinder frame bends around the screen edges; oxygen and health bars sit lower-left, a long fine stamina bar runs along the bottom, and three outlined inventory squares sit lower-right beneath days/views quota text. Camera-specific recording/film information appears when filming, with small interaction text near the centre; upload and audience results move onto the house equipment/TV.

**typography:** Narrow utilitarian sans serif/technical display lettering, small uppercase labels and simple numeric readouts; Google Font: Rajdhani.

**palette:**

- #D6AC45 amber helmet rules and labels
- #F0D777 active meters
- #1B1D1B dark viewfinder backing
- #FFFFFF camera labels and prompts
- #D94A43 recording/danger accents
- #B9C8CD video-platform panel surfaces

**screens:**

- Title/lobby: simple menu and bright home hub, with an ASCII face editor and color/size controls.
- Dive/record: suit frame stays visible; camcorder screen shows the same scene with recording state and remaining Film resource.
- Shop: household purchase terminal with item pictures, prices and shared balance.
- Extraction/upload: camera is inserted into a physical extraction machine; progress produces a playable disc.
- Video playback: living-room TV shows the actual recorded clips with fictional platform framing, view counter and scrolling audience comments.
- Daily/quota results: views, ad revenue and target progress update across the three-day cycle.
- Pause/death/failure: compact options or spectator state; failed view quota ends the career/run with retry flow.

**notes:** Amber edge lines, homemade text faces and a diegetic video watch party define it; the platform result is as important as the adventure HUD. Invent suit/face treatment, monsters, platform name/layout, branding and audio assets.

ui sources: https://contentwarning.wiki.gg/wiki/Player, https://contentwarning.wiki.gg/wiki/Camera, https://store.steampowered.com/app/2881650/

## juice

- Record: camera raises, recording indicator changes and Film drains only during capture, with a small electronic start/stop cue.
- Scare on film: monster motion, screams and distorted proximity voices become the actual footage rather than an abstract points popup.
- Damage: camera/view shakes, health bar shrinks and hurt sounds interrupt speech; low oxygen makes the left meter urgent.
- Death/rescue: suit ragdolls; surviving friends can film the body, while revival equipment adds an electrical discharge and recovery movement.
- Return: diving bell closes and lifts with machinery sounds, changing oppressive underground ambience to the bright home soundscape.
- Extract footage: machine animates/progresses and releases a disc with mechanical/electronic sounds.
- Upload/watch: TV plays recorded panic, including voices; views and comments accumulate and reward chimes punctuate results.
- Quota clear/fail: total views and earnings resolve visibly, with result audio and next-cycle or failed-run transition.

**look feel:** Cute expressive suit faces above ground, oppressive monochrome ruins below, distorted recorded footage and a comic living-room watch party after panic.

**session length:** unknown: three in-game days per target; researched sources do not establish typical real minutes

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Admit 2-4 players; cycle surface preparation, diving-bell descent, oxygen-limited filming, camera extraction, upload/watch party and shopping. Evaluate views over each 3-day period; missing target ends career. A wipe can leave camera underground for next-dive recovery.
- **name:** GameState; **role:** Career day within 3-day target, views, ad money, sponsorship MC, camera recovery location and upload/playback phase.
- **name:** PlayerState; **role:** Alive/dead status, suit oxygen, held equipment and separate camera battery; oxygen depletion or death stops the player dive.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, hold/aim recording camera, record, use bell/upload equipment, buy tools and customize ASCII face.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** AIController; **derive:** defineAIController; **role:** runBehaviorTree for physics monsters; sensed player activity selects pursuit/attack states.

### actors

- **name:** PlayerStart; **role:** 2-4 surface preparation seats.
- **name:** CameraActor; **role:** Recording viewpoint attached to custom handheld camera; placing this actor alone does not record video.
- **name:** Pickup; **role:** Equipment acquisition backed by inventory.
- **name:** Interactable; **role:** Diving bell, upload/watch-party screen, shop and island upgrades.
- **name:** TriggerBox; **role:** Bell occupancy and camera extraction detection.
- **name:** AmbientSound; **role:** Surface and underground ambience.
- **name:** PostProcessVolume; **role:** Underground visual treatment with explicit bloom/exposure settings; requires vfx feature.
- **name:** MeshActor; **role:** Fixed surface and underground rooms.
- **name:** NavigationBounds; **role:** Monster navigation through dive environment.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** Custom monster actor; **role:** Player detection input.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Player view separate from handheld recording viewpoint.
- **name:** worldWidget; **on:** Custom handheld camera actor; **role:** Recording/battery indication.
- **name:** audioComponent; **on:** Custom handheld camera actor; **role:** Local recording feedback; custom pipeline captures audio.

### custom

- **what:** Capture only the handheld camera visible scene with audio, encode footage, synchronize upload/watch-party playback and optional export; preserve camera recovery after wipe.; **capability:** camera-feeds-recording
- **what:** Detect filmable scares/events and award views/ad revenue after upload; evaluate 3-day target and sponsorship MC without inventing per-event formulas.; **capability:** objective-scoring
- **what:** Separate oxygen and camera battery budgets; oxygen depletion/death ends individual dive while recoverable camera can persist.; **capability:** survival-hazard-systems
- **what:** Career views, day, money/MC, equipment, island upgrades and underground lost-camera state across dives.; **capability:** persistent-state
- **what:** Ad-money equipment and sponsorship-MC island/hat purchases.; **capability:** currency-transactions
- **what:** Team voice captured into footage with synchronized spatial audio.; **capability:** voice-chat-policies
- **what:** Physics-monster body/contact responses that create filming mishaps.; **capability:** ragdoll-recovery
- **what:** Monster patrol, detection and attacks during oxygen-limited filming.; **capability:** agent-behavior
- **what:** ASCII face customization and purchased hat appearance.; **capability:** avatar-customization

**hud:** matchSummary() plus: Suit oxygen and health feedback; Held equipment and interaction prompts; Camera viewfinder, recording state and remaining recording resource; Day and required/cumulative views; Upload progress and shared video playback; View count, comments and earned revenue results; Equipment shop and sponsorship/MC panels; ASCII face editor, lobby and settings

**level:** src/level.json places surface/bell/upload Interactable, bell TriggerBox, PlayerStart, fixed dive rooms, NavigationBounds, AmbientSound and PostProcessVolume; custom handheld camera and physics monsters spawn for dives. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Four-player realtime exploration and monster state, authoritative recording events, proximity voice, shared camera ownership and synchronized uploaded-video playback.

**ip note:** Avoid Content Warning branding, SpöökTube name/UI, original suit faces, monsters, maps and audio; create an original fictional video platform.

## gsplat fit

**score:** 5

**why:** Exploring and filming a captured ruin makes the environment central to the game rather than decorative.

**adaptation:** Use a captured cellar or bunker and a separate house capture; add mesh camera and monsters, then record a secondary camera and replay its clip on a surface screen.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- CameraActor
- Pickup
- Interactable
- TriggerBox
- AmbientSound
- PostProcessVolume
- MeshActor
- NavigationBounds
- senses
- cameraComponent
- worldWidget
- audioComponent
- characterMovement

### missing

- Capture only the handheld camera visible scene with audio, encode footage, synchronize upload/watch-party playback and optional export; preserve camera recovery after wipe.
- Detect filmable scares/events and award views/ad revenue after upload; evaluate 3-day target and sponsorship MC without inventing per-event formulas.
- Separate oxygen and camera battery budgets; oxygen depletion/death ends individual dive while recoverable camera can persist.
- Career views, day, money/MC, equipment, island upgrades and underground lost-camera state across dives.
- Ad-money equipment and sponsorship-MC island/hat purchases.
- Team voice captured into footage with synchronized spatial audio.
- Physics-monster body/contact responses that create filming mishaps.
- Monster patrol, detection and attacks during oxygen-limited filming.
- ASCII face customization and purchased hat appearance.

## capabilities missing

- camera-feeds-recording
- objective-scoring
- progression-upgrades
- survival-hazard-systems
- voice-chat-policies

**id:** content-warning

## aliases

- contentwarning
- content waring
- spooktube game
- spööktube
- film your friends horror
- a game like content warning

**category:** friendslop

**platform:** Steam; also consoles; base co-op recording mode

## popularity

**evidence:** 204,439 all-time peak concurrent Steam players, 2 April 2024; rank 6 of this selection by Steam peak

**source:** https://steamdb.info/app/2881650/charts/

**as of:** 2026-10

## routing

### genres

- horror
- coop
- party

### keywords

- camera
- recording
- views
- oxygen
- diving bell
- watch party
- proximity voice

