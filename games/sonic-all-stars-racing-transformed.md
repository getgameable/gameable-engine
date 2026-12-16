# Sonic & All-Stars Racing Transformed

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A weapon kart racer whose vehicles automatically transform between car, boat and aircraft as tracks change.

**core loop:** Drift a bend, trick off a ramp, fire a pickup and adjust controls when the next section becomes water or air.

**template:** kart

**template status:** exists

**Base template:** kart

**Start instruction:** Start from the kart template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** kart

**template fit notes:** Kart remains planned. Start from its base template and compose WheeledVehicle, bindVehicleInput, followRacingLine, createCircuitRace lap gates and vehicle item effects; add special boosts, transformations and item/cup policy. The existing race template is an obstacle race, not a kart scaffold.

## rules

**objective:** Cross the finish line first or accumulate the best Grand Prix points.

**lose conditions:** Finish behind rivals to lose placement; crashes and falling cost time and trigger recovery.

**scoring:** Race ranking and cup points; World Tour awards stars for event completion at selected difficulty.

**round structure:** Standard races generally run three laps; transforming courses can alter routes between laps; other World Tour challenges have separate objectives.

### key mechanics

- Transformation gates switch between driving, boating and flying; each mode has distinct steering/handling.
- Drift to build boosts; perform aerial stunts and land successfully for extra acceleration.
- Item pickups provide weapons and defence; a character-specific All-Star move creates a comeback burst.
- Changing terrain can remove road segments and expose water/air routes on later laps.
- Up to four local split-screen and ten online racers on PC/home-console versions; portable versions differ.

## players

**min:** 1

**max:** 10

**mode:** pvp

**local or online:** local or online; PC/home-console reference

**camera:** chase (vehicle)

## controls

**keyboard mouse:** Gizmo adaptation: WASD steer/pitch, Space drift/stunt, E item, Q rear view; native keyboard defaults unverified.

**gamepad:** Gizmo layout: left stick steer/pitch, RT accelerate, LT brake, shoulder drift, face button item, right stick stunt. Exact original bindings vary.

**touch:** Gizmo adaptation: auto throttle, steering/pitch stick and drift/item buttons; flight adds control burden.

**movement:** Arcade car, boat and aircraft with automatic transformation, drift and stunt boosts.

**ai:** Racers follow mode-specific racing lines, use weapons, transform and recover; difficulty changes pace and event demands.

**world:** Checkpointed circuits with road, water and air volumes, alternate routes, ramps and scripted lap changes.

## ui hud

- Racer/mod/track and difficulty menus
- Position, lap and race timer
- Minimap and route markers
- Held item and All-Star availability
- Drift charge/stunt feedback
- Countdown, recovery and finish messages
- World Tour stars/unlocks
- Race results and Grand Prix standings

## ui style

**layout:** In the home-console/PC racing view, a large slanted position readout sits upper-left, with lap/time information upper-right. A compact course map occupies the lower-left and a large held-item icon sits toward the right; drift charge is conveyed mainly by the vehicle exhaust/sparks, preserving an open central chase view.

**typography:** Heavy italic geometric sans-serif, uppercase labels, white digits with dark-blue outlines and gold placement emphasis; Google Font: Barlow Condensed (ExtraBold Italic substitute).

**palette:**

- #FFFFFF counters and menu labels
- #173981 dark outlines and blue panel faces
- #FFD838 place/selection accents
- #00C7F5 meter and map accents
- #121A35 translucent HUD shadows

**screens:**

- Title/main: illustrated racing title and blue angular mode panels.
- Racer/mod setup: character grid, vehicle preview and stat comparison bars.
- World Tour: connected event nodes, star gates and earned-star counters.
- Ready: course introduction followed by oversized centre countdown.
- Pause: overlaid options and control list.
- Finish/results: large finish/place text, sorted racers/times, experience and unlock notices.
- Grand Prix/lobby: event standings or online player/racer list and voting panels.

**notes:** The slanted counters stay stable while the vehicle and route transform around them; colours and placement describe the typical widescreen HUD. Replace Sega cast, crossover environments, vehicle forms, title art and music.

