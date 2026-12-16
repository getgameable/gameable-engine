# Grand Theft Auto V

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** An open-world crime adventure combines driving, shooting, police pursuit and multi-character heist missions.

**core loop:** Drive toward a mission, interact with a contact, shoot or evade a threat, switch transport and escape the police search area.

**template:** adventure

**template status:** exists

**Base template:** third-person

**Start instruction:** Start from the third-person template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** third-person

**template fit notes:** Existing third-person gives exploration, interactions and dialogue. Add vehicles, traffic/police simulation, cover shooting, mission checkpoints and protagonist switching; race alone misses the open-world mission loop.

## rules

**objective:** Complete story missions and heists; free roam permits self-chosen activities without a global win condition.

**lose conditions:** Health loss or arrest interrupts free roam; mission-specific deaths, lost targets or failed constraints trigger checkpoint retry.

**scoring:** Cash purchases equipment and property; mission medals assess optional objectives. Wanted stars measure police response, not score.

**round structure:** Persistent single-player campaign with three switchable protagonists, discrete missions and unrestricted travel between them.

### key mechanics

- Travel on foot, drive stolen or owned vehicles, swim and fly.
- Use firearms, cover and aiming to survive mission encounters.
- Crimes witnessed by police escalate wanted level up to five stars; break sightlines and avoid search patrols to clear pursuit.
- Switch between three protagonists, sometimes during multi-position missions.
- Heists combine setup decisions with driving and combat sequences; free-roam death respawns the player at a hospital.

## players

**min:** 1

**max:** 1

**mode:** solo

**local or online:** local

**camera:** third-person-follow

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move/steer, mouse look/aim, clicks fire/aim, F enter/exit vehicle, Space jump/handbrake by context, R reload, Q cover, Tab weapon wheel, Alt character switch.

**gamepad:** Sticks move/look, triggers aim/fire or brake/accelerate in vehicles, face buttons enter/jump/reload, shoulder weapon wheel/cover, character selection via directional input.

**touch:** Context-switch between on-foot sticks/fire buttons and steering pedals; weapon/character wheels. Full driving-plus-combat UI is demanding.

**movement:** Walk, sprint, jump, swim; drive wheeled vehicles, boats and aircraft. Chase camera while driving; optional first-person view.

**ai:** Pedestrians and traffic follow routines; police pursue/search according to wanted state; mission enemies use cover and shooting behaviors.

**world:** Open city and surrounding countryside connected by a road network, mission interiors and activity markers.

## ui hud

- Radar/full map and navigation route
- Health, armor and special ability meter
- Wanted stars and police search area
- Cash and ammo
- Weapon wheel
- Character switch wheel
- Mission instructions, target markers and subtitles
- Phone/contact/activity menus
- Property/shop menus
- Mission fail/retry and medal results
- Pause/save/load/settings
- Contextual vehicle and interaction prompts

## ui style

**layout:** Rectangular grayscale radar sits bottom-left with thin green health, blue armor and yellow special-ability strips below; GPS routes and police search cones overlay it. Wanted stars and contextual cash/ammo sit upper-right, mission instructions/subtitles run near bottom-centre, and the weapon and character wheels temporarily expand around the screen centre/lower-right.

**typography:** Condensed sans serif for instructions, bold narrow uppercase result words and small white labels with dark outlines; Google Font: Oswald.

**palette:**

- #FFFFFF prompts and wanted stars
- #171717 translucent message strips
- #6BA748 health meter
- #5CA6C8 armor meter
- #D5C54B special meter and mission emphasis
- #AA75D4 GPS route

**screens:**

- Title/loading: rotating illustrated character scenes and small loading/status text.
- Pause/map: broad white tab strip above a dark translucent map/settings interface, with large road map and legend.
- Phone: a compact smartphone rises at right with colorful app grid, contact lists and messages.
- Weapon/character wheels: translucent radial segments with weapon silhouettes or portrait sectors; selected sector brightens.
- Shops/property: aligned product lists, prices and preview of the item or character.
- Mission passed: large yellow heading over a dark horizontal band, with medal/checklist details available.
- Death/failure: desaturated slowed scene and huge red death/failure word; retry/load choices follow.

**notes:** The radar strips, phone and oversized mission-result typography provide the signature; this entry describes story-mode presentation. Use original city maps, interface artwork, result wording, cast, branding, radio and audio assets.

ui sources: https://thegta.wiki/wiki/radar/, https://thegta.wiki/wiki/special-ability/, https://store.steampowered.com/app/271590/

## juice

