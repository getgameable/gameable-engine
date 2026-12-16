# Asteroids

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** An inertial ship shoots splitting rocks in a wrapping space arena.

**core loop:** Rotate to aim, thrust through a safe gap, break rocks, evade saucers.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** shmup

**template fit notes:** Candidate family, not built: supplies planar movement, projectiles, enemy spawning and score/lives. Add the title-specific movement, enemy schedules and state machines described here; existing top-down is only a shooter script, not a faithful arcade ruleset.

## rules

**objective:** Destroy every asteroid fragment to start the next wave and maximize score.

**lose conditions:** Contact with rock, saucer or hostile shot destroys ship; hyperspace may also destroy it; no ships ends run.

**scoring:** Large/medium/small rock 20/50/100; large/small saucer 200/1,000. Extra ship usually every 10,000; operator configurable.

**round structure:** 1979 original: first wave 4 large rocks; later waves rise to at most 11. Clear all fragments to advance, indefinitely.

### key mechanics

- Large splits into two medium; medium into two small; small disappears when hit. 26-rock object cap can suppress one child.
- Ship, shots and rocks wrap screen boundaries; collision arena has no solid perimeter.
- Thrust adds velocity along heading; rotation changes heading without instantly changing velocity; speed decays when not thrusting.
- At most four player shots in flight; hyperspace chooses uncertain re-entry with destruction risk.
- Large saucer fires randomly; small saucer aims at player with increasing accuracy.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** top-down

## controls

**keyboard mouse:** Left/right rotate; Up thrust; Space fire; Shift hyperspace

**gamepad:** D-pad rotate; south fire; trigger thrust; north hyperspace

**touch:** Rotate buttons, thrust, fire and hyperspace zones; dense but usable

**movement:** inertial thrust and rotation on a wrapping plane

**ai:** Drifting rocks; large random-fire and small aimed-fire saucers.

**world:** One toroidal empty arena.

## ui hud

- Both player scores
- High score
- Reserve ship icons
- Credit count
- High-score initials entry
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** Thin vector score numerals sit at the upper-left and upper-right, with the high-score readout smaller near the top centre. Tiny outlined reserve ships line up beneath the active score; credits and start instructions occupy the lower centre only outside play.

**typography:** Thin angular monoline vector capitals and open polygonal numerals, no filled pixel blocks; Google Font: Orbitron (light-weight substitute).

**palette:**

- #FFFFFF bright score strokes
- #BFBFBF dimmer vector instructions and reserve outlines
- #000000 empty HUD/playfield backing

**screens:**

- Attract/start: drifting asteroid demonstration with centred push-start and coin instructions.
- Wave transition: empty space briefly separates one rock field from the next; no large level-clear card.
- Game over: thin centred GAME OVER lettering over the field.
- High-score entry/table: angular initials and aligned score rows on black; native arcade has no pause.

**notes:** Large areas of black and hairline HUD strokes are essential; greys estimate CRT brightness rather than authored colour fills. Use independently drawn geometry, title treatment and synthesized sounds, not copied vector data or branding.

ui sources: https://strategywiki.org/wiki/Asteroids/Gameplay, https://www.mobygames.com/game/8872/asteroids/screenshots/

## juice

- Thrust: a flickering line flame appears behind the ship with a dry sustained thrust hiss.
- Fire: small white point projectiles leave the nose with short high electronic ticks.
- Asteroid hit: outline bursts into moving line fragments, accompanied by a low burst; larger rocks split visibly.
- Saucer arrival: pulsing electronic warble announces the small outline entering from the edge.
- Ship destroyed: ship breaks into drifting line segments with an abrupt explosion sound.
- Hyperspace: ship vanishes and reappears elsewhere without a portal animation.
- Wave tension: alternating low heartbeat notes quicken as the remaining rock field diminishes.

**look feel:** White vector outlines, empty negative space, thrust hiss and accelerating heartbeat.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs wave start, ship loss and game over; advances after all fragments disappear; starts with 4 large rocks and grants configurable 10,000-point extra ships.
- **name:** GameState; **role:** Publishes phase, wave, live rock count, saucer activity, high score and credits.
- **name:** PlayerState; **role:** Keeps each alternating seat’s score, reserve ships and extra-ship progress.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Maps rotate, thrust, fire and hyperspace controls to the ship controller and its 4-shot gate.
- **name:** FlyingPawn; **derive:** defineActor; **role:** Presents the ship’s heading, inertial velocity, thrust and destruction state on the wrapped plane.
- **name:** AIController; **derive:** defineAIController; **role:** Drives saucer crossings; selects random large-saucer fire and increasingly accurate small-saucer aim.

### actors

- **name:** PlayerStart; **role:** Marks the ship’s normal respawn anchor; custom safety logic chooses actual reentry.
- **name:** Spawner; **role:** Creates wave rocks and saucers; split-child accounting shares the 26-rock cap.
- **name:** Projectile; **role:** Carries player and hostile shots through wrapped space; reports ownership and seam-aware impacts.
- **name:** MeshActor; **role:** Draws 3 rock sizes and saucers using positions and collision results from the toroidal simulation.
- **name:** CameraActor; **role:** Frames the full wrapped playfield overhead without tracking individual objects.

### components

- **name:** rotatingMovement; **on:** Rock MeshActor; **role:** Spins rock visuals while the toroidal solver owns their translation and collision.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays thrust, player fire, rock breakup, saucer and accelerating heartbeat cues.
- **name:** worldWidget; **on:** Player FlyingPawn; **role:** Displays the ship-loss callout at the ship’s destruction position.

### custom

- **what:** Provides seam-aware toroidal movement and collision for ships, rocks and projectiles.; **capability:** grid-wrapping-movement
- **what:** Implements ship rotation, thrust inertia, drag, risky hyperspace and the four-shot limit.; **capability:** vehicle-controllers
- **what:** Manages recursive rock splitting, wave populations and the 26-rock object cap.; **capability:** mutable-world-collision

**hud:** Both scores and ship icons read PlayerState.score/PlayerState.ships; high score/credits read GameState.highScore/GameState.credits; instructions/start/game-over/results/initials entry read GameState.phase.

**level:** src/level.json places 1 fixed CameraActor, 1 PlayerStart and 2 Spawners for rocks/saucers; 4 large rocks spawn in wave 1, rising to at most 11 later; no perimeter walls are placed.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Asteroids names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 1

**why:** Open toroidal space and tiny vector ships gain little from a captured location or humanoid animation.

**adaptation:** Place a planar drone arena over a scanned hangar floor; use explicit edge portal effects and uncluttered collision plane.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- FlyingPawn
- AIController
- PlayerStart
- Spawner
- Projectile
- MeshActor
- CameraActor
- rotatingMovement
- audioComponent
- worldWidget

### missing

- Provides seam-aware toroidal movement and collision for ships, rocks and projectiles.
- Implements ship rotation, thrust inertia, drag, risky hyperspace and the four-shot limit.
- Manages recursive rock splitting, wave populations and the 26-rock object cap.

## capabilities missing

- configurable-content-tables
- grid-wrapping-movement
- mutable-world-collision
- vehicle-controllers
- weapon-handling

**id:** asteroids

## aliases

- asteroids arcade
- asteroides
- asteroids like game
- space rocks

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 100,000 hardware units in historical best-selling list (2001 cutoff in highest-grossing table); individual article gives a narrower 47,840 upright + 8,725 cocktail production count. Counts are not interchangeable.

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- shooter
- shmup

### keywords

- inertia
- wraparound
- asteroids
- hyperspace
- rotate thrust

