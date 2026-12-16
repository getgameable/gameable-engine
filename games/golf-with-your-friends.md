# Golf With Your Friends

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Up to twelve friends putt simultaneously through novelty mini-golf courses with optional collisions and rule-changing effects.

**core loop:** Inspect the next ramp or bank, aim and set power, strike once the ball rests, watch the bounce and line up the next putt.

**template:** golf

**template status:** exists

**Base template:** golf

**Start instruction:** Start from the golf template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** golf

**template fit notes:** Candidate family directly supplies aim/power, holes and par; add simultaneous multiplayer, optional inter-ball collision, novelty hazards, effects and cumulative scorecards.

## rules

**objective:** Finish the course with the lowest total stroke count under the selected rules.

**lose conditions:** Missing the cup costs further strokes; an out-of-bounds ball resets to a valid lie under the course rules. Hole stroke/time caps end unfinished attempts with a penalty; exact default caps and penalty formula unknown.

**scoring:** Each strike adds a stroke; compare per-hole and cumulative scores against par. Lowest total wins; ties can remain tied unless a selected mode supplies a tiebreak.

**round structure:** An ordered course, commonly 18 holes; players shoot simultaneously and move to the next hole after everyone finishes or the hole limit expires.

### key mechanics

- Standard online play supports up to 12 players, and practice can be solo.
- Aim direction and shot power determine the initial ball impulse; wall banks, slope and moving obstacles determine the resulting path.
- A player waits for their ball to stop before the next ordinary stroke; other players can be putting at the same time.
- Cups complete the hole; ramps, cannons, themed hazards and moving objects create alternate routes and timing challenges.
- Optional ball collision makes friends' shots interfere; power-ups can change gravity, ball shape or other behavior.
- Hockey and basketball variants exist but replace standard cup scoring and are outside this base mini-golf card.
- Cosmetic hats, skins and trails identify balls without being required for standard shot skill.

## players

**min:** 1

**max:** 12

**mode:** party

**local or online:** online; separate local options may differ

**camera:** orbit

## controls

**keyboard mouse:** Rebuild layout: mouse orbit/aim, hold and drag left mouse to choose power then release to strike, wheel zoom, scorecard button; exact native defaults unknown.

**gamepad:** Proposed: right stick aim/camera, left stick or trigger shot power, face button confirm shot, shoulder scorecard.

**touch:** Drag to aim and set power with a clear trajectory arrow, release or tap confirm to shoot; two-finger orbit/zoom and separate scorecard button.

**movement:** ball physics driven by discrete putt impulses, gravity, rolling friction and obstacle contacts

**ai:** No opponent AI required; timed course machinery follows scripts.

**world:** Bounded mini-golf lanes with walls, slopes, obstacles, one starting area and target cup per hole, arranged in a themed course.

## ui hud

- Current hole number and par
- Current strokes and any stroke limit
- Hole timer when enabled
- Aim direction and shot-power indicator
- Player/ball labels
- Per-hole and cumulative scorecard
- Waiting/spectator state after holing out
- Course, collision, effects and lobby settings
- Final standings and cosmetics menus

## ui style

**layout:** A translucent hole-number panel sits along the left, while a horizontal shot-power gauge occupies bottom-left; par/stroke information sits near the lower-right with contextual control hints. Optional timer and player/score feed occupy the upper margins, ball names float over competitors, and the full scorecard opens as a wide player-by-hole table.

**typography:** Bold friendly sans serif with clean white numerals, modest dark shadow and clear compact table labels; Google Font: Nunito Sans.

**palette:**

- #FFFFFF hole, par and player text
- #272936 translucent purple-gray panels
- #A8D367 power gauge outline/fill
- #DBB24E selected score/reward accents
- #64BFD2 player/menu highlights

**screens:**

- Title/lobby: colorful course backdrop, large play/host/join controls, roster, course thumbnail and game-rule options.
- Course/hole intro: camera shows the themed hole and identifies its number/par before aiming.
- Shot setup: ball remains central, aiming guide points from it and power gauge fills as input sets strength.
- Scorecard: wide dark translucent grid with player rows, numbered hole columns, per-hole strokes and totals.
- Holed-out/spectate: scoring word/number appears, then remaining players are followed with spectator target controls.
- Pause/settings: simple rectangular list over the course with audio/input and rule information.
- Final standings: completed score table and ranked players with return/rematch choices.
- Cosmetics: ball preview and grids of hats/trails/colors.