- Shot/hit: muzzle flash, recoil and impact blood/debris are paired with sharp reports and victim reactions.
- Wanted level: stars appear/flash at upper-right, radar shifts into police search information and dispatch/siren audio increases urgency.
- Special ability: time slows and the image takes a character-associated tint; processed audio and the draining yellow meter sustain the effect.
- Weapon wheel: scene slows and blurs/desaturates behind a large radial overlay, with soft selection ticks.
- Mission checkpoint/objective: concise bottom-centre instruction changes, map marker/GPS route updates and a notification tone draws attention.
- Vehicle collision: camera jolts, metal/glass debris scatter and a heavy crunch accompanies physical deformation.
- Death: time stretches, view desaturates and large red lettering arrives with a low dramatic sting.
- Mission completion: large yellow result heading and musical sting punctuate success; medal goals are listed afterward.

**look feel:** Satirical contemporary city, sunlit roads, radio and dense ambient traffic; relaxed driving can erupt into cinematic police chases.

**session length:** Estimated 10-30 minutes per mission or 30-120 minutes of free roam; campaign spans many sessions.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent solo campaign with three switchable protagonists; mission-specific success/failure and checkpoint retry; free-roam death sends player to hospital, arrest interrupts play; no global free-roam win.
- **name:** GameState; **role:** Current mission stage, active protagonist and free-roam/mission lifecycle.
- **name:** PlayerState; **role:** Active protagonist mission statistics; custom campaign stores separate cash/property and progression.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess WheeledVehicle and bindVehicleInput for throttle, steering, brake and handbrake; On-foot shooting/cover and interact input; possess switches protagonist or vehicle with custom transition logic.
- **name:** CharacterActor; **derive:** defineActor; **role:** Three protagonist bundles plus pedestrian/police/enemy characters; authored animation per role.
- **name:** AIController; **derive:** defineAIController; **role:** Possess WheeledVehicle; followRacingLine follows authored road routes, driveTowards tracks tactical points, and chaseVehicle supplies pursuit/ram steering. Custom policy chooses traffic/wanted responses.

### actors

- **name:** WheeledVehicle; **role:** Possessable four-wheel ground car with vehicleMovement handling presets arcade, grippy and drift; built-in cameraArm chase camera. Authority simulation only; no client prediction. Boat/aircraft, wall driving and special boosts require custom behavior where the rules call for them.
- **name:** PlayerStart; **role:** Protagonist, hospital and mission entry markers.
- **name:** Interactable; **role:** Derived vehicle entry, property and mission hooks via onInteract.
- **name:** Door; **role:** Authored kinematic doors with access controlled by mission state.
- **name:** TriggerBox; **role:** Mission start/escape/arrival and checkpoint condition bounds.
- **name:** CheckpointVolume; **role:** Circuit gates use mode 'lap', raceId and dense order with createCircuitRace; ordered mode remains available for mission checkpoints.
- **name:** TargetPoint; **role:** Pedestrian/traffic destinations, pursuit search points, hospitals and mission routes.
- **name:** MeshActor; **role:** City props, cover and mission scenery with authored box collision.
- **name:** BlockingVolume; **role:** Fixed city/road collision proxies.
- **name:** Projectile; **role:** defineProjectile with hitResponse: 'effect' and onProjectileHit for item impacts; homingTarget selects a car, applyVehicleImpulse adds impact/spin and setVehicleGrip adds timed grip loss without damage workarounds.
- **name:** NavigationBounds; **role:** On-foot NPC navigation regions; road/air traffic routing is custom.
- **name:** CameraActor; **role:** Authored mission cutaway and switch views.
- **name:** AmbientSound; **role:** City ambience and authored location loops.
- **name:** VehicleGripVolume; **role:** Place or drop oil/low-grip areas with duration, gripScale and recovery; vehicle reset clears timed handling effects.

### components

- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root: choose handling arcade, grippy or drift and override speed, steering, suspension or grip settings; use the SDK vehicle controls rather than bespoke car integration.
- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** spline; **on:** Custom route actor; **role:** Optional authored racing/road line consumed by AIController followRacingLine; ordered TargetPoint names also work.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera; configure spacing without steering the car from camera look.
- **name:** cameraComponent; **on:** Custom vehicle actor or CharacterActor (active protagonist); **role:** Follow/aim view.
- **name:** senses; **on:** Police and pedestrian CharacterActor; **role:** Witness stimuli for custom wanted-level logic.
- **name:** audioComponent; **on:** Custom vehicle actors and CharacterActor (combatants); **role:** Engines, sirens and gunshots.

### modules

- **name:** createCircuitRace; **role:** Compose ordered lap gates, live standings, finish order and safe vehicle respawn; register each racer and step race.system. Use CheckpointVolume mode 'lap' with matching raceId and dense order; cup/mission rewards remain custom.

### custom

