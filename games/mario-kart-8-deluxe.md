# Mario Kart 8 Deluxe

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A kart race where drifting, shortcuts and position-sensitive items create constant overtakes.

**core loop:** Steer through corners, charge a drift boost, collect an item, attack or defend, and chase the next checkpoint.

**template:** kart

**template status:** exists

**Base template:** kart

**Start instruction:** Start from the kart template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** kart

**template fit notes:** Kart remains planned. Start from its base template and compose WheeledVehicle, bindVehicleInput, followRacingLine, createCircuitRace lap gates and vehicle item effects; add special boosts, transformations and item/cup policy. The existing race template is an obstacle race, not a kart scaffold.

## rules

**objective:** Finish the race first; win a Grand Prix by accumulating the most placement points.

**lose conditions:** Lower finish position loses points; falling off causes rescue and time loss, not permanent elimination.

**scoring:** For a 12-racer race: placements award 15,12,10,9,8,7,6,5,4,3,2,1 points; coins improve speed up to ten held.

**round structure:** Standard Grand Prix: four races; most tracks have three laps, with section-based exceptions; battle modes are separate.

### key mechanics

- Hold drift through corners and release for a mini-turbo; longer charge provides stronger boost tiers.
- Carry up to two items in order; item boxes award attacks, defence or boosts.
- Straight projectiles bounce; homing projectiles pursue racers; leader-seeking attacks create comeback pressure.
- Ramps allow timed tricks; underwater, gliding and anti-gravity sections change handling.
- Smart steering and automatic acceleration are optional accessibility aids.

## players

**min:** 1

**max:** 12

**mode:** pvp

**local or online:** local or online; original Switch up to 4 split-screen, online up to 12

**camera:** chase (vehicle)

## controls

**keyboard mouse:** Gizmo adaptation: WASD steer/accelerate, Space drift, E item, Q rear view.

**gamepad:** Original Switch: left stick steer, A accelerate, B brake, R/ZR drift/trick, L/ZL item, X rear view.

**touch:** Gizmo adaptation: auto accelerate, virtual steering or tilt, drift and item buttons.

**movement:** Arcade vehicle driving, drift, jump tricks, gliding and anti-gravity driving.

**ai:** CPU racers follow racing lines, drift, use items and recover after falls; difficulty affects pace.

**world:** Closed tracks with checkpoints, ramps, shortcuts, item lines and rescue zones; separate battle arenas.

## ui hud

- Character/vehicle/course and assist selection
- Position 1–12
- Lap or section counter
- Two item slots
- Coin count
- Course minimap with racer markers
- Countdown and finish banner
- Placement points, cup standings and podium
- Pause/settings and online lobby

## ui style

**layout:** Two overlapping circular item slots occupy the top-left, the active item larger than the reserve. Coin count and lap/section counter share the bottom-left, a large gold placement numeral anchors the bottom-right and the thin white track map with racer faces sits on the right; split-screen compresses these into each viewport.

**typography:** Heavy rounded sans-serif counters with black outline/shadow, slanted oversized placement digits with gold shading; Google Font: Nunito Sans (ExtraBold substitute).

**palette:**

- #FFFFFF lap digits and map line
- #111111 counter outlines and translucent backing
- #FFD240 position numerals and coin accents
- #3CA5FF blue menu panels
- #FFDC40 menu selection highlights

**screens:**

- Title: large racing illustration, title and start prompt.
- Main/setup: blue icon tiles, character grid, rotating vehicle preview and cup/course panels.
- Race ready: track introduction then large centre countdown.
- Pause: compact overlaid options and controller/assist indicators.
- Finish/results: large FINISH, animated race standings and cup points table.
- Cup podium: celebratory podium, trophy and star-rating result.
- Online lobby: globe/room scene with player avatars, course vote tiles and countdown.

**notes:** The outsized gold place number and paired item circles keep party-racing information readable; colours are estimates. Replace characters, item silhouettes, cup emblems, tracks, logo and recognizable jingles.

