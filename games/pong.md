# Pong

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Two paddles rally a ball until one misses.

**core loop:** Move vertically to intercept, use contact position to alter return angle, recover for next shot.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** paddle-ball

**template fit notes:** Candidate family, not built: supplies bounded ball, constrained paddle inputs, collision and score. Add title-specific rebound/speed behavior, serve or drain rules, and brick/shrink progression where applicable.

## rules

**objective:** Be first to 11 points in original 1972 arcade rules.

**lose conditions:** Opponent scoring 11 ends match; no lives, damage or elimination within a rally.

**scoring:** One point when opponent fails to return ball; first to 11, no tennis deuce.

**round structure:** 1972 original is two human players simultaneously, one game to 11 with repeated serves after points.

### key mechanics

- Paddles constrained vertically at opposite sides; ball reflects from top/bottom boundaries.
- Paddle contact position changes outgoing angle; repeated successful returns increase speed.
- Original has a small upper reach gap where a ball can pass; keep original collision behavior rather than infinite paddle reach.
- Exact speed increments and serve circuitry timings unknown in card. No CPU opponent in original; any solo bot is an adaptation.

## players

**min:** 2

**max:** 2

**mode:** pvp

**local or online:** local simultaneous

**camera:** fixed

## controls

**keyboard mouse:** P1 W/S, P2 up/down; mouse vertical optional per player

**gamepad:** Each local player uses vertical stick

**touch:** Two vertical drag lanes, one at each edge

**movement:** vertical paddles and planar ball reflection

**ai:** None in original. Optional adaptation bot tracks ball with reaction delay and limited speed.

**world:** Single rectangular court divided by dotted center line.

## ui hud

- Left and right scores
- Coin/start prompt
- Winner indication
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** Two oversized segmented scores sit near the top, one on each side of the dashed vertical centre line. There are no panels, nameplates, lives, meters or in-rally text; paddles and square ball share the same monochrome brightness as the scores.

**typography:** Large rectilinear segmented numerals built from lit bars; Google Font: Orbitron (squared numeral substitute, custom segment rendering closer).

**palette:**

- #FFFFFF score digits and court marks
- #000000 empty field
- #BFBFBF approximate CRT edge luminance, not a separate designed accent

**screens:**

- Attract: unattended ball movement on the court; instructions are principally printed on the cabinet, not a modern title menu.
- Coin/start: accepting a coin enables the match on the same court.
- Point reset: scores persist while the next ball is served.
- End: final winning score remains before unattended play resumes; no native pause, initials table, shop or results card.

**notes:** The interface is almost entirely the two giant numbers; the third swatch describes display falloff rather than extra colour. Create original branding and tones; do not reproduce Atari marks or cabinet art.

ui sources: https://www.mobygames.com/game/64135/pong/, https://www.namelessalgorithm.com/game_audio/blog/pong/, https://www.arcade-history.com/?id=2007&page=detail

## juice

- Paddle contact: ball instantly changes direction with a short resonant electronic pong.
- Top/bottom bounce: immediate reflected trajectory and a separate short beep.
- Miss: ball leaves the side, the opposing large digit increments and a lower scoring tone sounds.
- New serve: ball returns after the point reset; no countdown or particle burst.
- Long rally: faster travel itself raises tension while the same sparse contact sounds repeat.
- Match end: scoring stops at the winning total, leaving the result readable without a victory animation.

**look feel:** White paddles and square ball, minimal beeps, instantly understandable head-to-head timing.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs start, serve, rally, point and match-end phases for 2 human seats; stops when either score reaches 11.
- **name:** GameState; **role:** Publishes phase, serving side, ball position/velocity, rally return count, winner, credits and recorded scores.
- **name:** PlayerState; **role:** Owns one seat’s point total and paddle position; retains the result for the winner display.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Maps each seat’s dial, vertical keys, stick or touch drag to its paddle’s vertical position.
- **name:** FlyingPawn; **derive:** defineActor; **role:** Provides 2 vertically constrained paddles with the original upper reach gap.

### actors

- **name:** PlayerStart; **role:** Marks the left and right paddle starts for seats 0 and 1.
- **name:** BlockingVolume; **role:** Supplies the top and bottom surfaces used by ball reflection.
- **name:** MeshActor; **role:** Draws the ball at the custom planar solver’s position.
- **name:** TriggerBox; **role:** Detects missed returns on each side and reports which seat receives the point.
- **name:** CameraActor; **role:** Keeps both paddles and the complete ball court visible in one fixed view.

### components

- **name:** box; **on:** Paddle FlyingPawn; **role:** Supplies the paddle rectangle and upper reach gap to the contact-angle solver.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays distinct paddle-contact, wall-bounce and point beeps.
- **name:** worldWidget; **on:** Paddle FlyingPawn; **role:** Displays the winner marker above the paddle belonging to the seat that reached 11.

### custom

- **what:** Resolves planar ball rebounds, paddle contact angles and return-dependent speed increases.; **capability:** ball-projectile-physics
- **what:** Coordinates original two-human scoring, serves and the first-to-eleven match lifecycle.; **capability:** round-phase-orchestration

**hud:** Left/right scores read PlayerState.score; winner reads GameState.winner; coin/start/instructions/game-over screens read GameState.phase/GameState.credits; retained score display reads GameState.recordedScores.

**level:** src/level.json places 1 fixed CameraActor, 2 seat-specific PlayerStarts, 2 top/bottom BlockingVolumes, 2 side-goal TriggerBoxes and 1 ball MeshActor; 2 paddle pawns spawn at runtime. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none local; online needs authoritative ball simulation, synchronized paddle positions and latency compensation

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Pong names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 2

**why:** Captured scenery is decorative for abstract two-dimensional collision; humanoids add little to paddle control.

**adaptation:** Put an original luminous rebound court on a scanned recreation-room wall; retain perpendicular camera and clear moving shapes.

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

- Resolves planar ball rebounds, paddle contact angles and return-dependent speed increases.
- Coordinates original two-human scoring, serves and the first-to-eleven match lifecycle.

## capabilities missing

- ball-projectile-physics
- objective-scoring
- round-phase-orchestration

**id:** pong

## aliases

- pong arcade
- ping pong arcade
- paddle tennis
- jogo pong

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** Computer History Museum: over 8,000 Atari units sold by 1974; eventually 35,000. These figures exclude unauthorized clones.

**source:** https://www.computerhistory.org/revolution/story/183

**as of:** 1974

## routing

### genres

- sports
- paddle
- pvp

### keywords

- pong
- paddles
- 11 points
- rally
- two player

