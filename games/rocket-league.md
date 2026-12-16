# Rocket League

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Rocket-powered cars play enclosed soccer with aerial jumps, wall driving and boost management.

**core loop:** Collect boost, challenge the ball, rotate back to defend, then accelerate or jump into the next shot or save.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family supplies goals, teams and clocks; replace athletes with physics cars, adding boost, aerial controls, walls, demolition and kickoffs. Kart is secondary because no laps/items define victory.

## rules

**objective:** Score more goals than the other team.

**lose conditions:** Lower score after regulation loses; tied score goes to sudden-death overtime.

**scoring:** Each ball crossing the goal line scores one; five-minute regulation, goals reset cars/ball for kickoff.

**round structure:** Standard 3v3; also 1v1, 2v2 and 4v4. At zero seconds play continues until ball touches ground or a goal is scored.

### key mechanics

- Jump, double-jump/dodge and boost allow aerial control; cars can drive on walls.
- Boost pads refill a finite resource; small pads and full boost pads create routing decisions.
- Ball moves from physical car contact; there is no possession lock or dedicated shoot button.
- Supersonic collisions can demolish opposing cars; demolished cars respawn.
- Toggle ball-focused camera versus forward car camera to track the play.
- Team rotations and spacing matter because every committed aerial leaves recovery time.

## players

**min:** 1

**max:** 8

**mode:** pvp

**local or online:** local or online; standard 3v3 six seats, maximum conventional soccar 4v4

**camera:** chase (vehicle)

## controls

**keyboard mouse:** Original PC default basics: WASD drive, mouse buttons boost/jump, Space ball camera; bindings remappable.

**gamepad:** Triggers accelerate/brake, LS steer/air pitch, A/Cross jump, B/Circle boost, X/Square powerslide/air roll, Y/Triangle ball cam; common default layout.

**touch:** Gizmo adaptation: virtual steering, throttle, boost/jump/air-roll controls; precise 3D aerial play is a poor fit for crowded touch buttons.

**movement:** Physics-based wheeled cars, wall driving, jumps, dodges and boost-driven flight.

**ai:** Bots chase/intercept the ball, shoot and defend; advanced aerial competence depends on bot implementation.

**world:** Enclosed symmetric soccer arena with curved wall transitions, two recessed goals and boost pad routes.

## ui hud

- Team scores and regulation/overtime clock
- Boost meter
- Ball/car camera toggle indicator
- Player nameplates and teammate boost indicators
- Kickoff countdown
- Goal/save/shot notifications and demolition feed
- Replay with scorer/assist
- Lobby, training and ranked menus
- Scoreboard and post-match results

## ui style

**layout:** Two coloured rectangular team-score blocks flank the clock at the top-centre, with overtime directly identified there. A large segmented circular boost gauge and numeral anchor bottom-right; BALL CAM toggle hint sits bottom-left, coloured nameplates and teammate boost circles float over cars, and small event notices occupy the upper-right.

**typography:** Clean square/condensed sans-serif, uppercase callouts, thin wide-spaced event text and heavy numeric scores; Google Font: Rajdhani (substitute).

**palette:**

- #FFFFFF clock, names and notification text
- #2389EC blue score block/nameplates
- #F58A28 orange score block and boost accents
- #FFCF48 goal/save awards and countdown
- #151C28 translucent panel backing

**screens:**

- Main/garage: showcased car against arena backdrop with left-side menu and customization panels.
- Playlist/lobby: mode tiles, player slots, competitive badges and search status.
- Kickoff: huge centred 3-2-1/GO over stationary cars.
- Pause/scoreboard: translucent menu or team-coloured table of goals, assists, saves and shots; online action continues.
- Goal replay: replay view with scorer/assist and shot information along the bottom.
- Match result: large winning-team announcement, winning cars celebrating and scoreboard/progression.
- Training: mode selection and compact reset/shot controls over the arena.

**notes:** The top blue/orange score pair and isolated circular boost meter are the defining silhouettes; colours are approximate and custom team settings vary. Replace car bodies, arena art, goal explosions, decals, music and logos with original assets.

ui sources: https://rocketleague.fandom.com/wiki/Boost, https://www.rocketleague.com/news/teammate-boost-indicators-and-rarity-name-changes-coming-to-rocket-league?lang=en, https://www.pinnacle.com/en/esports-hub/betting-articles/rocket-league/how-to-watch-rocket-league/5ld2tcws7ty43af7

## juice

- Boost pickup: pad/orb goes dark, bright pickup sound plays and the meter jumps upward.
- Boost use: exhaust plume and continuous rush build speed; supersonic travel adds conspicuous streaks.
- Ball contact: solid hollow thump, ball deformation/flash and a velocity change distinguish the hit.
- Shot/save: short gold icon/text award and audio sting reward the event without stopping play.
- Demolition: car erupts into a large explosion with a BOOM-style cloud, feed entry and respawn delay.
- Goal: ball triggers an arena-sized explosion, crowd roar and large scorer text before replay.
- Kickoff: large count digits and beeps conclude in GO and live car movement.
- Overtime/win: overtime callout changes the clock state; decisive goal leads to winner text and post-match celebration.

**look feel:** Weighty readable ball physics, neon sports arena, engine roar and punchy goal explosions; high skill ceiling.