ui sources: https://www.wsgf.org/dr/sonic-all-stars-racing-transformed/en, https://www.gamespot.com/reviews/sonic-and-all-stars-racing-transformed-review/1900-6400483/, https://www.nintendolife.com/reviews/wiiu/sonic_and_all_stars_racing_transformed

## juice

- Start boost: timing acceleration to the count gives a bright exhaust flare and a stronger launch whoosh.
- Item pickup: capsule breaks into light, held-item icon changes and an electronic pickup cue plays.
- Drift: sparks/exhaust intensify through charge levels; releasing gives a visible flame burst and speed surge.
- Trick landing: airborne vehicle flips/rolls, then landing triggers a short boost and positive vocal cue.
- Transformation: car components rapidly fold into boat/plane form with mechanical effects and a changed engine/water/air sound.
- Weapon hit: bright impact, spin or stagger and racer reaction briefly interrupt speed.
- All-Star: oversized themed effects and altered music/voice emphasis announce the temporary powerful state.
- Finish: announcer declares the result, large place graphic appears and a result jingle leads to standings.

**look feel:** Colourful Sega crossover spectacle, changing scenery, pronounced boost feedback and high-speed water/air transitions.

**session length:** Planning estimate: 3–6 minutes per race.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Rank finishers and total Grand Prix points; standard three-lap races with authored route changes. Recover crashes/falls with time cost; World Tour event objectives and difficulty/star rewards configured separately.
- **name:** GameState; **derive:** defineActor; **role:** Publish lap, placement, route revision, vehicle mode, cup points, event objectives and stars.
- **name:** PlayerState; **derive:** defineActor; **role:** Placement, lap, cup points, World Tour stars, vehicle mode, boost charge and held item.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess WheeledVehicle and bindVehicleInput for throttle, steering, brake and handbrake; Steer land/boat/air vehicle, accelerate, drift, stunt, use weapon/defence and All-Star move; allocate local seats.
- **name:** AIController; **derive:** defineAIController; **role:** Possess CPU WheeledVehicle racers; followRacingLine(ctx, ai, ordered TargetPoint names or named spline, options) supplies steering, corner braking and stuck recovery. Custom policy selects drift boosts, items and transformations.

### actors

- **name:** WheeledVehicle; **role:** Possessable four-wheel ground car with vehicleMovement handling presets arcade, grippy and drift; built-in cameraArm chase camera. Authority simulation only; no client prediction. Boat/aircraft, wall driving and special boosts require custom behavior where the rules call for them.
- **name:** PlayerStart; **role:** Racing grid and safe recovery starts.
- **name:** TargetPoint; **role:** Lap gates, recovery points and mode-specific route anchors.
- **name:** TriggerBox; **role:** Trick, transformation and stunt sensors; lap validation belongs to CheckpointVolume and createCircuitRace.
- **name:** KillVolume; **role:** Automatically recovers registered vehicle racers at a free circuit gate slot, preserving accepted gates and laps and resetting vehicle handling, velocity and input; occupied slots retry. Add game-specific rescue penalties separately.
- **name:** Pickup; **role:** Weapon/defence boxes; onPickedUp delegates to custom item system.
- **name:** Projectile; **role:** defineProjectile with hitResponse: 'effect' and onProjectileHit for item impacts; homingTarget selects a car, applyVehicleImpulse adds impact/spin and setVehicleGrip adds timed grip loss without damage workarounds.
- **name:** MeshActor; **role:** Track/river/air route props; route removal orchestrated by custom collision code.
- **name:** CameraActor; **role:** Chase view.
- **name:** VehicleGripVolume; **role:** Place or drop oil/low-grip areas with duration, gripScale and recovery; vehicle reset clears timed handling effects.
- **name:** CheckpointVolume; **role:** Circuit gate mode 'lap', matching raceId and dense order; gate zero is the start, then all gates must be crossed forward before a lap counts.

### components

- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root: choose handling arcade, grippy or drift and override speed, steering, suspension or grip settings; use the SDK vehicle controls rather than bespoke car integration.
- **name:** spline; **on:** Custom route actor; **role:** Optional authored racing/road line consumed by AIController followRacingLine; ordered TargetPoint names also work.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera; configure spacing without steering the car from camera look.
- **name:** mesh; **on:** Custom transforming racer; **role:** Display current car/boat/aircraft form.
- **name:** particleEffect; **on:** Custom transforming racer; **role:** Drift, successful stunt and All-Star boost effects.