**notes:** The low-corner power meter and golf scorecard should dominate, with ample space around the ball; layouts differ across ports and updates. Invent holes, course themes, UI art, cosmetics, logo and music.

ui sources: https://www.nintendolife.com/reviews/switch-eshop/golf_with_your_friends, https://gwyf.golf/news/the-quality-of-life-update-is-out-now, https://store.steampowered.com/app/431240/

## juice

- Aim/power: direction guide tracks camera/input and power gauge grows with selected shot strength, giving immediate visual feedback.
- Putt: short club/ball contact click launches the ball; stronger shots produce faster motion rather than a combat-like flash.
- Rail/obstacle hit: hard clack and sudden ricochet show collision, with sound changing on different surfaces.
- Roll/stop: rolling sound tapers as the ball slows; camera settles and shot controls return when the ball is ready.
- Out of bounds/water: fall or splash and a reset reposition the ball with penalty/stroke information.
- Hole: ball drops with cup sound and a scoring announcement such as par/birdie; score is recorded before spectator state.
- Player collision: balls knock each other with distinct clacks and deflected trajectories when enabled.
- Round/course result: scorecard fills per-hole totals and final standings, with restrained completion music/UI cues rather than explosive combat rewards.

**look feel:** Bright playful themed mini-golf, smooth ball rolls followed by improbable ricochets; simultaneous shots keep banter going between careful aim decisions.

**session length:** unknown: commonly 18 holes, with real duration dependent on selected time caps and group pace

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run solo practice or up to 12 simultaneous players over ordered course, commonly 18 holes. Advance once all finish or hole limit expires; each strike adds a stroke, lowest cumulative total wins, ties may remain. Stroke/time caps and penalties remain configured unknown defaults; exclude hockey/basketball variants.
- **name:** GameState; **role:** Hole index/par, timer/caps, per-player completion and cumulative standings; optional ball collision/effects settings.
- **name:** PlayerState; **role:** Current/per-hole/total strokes, valid reset lie, at-rest/holed state and cosmetic ball identity.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Aim/orbit/zoom, choose shot power and strike only at rest; view scorecard or spectate while others finish.
- **name:** Spectator; **role:** After-hole spectator view while remaining players putt; camera custom code follows selected balls.

### actors

- **name:** PlayerStart; **role:** Ball starting markers for up to 12 seats, transformed to custom golf pawn spawns.
- **name:** PhysicsVolume; **role:** Authored gravity regions for course effects; tuned ball response remains custom.
- **name:** BlockingVolume; **role:** Fixed lane walls and out-of-bounds boundaries.
- **name:** TriggerSphere; **role:** Cup capture candidate volumes; custom speed/position tests decide holing.
- **name:** TriggerBox; **role:** Out-of-bounds and effect regions.
- **name:** MovingPlatform; **role:** Timed moving obstacle paths with seconds and mode.
- **name:** CameraActor; **role:** Course overview/hole introduction view.
- **name:** MeshActor; **role:** Fixed visual lanes, ramps and obstacles; smooth slope/cup colliders require custom geometry.

### components

- **name:** sphere; **on:** Custom golf ball pawn; **role:** Contact shape; custom rigid-body solver supplies rolling dynamics.
- **name:** mesh; **on:** Custom golf ball pawn; **role:** Cosmetic ball shape/skin display.
- **name:** cameraComponent; **on:** Custom golf ball pawn; **role:** Orbit follow view controlled by custom camera logic.
- **name:** cameraArm; **on:** Custom golf ball pawn; **role:** Camera boom around the resting/rolling ball.
- **name:** rotatingMovement; **on:** Custom course obstacle actor; **role:** Timed novelty obstacle rotation; custom collision follows it.

### custom

