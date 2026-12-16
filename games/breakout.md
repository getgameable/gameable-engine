# Breakout

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A horizontal paddle keeps a ball bouncing into rows of bricks.

**core loop:** Track the descending ball, choose rebound angle and open a route above the brick wall.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** paddle-ball

**template fit notes:** Candidate family, not built: supplies bounded ball, constrained paddle inputs, collision and score. Add title-specific rebound/speed behavior, serve or drain rules, and brick/shrink progression where applicable.

## rules

**objective:** Clear two walls of bricks using available balls.

**lose conditions:** Ball passing paddle costs turn; original gives three turns for two screens.

**scoring:** Yellow 1, green 3, orange 5, red 7; two rows per color, 14 bricks per row: 448 per wall, 896 for two walls.

**round structure:** 1976 original discrete-logic arcade, not Super Breakout or Arkanoid: two 112-brick screens; no powerups or bosses.

### key mechanics

- Paddle moves horizontally only; top and side walls reflect ball.
- Rows bottom-to-top yellow/yellow, green/green, orange/orange, red/red. Each brick disappears on one hit.
- Ball accelerates at 4th and 12th paddle hits and upon orange/red contact.
- Paddle becomes half width after ball reaches upper wall beyond red rows.
- Two-player option alternates independent play, never simultaneous opposing paddles.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** fixed

## controls

**keyboard mouse:** Mouse horizontal position or A/D moves paddle

**gamepad:** Analog stick horizontal paddle

**touch:** Drag paddle horizontally; avoid finger obscuring ball

**movement:** paddle translation and constrained ball reflection

**ai:** None; scripted ball reflection and brick collisions.

**world:** Single rectangular court, brick wall above paddle and drain below.

## ui hud

- Player scores
- Ball/turn counter
- Player indicator
- Credit/start prompts
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** Large segmented score/turn digits sit above the horizontal brick wall, outside the main ball space; the active player and ball number are small numeric indicators. The lower field is empty apart from the paddle and ball, with no health gauge or item inventory.

**typography:** Blocky segmented numeric display, thick straight strokes, little running text; Google Font: Orbitron (numeric substitute).

**palette:**

- #FFFFFF scoreboard digits on untinted portions
- #000000 black field and score backing
- #FFD800 yellow tint where overlay crosses lower HUD/field
- #00B84A green overlay band, not a digital UI fill

**screens:**

- Attract/start: simple court/brick display, with cabinet instructions and coin/serve controls rather than an illustrated title menu.
- Ball lost/turn: board and score persist as the ball-number/player indicators change.
- Wall clear: new wall appears for the next board without an elaborate victory card.
- Game end: final scores remain; no initials entry, shop, native pause or modern high-score menu.

**notes:** The 1976 screen is monochrome hardware viewed through coloured strips; swatches approximate that physical tint, not an RGB HUD theme. Avoid later power-up panels and replace Atari branding, cabinet illustration and audio with original work.

ui sources: https://en.wikipedia.org/wiki/Breakout_%28video_game%29, https://www.mobygames.com/game/9001/breakout/screenshots/arcade/669750/, https://4nerds-gaming.com/hardware-breakout-arcade/

## juice

- Serve: small square ball enters the open field after the serve input; presentation stays spare.
- Paddle return: instantaneous rebound and short electronic contact tone.
- Brick hit: exactly the struck rectangle disappears with a sharp beep; no debris cloud.
- Side/top contact: clean bounce with another short tone, without screen shake.
- Break through wall: rapid rebounds above the bricks produce a dense run of beeps and disappearing blocks.
- Top reached: paddle visibly narrows, making the increased difficulty apparent without a warning panel.
- Miss: ball disappears below the paddle and the ball/turn indicator advances before the next serve.

**look feel:** Minimal geometric field, sharp rebounds, acceleration and narrow-paddle tension.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs serve, rally, turn loss, wall clear and game over; manages 3 turns across 2 walls and independent alternating-player runs.
- **name:** GameState; **role:** Publishes phase, wall number, brick occupancy, paddle-hit count, ball velocity, active seat, credits and recorded scores.
- **name:** PlayerState; **role:** Owns each seat’s score, turns remaining, paddle width and cleared-wall progress.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Maps dial, horizontal keys, stick or touch drag to the active paddle’s horizontal position.
- **name:** FlyingPawn; **derive:** defineActor; **role:** Presents the paddle on its horizontal rail and changes its width when upper-wall contact triggers shrink.

### actors

- **name:** PlayerStart; **role:** Marks the active paddle’s bottom-rail starting position.
- **name:** BlockingVolume; **role:** Supplies the top and 2 side surfaces used by ball reflection.
- **name:** MeshActor; **role:** Draws 112 bricks in 8 rows of 14 plus the ball; brick visibility follows the custom occupancy state.
- **name:** TriggerBox; **role:** Detects a ball passing below the paddle and requests loss of one turn.
- **name:** CameraActor; **role:** Frames the paddle rail, all 8 brick rows and the ball in one fixed view.

### components

- **name:** box; **on:** Paddle FlyingPawn; **role:** Supplies the paddle contact rectangle and applies the half-width size selected by wall progression.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays paddle/wall bounces, brick breaks, turn loss and wall-clear cues.
- **name:** worldWidget; **on:** Paddle FlyingPawn; **role:** Displays the active seat and remaining-turn callout beside the paddle.

### custom

- **what:** Resolves deterministic planar ball contacts and paddle-dependent rebound angles.; **capability:** ball-projectile-physics
- **what:** Maintains brick occupancy, color awards and ball acceleration triggers.; **capability:** mutable-world-collision
- **what:** Controls upper-wall paddle shrink, three-turn stock and two-wall progression for alternating seats.; **capability:** item-interaction-states

**hud:** Scores/turns read PlayerState.score/PlayerState.turns; player indicator reads GameState.activeSeat; credits/start/instructions/game-over screens read GameState.credits/GameState.phase; retained score display reads GameState.recordedScores.

**level:** src/level.json places 1 fixed CameraActor, 1 PlayerStart, 3 top/side BlockingVolumes, 1 lower miss TriggerBox, 112 brick MeshActors and 1 ball MeshActor; the second wall reuses the brick layout. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Breakout names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 2

**why:** Abstract bricks and precise screen-space rebounds barely use a scanned world or animated characters.

**adaptation:** Mount a physical-looking planar rebound court in a scanned recreation room; keep camera perpendicular and collision independent from decoration.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- FlyingPawn
- PlayerStart
- BlockingVolume
- MeshActor
- TriggerBox
- CameraActor
- box
- audioComponent
- worldWidget

### missing

- Resolves deterministic planar ball contacts and paddle-dependent rebound angles.
- Maintains brick occupancy, color awards and ball acceleration triggers.
- Controls upper-wall paddle shrink, three-turn stock and two-wall progression for alternating seats.

## capabilities missing

- ball-projectile-physics
- item-interaction-states
- mutable-world-collision
- round-phase-orchestration

**id:** breakout

## aliases

- break out
- brick breaker
- rompe ladrillos
- quebra blocos
- breakout arcade

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 11,000 dedicated cabinets manufactured during original production run; ranked fifth in US 1976 RePlay earnings chart.

**source:** https://en.wikipedia.org/wiki/Breakout_(video_game)

**as of:** 2026-10

## routing

### genres

- arcade
- paddle

### keywords

- bricks
- paddle
- ball
- brick breaker
- rebound