### modules

- **name:** createCircuitRace; **role:** Compose ordered lap gates, live standings, finish order and safe vehicle respawn; register each racer and step race.system. Use CheckpointVolume mode 'lap' with matching raceId and dense order; cup/mission rewards remain custom.

### custom

- **what:** Ground car uses WheeledVehicle; add distinct boat and aircraft handling with seamless gate transformation and drift boost; **capability:** vehicle-controllers
- **what:** Air stunt recognition with successful-landing boost and crash/fall recovery; **capability:** specialized-traversal
- **what:** Lap-dependent road removal and water/air route collision changes; **capability:** mutable-world-collision
- **what:** Weapon/defence item behavior and character-specific All-Star comeback burst; **capability:** item-interaction-states
- **what:** createCircuitRace owns lap/rank; add cup scoring and authored World Tour objectives/difficulty star rewards; **capability:** objective-scoring
- **what:** followRacingLine owns ground steering/recovery; add boat/aircraft routing and weapon decisions; **capability:** agent-behavior
- **what:** Four local split-screen seats and up to ten online racer seat policy for this version; **capability:** local-multiplayer-input

**hud:** matchSummary() for match outcome and player score; extra widgets: Racer/mod/track and difficulty menus; Position, lap and race timer; Minimap and route markers; Held item and All-Star availability; Drift charge/stunt feedback; Countdown, recovery and finish messages; World Tour stars/unlocks; Race results and Grand Prix standings

**level:** src/level.json places grid/recovery starts, tagged per-mode routes, transform/lap triggers, pickups, fall volumes and route-segment meshes; water handling belongs to custom boat movement. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'. Place named WheeledVehicle racers, CheckpointVolume lap gates and VehicleGripVolume oil areas; see docs/recipes/racing-and-vehicles.md.

**multiplayer needs:** Realtime vehicle prediction for ten racers; authoritative gates, item collisions and lap-route state.

**ip note:** Avoid Sonic/Sega characters, crossover worlds, vehicle shapes, music and All-Star animations.

## gsplat fit

**score:** 3

**why:** Captured roads and lakes work, but transforming routes and aerial spectacle need extensive authored overlays.

**adaptation:** Connect captured waterfront roads with mesh ramps, navigable water and flight corridors; original vehicles transform at visible gates.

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
- KillVolume
- Pickup
- Projectile
- MeshActor
- CameraActor
- spline
- cameraArm
- mesh
- particleEffect

### missing

- Distinct car, boat and aircraft handling with seamless gate transformation and drift boost
- Air stunt recognition with successful-landing boost and crash/fall recovery
- Lap-dependent road removal and water/air route collision changes
- Weapon/defence item behavior and character-specific All-Star comeback burst
- Ordered lap/rank/cup scoring and authored World Tour objectives/difficulty star rewards
- Mode-specific racing-line, weapon and recovery decisions
- Four local split-screen seats and up to ten online racer seat policy for this version

## capabilities missing

- configurable-content-tables
- mutable-world-collision
- objective-scoring
- progression-upgrades
- vehicle-controllers

**id:** sonic-all-stars-racing-transformed

## aliases

- sonic racing transformed
- sega all stars
- sega superstar racing
- sonic kart
- corrida sonic

**category:** sports

**platform:** PC, PS3, Xbox 360, Wii U, Vita and 3DS; this card targets PC/home-console races

## popularity

**evidence:** 1.36 million units in Sega’s FY ended March 2013, Europe/US packaged major-title reporting; unit-sales rank 7 here. Not a current lifetime estimate.

**source:** https://www.segasammy.co.jp/cms/wp-content/uploads/2023/03/tanshin_hosoku_20130510_e_final.pdf

**as of:** 2013-03

## routing

### genres

- racing
- kart
- party

### keywords

- transforming vehicles
- boat
- plane
- drift
- weapons
- all-star move
- fantasy motorsport