**session length:** Five minutes regulation plus replays and possible overtime; planning estimate 6–10 minutes.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Standard 3v3 with configured 1v1/2v2/4v4 alternatives. Five-minute regulation, one point per goal, reset cars/ball each goal; at zero continue until ball grounds or goal occurs; tied game enters sudden-death overtime.
- **name:** GameState; **derive:** defineActor; **role:** Publish score, clock/zero-time live state, overtime, kickoff and demolition respawn phase.
- **name:** PlayerState; **derive:** defineActor; **role:** Team/seat, goals, finite boost, demolition/respawn state and car/ball camera preference.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess WheeledVehicle and bindVehicleInput for throttle, steering, brake and handbrake; Steer/throttle/brake, jump/double-jump/dodge, boost and toggle ball-focused versus forward camera; no possession or shoot action.
- **name:** AIController; **derive:** defineAIController; **role:** Possess WheeledVehicle; driveTowards tracks selected ground intercept/rotation targets and chaseVehicle pursues opposing cars. Tactical target selection and aerial controls remain custom.

### actors

- **name:** WheeledVehicle; **role:** Possessable four-wheel ground car with vehicleMovement handling presets arcade, grippy and drift; built-in cameraArm chase camera. Authority simulation only; no client prediction. Boat/aircraft, wall driving and special boosts require custom behavior where the rules call for them.
- **name:** PlayerStart; **role:** Team kickoff and demolition respawn car poses.
- **name:** TargetPoint; **role:** Ball kickoff centre and bot rotation/defence anchors.
- **name:** TriggerBox; **role:** Two goal-line candidate sensors and arena ground-contact markers.
- **name:** Pickup; **role:** Small/full boost pad collection; onPickedUp feeds custom capped boost resource with pad-specific respawnSeconds.
- **name:** MeshActor; **role:** Arena and goal visuals; curved drivable collision comes from custom geometry.
- **name:** BlockingVolume; **role:** Fixed planar arena boundary boxes.
- **name:** CameraActor; **role:** Car/ball view selected by controller.

### components

- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root: choose handling arcade, grippy or drift and override speed, steering, suspension or grip settings; use the SDK vehicle controls rather than bespoke car integration.
- **name:** mesh; **on:** Custom car and ball actors; **role:** Car/ball render from authoritative physics transforms.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera; configure spacing without steering the car from camera look.
- **name:** particleEffect; **on:** Custom car actor; **role:** Boost trail and demolition effects.
- **name:** audioComponent; **on:** Custom car actor; **role:** Engine, boost and collision feedback.

### custom

- **what:** WheeledVehicle supplies ground chassis and controls; add curved-wall driving, aerial torque/boost, jump/double-jump/dodge and recovery; **capability:** vehicle-controllers
- **what:** Stable car-ball contact, bounce and full goal crossing; no possession lock; **capability:** ball-projectile-physics
- **what:** Capped boost with small/full pad refills and cooldowns; supersonic enemy demolitions and respawn transitions; **capability:** combat-abilities
- **what:** Predicted authoritative car/ball rigid-body state and collision reconciliation; **capability:** authoritative-network-validation
- **what:** Ball-focused and forward car camera targeting/occlusion modes; **capability:** camera-control-modes
- **what:** Bot interception, shooting, defence and rotation spacing with configured aerial competence; **capability:** tactical-team-ai

**hud:** matchSummary() for match outcome and player score; extra widgets: Team scores and regulation/overtime clock; Boost meter; Ball/car camera toggle indicator; Player nameplates and teammate boost indicators; Kickoff countdown; Goal/save/shot notifications and demolition feed; Replay with scorer/assist; Lobby, training and ranked menus; Scoreboard and post-match results

**level:** src/level.json places team kickoff/respawn starts, ball/rotation targets, goal sensors, boost Pickups and arena meshes/box barriers; custom curved collision meshes support wall driving. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** High-fidelity realtime physics sync for up to eight, server ball authority, client vehicle prediction and reconciliation.

**ip note:** Avoid Rocket League/Psyonix branding, licensed car bodies, arena designs, decals and goal-explosion art.

## gsplat fit

**score:** 4

**why:** A captured stadium supports the sport, but seamless wall/ceiling driving requires carefully authored collision surfaces.

**adaptation:** Use a captured sports hall with a separate smooth collision shell, original cars and clearly lit boost pads.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- PlayerStart
- TargetPoint
- TriggerBox
- Pickup
- MeshActor
- BlockingVolume
- CameraActor
- mesh
- cameraArm
- particleEffect
- audioComponent

### missing

- Wheeled rigid-body car, curved-wall driving, aerial torque/boost, jump/double-jump/dodge and recovery
- Stable car-ball contact, bounce and full goal crossing; no possession lock
- Capped boost with small/full pad refills and cooldowns; supersonic enemy demolitions and respawn transitions
- Predicted authoritative car/ball rigid-body state and collision reconciliation
- Ball-focused and forward car camera targeting/occlusion modes
- Bot interception, shooting, defence and rotation spacing with configured aerial competence

## capabilities missing

- authoritative-network-validation
- ball-projectile-physics
- camera-feeds-recording
- combat-abilities
- item-interaction-states
- vehicle-controllers

**id:** rocket-league

## aliases

- rl
- rocketleague
- car soccer
- soccar
- futebol de carros
- futbol con coches

**category:** sports

**platform:** PC (Epic Games; legacy Steam), PlayStation, Xbox, Switch

## popularity

**evidence:** SteamDB all-time Steam peak 147,632 concurrent players on September 27, 2020, retrieved October 2026; Steam-peak rank 1 here. Steam is only part of the cross-platform population.

**source:** https://steamdb.info/app/252950/charts/

**as of:** 2026-10

## routing

### genres

- sports
- soccer
- vehicle

### keywords

- car soccer
- soccar
- boost
- aerial
- wall drive
- kickoff
- overtime