- **what:** Putt impulses, gravity, rolling friction, restitution, rest detection and optional inter-ball contact; no ordinary stroke until resting.; **capability:** ball-projectile-physics
- **what:** Aim/power input converted into one authoritative strike/stroke, including touch drag/confirm controls.; **capability:** timing-input-minigames
- **what:** Ball-centered orbit, zoom and after-hole spectating.; **capability:** camera-control-modes
- **what:** Cup capture, valid-lie out-of-bounds reset, configured penalty and stroke/time caps, per-hole/par/cumulative scorecard and lowest-total result; do not invent default cap/penalty formulas.; **capability:** objective-scoring
- **what:** Common 18-hole ordered progression with simultaneous shots; advance on everyone finished or timer/cap resolution.; **capability:** round-phase-orchestration
- **what:** Optional power-ups modify gravity, ball shape or other behavior; reset effects according to selected rules.; **capability:** item-interaction-states
- **what:** Smooth slope/cup/ramps and cannon/hazard collision, rotating obstacles and novelty route contacts.; **capability:** mutable-world-collision
- **what:** Validate 12-player shot eligibility/impulses and synchronize ball contacts, obstacle timing and completion.; **capability:** authoritative-network-validation
- **what:** Optional hats, skins and trails identify balls without changing ordinary shot skill.; **capability:** avatar-customization

**hud:** matchSummary() plus: Current hole number and par; Current strokes and any stroke limit; Hole timer when enabled; Aim direction and shot-power indicator; Player/ball labels; Per-hole and cumulative scorecard; Waiting/spectator state after holing out; Course, collision, effects and lobby settings; Final standings and cosmetics menus

**level:** src/level.json places course MeshActor lanes plus custom smooth colliders, BlockingVolume walls, seat PlayerStart, TriggerSphere cups, out-of-bounds/effect TriggerBox, PhysicsVolume, MovingPlatform and overview CameraActor; custom golf pawns are possessed by PlayerController. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 12-player authoritative ball physics and strike inputs; synchronized obstacle motion, optional ball collisions, per-player hole completion, timer and cumulative standings.

**ip note:** Avoid Golf With Your Friends branding, original hole layouts, themed art, licensed cosmetics, UI and music; author original mini-golf courses.

## gsplat fit

**score:** 4

**why:** Captured parks make attractive courses, but putting needs much cleaner surface geometry than photographic capture alone supplies.

**adaptation:** Capture a garden or courtyard, place independent smooth mesh lanes and cups, and let 3D avatars stand beside the course while the camera follows each player's ball.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- Spectator
- PlayerStart
- PhysicsVolume
- BlockingVolume
- TriggerSphere
- TriggerBox
- MovingPlatform
- CameraActor
- MeshActor
- sphere
- mesh
- cameraComponent
- cameraArm
- rotatingMovement

### missing

- Putt impulses, gravity, rolling friction, restitution, rest detection and optional inter-ball contact; no ordinary stroke until resting.
- Aim/power input converted into one authoritative strike/stroke, including touch drag/confirm controls.
- Ball-centered orbit, zoom and after-hole spectating.
- Cup capture, valid-lie out-of-bounds reset, configured penalty and stroke/time caps, per-hole/par/cumulative scorecard and lowest-total result; do not invent default cap/penalty formulas.
- Common 18-hole ordered progression with simultaneous shots; advance on everyone finished or timer/cap resolution.
- Optional power-ups modify gravity, ball shape or other behavior; reset effects according to selected rules.
- Smooth slope/cup/ramps and cannon/hazard collision, rotating obstacles and novelty route contacts.
- Validate 12-player shot eligibility/impulses and synchronize ball contacts, obstacle timing and completion.
- Optional hats, skins and trails identify balls without changing ordinary shot skill.

## capabilities missing

- ball-projectile-physics
- camera-control-modes
- item-interaction-states
- objective-scoring
- progression-upgrades
- round-phase-orchestration
- tactical-status-ui
- timing-input-minigames

**id:** golf-with-your-friends

## aliases

- golf with friends
- gwyf
- gw yf
- golfwithyourfriends
- mini golf friends
- minigolf con amigos
- golfe com amigos

**category:** friendslop

**platform:** Steam; also consoles; card covers standard simultaneous online mini-golf

## popularity

**evidence:** 20,750 all-time peak concurrent Steam players, 1 August 2021; rank 15 of this selection by Steam peak

**source:** https://steamdb.info/app/431240/charts/

**as of:** 2026-10

## also in

- sports

## routing

### genres

- sports
- golf
- party

### keywords

- mini-golf
- putting
- power
- strokes
- par
- 18 holes
- ball collision
- simultaneous