ui sources: https://dy822md8ge77v.cloudfront.net/root/live/pdf/game_guides/mario_kart/ENG/MarioKart8D_ENG.pdf, https://www.mariowiki.com/Mario_Kart_8_Deluxe

## juice

- Countdown/start: lights and rising count tones culminate in a start blast; well-timed acceleration gives an exhaust surge.
- Item box: translucent box shatters, slot cycles rapidly through icons with roulette ticks before a selection chime.
- Coin: bright spin/sparkle and high metallic ping, counter increments.
- Drift charge: wheel sparks progress blue to orange to purple, with increasingly intense charge sounds.
- Boost release: exhaust flames and speed streaks burst as the kart lunges forward with a whoosh.
- Item hit: spin or tumble, comic stars/smoke, loss of coins and a sharp character reaction.
- Final lap: lap board and cue announce the last circuit as music becomes faster.
- Finish: placement locks, FINISH fills the centre and finish music leads into standings.

**look feel:** Saturated toy-like tracks, readable item silhouettes, lively music and punchy impacts; elastic party competition.

**session length:** Planning estimate: 2–5 minutes per race, 10–20 minutes per four-race cup.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Four-race Grand Prix; usual three laps with authored section exceptions. Rank twelve racers for 15,12,10,9,8,7,6,5,4,3,2,1 cup points. Rescue falls with time loss; battle modes excluded.
- **name:** GameState; **derive:** defineActor; **role:** Publish lap/section progression, race order, finish results, cup totals and rescue phase.
- **name:** PlayerState; **derive:** defineActor; **role:** Placement, lap/section, four-race cup points, up to ten coins, ordered two-item inventory and drift charge.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess WheeledVehicle and bindVehicleInput for throttle, steering, brake and handbrake; Steer/accelerate, hold/release drift, trick and use first of two ordered items; optional smart steering and auto acceleration.
- **name:** AIController; **derive:** defineAIController; **role:** Possess CPU WheeledVehicle racers; followRacingLine(ctx, ai, ordered TargetPoint names or named spline, options) supplies steering, corner braking and stuck recovery. Custom policy selects drift boosts, items and transformations.

### actors

- **name:** WheeledVehicle; **role:** Possessable four-wheel ground car with vehicleMovement handling presets arcade, grippy and drift; built-in cameraArm chase camera. Authority simulation only; no client prediction. Boat/aircraft, wall driving and special boosts require custom behavior where the rules call for them.
- **name:** PlayerStart; **role:** Twelve tagged starting-grid and custom rescue poses.
- **name:** TargetPoint; **role:** Ordered lap/section and safe-rescue markers; tag identifies route segments.
- **name:** TriggerBox; **role:** Trick, transformation and stunt sensors; lap validation belongs to CheckpointVolume and createCircuitRace.
- **name:** KillVolume; **role:** Automatically recovers registered vehicle racers at a free circuit gate slot, preserving accepted gates and laps and resetting vehicle handling, velocity and input; occupied slots retry. Add game-specific rescue penalties separately.
- **name:** Pickup; **role:** Item boxes and coins; onPickedUp invokes allocator or coin award, respawnSeconds set per track.
- **name:** Projectile; **role:** defineProjectile with hitResponse: 'effect' and onProjectileHit for item impacts; homingTarget selects a car, applyVehicleImpulse adds impact/spin and setVehicleGrip adds timed grip loss without damage workarounds.
- **name:** MeshActor; **role:** Track banks, ramps and props; fixed collision uses authored boxes.
- **name:** CameraActor; **role:** Chase view; fov 60 initially.
- **name:** VehicleGripVolume; **role:** Place or drop oil/low-grip areas with duration, gripScale and recovery; vehicle reset clears timed handling effects.
- **name:** CheckpointVolume; **role:** Circuit gate mode 'lap', matching raceId and dense order; gate zero is the start, then all gates must be crossed forward before a lap counts.

### components

- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root: choose handling arcade, grippy or drift and override speed, steering, suspension or grip settings; use the SDK vehicle controls rather than bespoke car integration.
- **name:** spline; **on:** Custom route actor; **role:** Optional authored racing/road line consumed by AIController followRacingLine; ordered TargetPoint names also work.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera; configure spacing without steering the car from camera look.
- **name:** mesh; **on:** Custom kart actor; **role:** Kart/rider render driven by vehicle state.
- **name:** particleEffect; **on:** Custom kart actor; **role:** Boost tier and trick trails.

### modules

- **name:** createCircuitRace; **role:** Compose ordered lap gates, live standings, finish order and safe vehicle respawn; register each racer and step race.system. Use CheckpointVolume mode 'lap' with matching raceId and dense order; cup/mission rewards remain custom.

### custom

- **what:** Arcade chassis uses WheeledVehicle; add drift charge/mini-turbo tiers, trick timing, underwater/glider/anti-gravity handling, smart steering and auto acceleration; **capability:** vehicle-controllers
- **what:** createCircuitRace owns lap validation and placement; add section exceptions, twelve-place cup points, ten-coin speed cap and safe rescue/time penalty; **capability:** objective-scoring
- **what:** Position-sensitive two-slot allocation, defence, boost and leader targeting; compose defineProjectile homingTarget/effect hooks, VehicleGripVolume, applyVehicleImpulse and setVehicleGrip for impacts; **capability:** item-interaction-states
- **what:** followRacingLine owns ground pursuit/recovery; add CPU drift/item decisions; **capability:** agent-behavior
- **what:** Local controller seats and split-screen racing cameras; **capability:** local-multiplayer-input

**hud:** matchSummary() for match outcome and player score; extra widgets: Character/vehicle/course and assist selection; Position 1–12; Lap or section counter; Two item slots; Coin count; Course minimap with racer markers; Countdown and finish banner; Placement points, cup standings and podium; Pause/settings and online lobby

**level:** src/level.json places twelve grid starts, route TargetPoints, lap/transition TriggerBoxes, coin/item Pickups, fall volumes, track meshes and chase CameraActor. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'. Place named WheeledVehicle racers, CheckpointVolume lap gates and VehicleGripVolume oil areas; see docs/recipes/racing-and-vehicles.md.

**multiplayer needs:** Realtime vehicle sync for up to 12, prediction and server-validated checkpoints, item hits and finish order.

**ip note:** Avoid Mario characters, Nintendo tracks, item art/names, jingles and kart designs; use original racers and gadgets.

## gsplat fit

**score:** 3

**why:** Captured roads support racing, but vertical fantasy tracks and cartoon anti-gravity need authored geometry.

**adaptation:** Lay an original kart circuit through a captured park or campus; use visible mesh ramps, barriers and generic gadgets.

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

- Kart dynamics with drift charge/mini-turbo tiers, trick timing, underwater/glider/anti-gravity handling, smart steering and auto acceleration
- Ordered lap/section validation, twelve-place cup points, ten-coin speed cap and safe rescue/time penalty
- Position-sensitive ordered two-slot item allocation, defence, boost, homing and leader-seeking attacks
- Racing-line pursuit, drift/item decisions and recovery for CPU racers
- Local controller seats and split-screen racing cameras

## capabilities missing

- agent-behavior
- configurable-content-tables
- item-interaction-states
- specialized-traversal
- vehicle-controllers

**id:** mario-kart-8-deluxe

## aliases

- mario kart
- mariokart
- mk8
- mk8dx
- kart racer like mario
- carreras de karts
- corrida de kart

**category:** sports

**platform:** Nintendo Switch; Switch 2 backwards compatibility

## popularity

**evidence:** 71.53 million lifetime units as of June 30, 2026, including bundles; unit-sales rank 2 in this selection.

**source:** https://www.nintendo.co.jp/ir/en/finance/software/switch.html

**as of:** 2026-06

## routing

### genres

- racing
- kart
- party

### keywords

- drift
- boost
- laps
- items
- minimap
- battle mode
- fantasy motorsport