- **what:** WheeledVehicle supplies ground driving; add stolen/owned entry/exit, swimming-related boats and flyable aircraft; transitions preserve player control.; **capability:** vehicle-controllers
- **what:** On-foot swimming and cover movement in addition to normal walking/running.; **capability:** specialized-traversal
- **what:** Traffic/pedestrian population and witnessed-crime response up to five wanted stars; break sightlines and evade search patrols to clear pursuit.; **capability:** agent-behavior
- **what:** Cover shooting, aim, firearm ammo/reload and weapon wheel.; **capability:** weapon-handling
- **what:** Switch possession among three protagonists, including multi-position mission handoffs.; **capability:** teams-roles-loadouts
- **what:** Heist setup choices, driving/combat stages, target/constraint failures, checkpoint retry and optional medal objectives; free-roam hospital/arrest flow.; **capability:** mission-puzzle-graphs
- **what:** Mission cash rewards and equipment/property purchases per protagonist.; **capability:** currency-transactions
- **what:** Campaign missions, property, cash, protagonist locations and retry snapshots.; **capability:** persistent-state
- **what:** Vehicle/chase, on-foot aim and protagonist-switch camera transitions.; **capability:** camera-control-modes
- **what:** Large-city scene streaming and navigation/population activation.; **capability:** large-session-streaming

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Radar/full map and navigation route; Health, armor and special ability meter; Wanted stars and police search area; Cash and ammo; Weapon wheel; Character switch wheel; Mission instructions, target markers and subtitles; Phone/contact/activity menus; Property/shop menus; Mission fail/retry and medal results; Pause/save/load/settings; Contextual vehicle and interaction prompts

**level:** src/level.json places original city MeshActors/BlockingVolumes, protagonist/hospital PlayerStarts, mission TriggerBoxes, ordered CheckpointVolumes, road/search TargetPoints, Interactables/Doors, navigation volumes, CameraActors/AmbientSounds and derived spline route actors; place WheeledVehicle cars and authored road routes; population scheduling remains custom. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'. Place named WheeledVehicle racers, CheckpointVolume lap gates and VehicleGripVolume oil areas; see docs/recipes/racing-and-vehicles.md.

**multiplayer needs:** None for selected story-mode scope. GTA Online is a separate design requiring realtime combat/vehicles and persistent account economies, not specified here.

**ip note:** Avoid GTA/Rockstar branding, Los Santos map, protagonists, dialogue, radio/music and vehicle assets; create an original city, cast and missions.

## gsplat fit

**score:** 5

**why:** A captured real city naturally suits urban exploration and pursuit; static captures cannot supply moving traffic or breakable props.

**adaptation:** Use a bounded scanned neighborhood, add navigable mesh roads/collision, original vehicles and pedestrians, and prototype one courier/heist mission with escalating pursuit.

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
- Door
- TriggerBox
- CheckpointVolume
- TargetPoint
- MeshActor
- BlockingVolume
- Projectile
- NavigationBounds
- CameraActor
- AmbientSound
- spline
- cameraArm
- cameraComponent
- senses
- audioComponent
- characterMovement

### missing

- Vehicle driving, stolen/owned entry/exit, swimming-related boats and flyable aircraft; transitions preserve player control.
- On-foot swimming and cover movement in addition to normal walking/running.
- Traffic/pedestrian population and witnessed-crime response up to five wanted stars; break sightlines and evade search patrols to clear pursuit.
- Cover shooting, aim, firearm ammo/reload and weapon wheel.
- Switch possession among three protagonists, including multi-position mission handoffs.
- Heist setup choices, driving/combat stages, target/constraint failures, checkpoint retry and optional medal objectives; free-roam hospital/arrest flow.
- Mission cash rewards and equipment/property purchases per protagonist.
- Campaign missions, property, cash, protagonist locations and retry snapshots.
- Vehicle/chase, on-foot aim and protagonist-switch camera transitions.
- Large-city scene streaming and navigation/population activation.

## capabilities missing

- agent-behavior
- camera-control-modes
- large-session-streaming
- mission-puzzle-graphs
- navigation-job-ai
- persistent-state
- teams-roles-loadouts
- vehicle-controllers
- weapon-handling

**id:** grand-theft-auto-v

## aliases

- grand theft auto
- gta
- gta v
- gta 5
- gtav
- gta5
- grand theft auto 5
- gta legacy
- open world like gta

**category:** steam

**platform:** Steam PC; popularity is app 271590 Legacy only; rules card scopes single-player story/free roam, not GTA Online or FiveM

## popularity

**evidence:** Legacy app: 67,390 current players at 2026-10-26T16:01:00Z; last-30-days peak 79,877; January 2025 peak 211,328. Legacy all-time peak 360,761; no aggregation with Enhanced or FiveM.

**source:** https://steamcharts.com/app/271590

**as of:** 2026-10

## routing

### genres

- open-world
- action-adventure
- driving

### keywords

- crime
- heist
- police pursuit
- wanted level
- vehicles
- character switching
- city

