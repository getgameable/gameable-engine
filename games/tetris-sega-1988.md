# Tetris (Sega, 1988)

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Fit falling tetrominoes into complete horizontal rows before the stack reaches the ceiling.

**core loop:** Read the next piece, shift and rotate, fill gaps, clear rows and manage the rising fall speed.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** puzzle

**template fit notes:** Candidate family, not built: board state, piece placement and line tests fit puzzle; add exact Sega cell masks, RNG, timing and non-monotonic speed curve. A physics pile is insufficient.

## rules

**objective:** Survive and maximize score by completing rows across a 10-column, 20-row well.

**lose conditions:** A blocked piece spawn ends the run; there is no life reserve or win screen.

**scoring:** At level L, m=min(5,1+floor(L/2)): single/double/triple/four-line clear = m × [100,400,900,2000]. Emptying the well multiplies that clear award by 10. Soft drop gives m points per cell. Score caps at 999,999; play continues.

**round structure:** Endless, starting level 0. Advance after 4 cleared lines, or a no-clear lock with expired level timer. Timer resets on level-up: levels 0/1–8/9–10/11–14/15–99 require 3480/2320/3480/1740/3480 frames. Normal gravity, frames/cell for levels 0–15: [48,24,18,15,12,10,8,6,4,2,10,8,6,4,2,1]; thereafter 1. Other DIP difficulties: linked source table.

### key mechanics

- Sega Rotation: all three buttons rotate counterclockwise; no kicks or initial rotation. Collision with wall, stack or ceiling rejects rotation.
- Spawn flat side up, centered leftward: I columns 4–7, O 5–6, others 4–6 (1-based); topmost block in top row. J/L/T rotations are bottom-aligned; I/S/Z have two states, O one. Use linked Sega Rotation diagrams for exact occupied cells.
- Lock delay 30 frames, step reset when the piece descends; entry delay 30, line-clear delay 42, horizontal auto-shift delay 20 frames; soft drop 1 cell/frame. Movement/rotation precede gravity.
- One next preview; no hold or hard drop. System 16 generates a repeating 1000-piece sequence from its saved seed; see linked reverse-engineered Sega Randomizer.
- Modern guideline Tetris instead uses shuffled 7-bags, SRS with wall kicks and both rotation directions, and hold (one swap per locked piece); route modern requests to that separate rules variant.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; independent wells, no modern garbage-attack rules specified

**camera:** fixed

## controls

**keyboard mouse:** Left/right shift; Down soft drop; Z/X/C each rotate counterclockwise

**gamepad:** D-pad shift/soft drop; three face buttons each rotate counterclockwise

**touch:** Left/right/down buttons and counterclockwise rotation button; no hard-drop gesture

**movement:** discrete tetromino translation and rotation on a grid

**ai:** No enemies; deterministic piece generator and gravity/lock state machine.

**world:** Bounded 10 × 20 cell well, full-row removal with rows above falling down.

## ui hud

- Score and high score
- Level
- Lines cleared
- Next-piece preview
- Playfield
- Credit/start and attract instructions
- Top-out and score-entry/results

## ui style

**layout:** A single tall black well in an ornate grey metallic frame stands near screen centre over a scenic landscape. SCORE, LINES and LEVEL stack immediately to its left in white with blue shadow; NEXT and a single preview piece sit over the well, while high-score/credit information belongs to attract/ranking displays.

**typography:** Small uppercase pixel capitals with blue offset shadows and narrow numeric columns; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF labels and numeric readouts
- #4040FF label drop shadows
- #A8A898 metallic well-frame highlights
- #505050 frame recesses
- #000000 well and preview backing

**screens:**

- Title/attract: large coloured title over scenic imagery, credit prompts and stacking demonstration.
- Start: clean empty framed well with NEXT preview and starting counters.
- Level transition: continued play, updated LEVEL and changing scenic backdrop rather than a modern mission card.
- Top-out: GAME OVER covers the filled well.
- High-score entry/ranking: ranked score list with letter entry over scenic background; no hold queue, modern combo panel or native pause.

**notes:** This reference is Sega System 16, not Atari or modern guideline presentation; frame/colour estimates come from the arcade screenshot. Do not copy the Tetris title, exact frame textures, scenic backgrounds, block artwork or music.

ui sources: https://www.tetris.wiki/Tetris_%28Sega%29, https://gamesdb.launchbox-app.com/games/images/115048-tetris-sega-system-16, https://www.oldgames.sk/en/game/tetris-sega/screenshots/genesis

## juice

- Move/rotate: block snaps to discrete positions with short electronic ticks.
- Lock: piece becomes part of the stack with a percussive landing cue.
- Line clear: completed rows flash/disappear, upper blocks drop and a brighter clearing sound punctuates the music.
- Four-line clear: a more emphatic clear phrase and a larger score increment reward the simultaneous removal.
- Perfect clear: the emptied black well is the visual reward and the score receives the documented multiplier; no invented modern badge.
- Level rise: LEVEL increments and gravity changes; landscape changes mark progression.
- Top-out: piece motion stops, GAME OVER appears and the music changes to the end sequence.

**look feel:** Readable colored blocks, exact input rhythm, calm stacking punctuated by rapid high-gravity decisions.

**session length:** unknown; endless until top-out, skill dependent

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs entry, falling, lock, line clear and top-out; advances levels after 4 lines or timer expiry; caps score at 999,999 while play continues.
- **name:** GameState; **role:** Publishes phase, credits and high score; keeps both wells’ presentation synchronized without sharing their gameplay state.
- **name:** PlayerState; **role:** Owns each seat’s score, level, cleared lines, well cells, active/next piece, generator seed and level timer.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Buffers left/right shifts, soft drop and 3 equivalent counterclockwise rotation buttons for each independent well.

### actors

- **name:** MeshActor; **role:** Draws well borders and occupied/active tetromino cells; integer-grid state determines block positions and visibility.
- **name:** CameraActor; **role:** Frames up to 2 independent 10-by-20 wells and their next-piece previews in a fixed front view.

### components

- **name:** audioComponent; **on:** CameraActor; **role:** Plays shift, rotation, lock, line-clear, level-up and top-out cues for the appropriate seat.
- **name:** worldWidget; **on:** Well-border MeshActor; **role:** Displays the next-piece preview beside its associated well.

### custom

- **what:** Implements the 10-by-20 occupancy grid, Sega rotation masks and blocked-spawn detection.; **capability:** grid-wrapping-movement
- **what:** Produces the seeded repeating thousand-piece sequence and next preview.; **capability:** configurable-content-tables
- **what:** Coordinates frame-based gravity, step-reset locking, entry, line-clear delays and level timers.; **capability:** round-phase-orchestration
- **what:** Routes modern requests to a separate guideline mode with SRS, seven-bags and hold.; **capability:** round-phase-orchestration

**hud:** Each playfield/preview reads PlayerState.well/PlayerState.activePiece/PlayerState.nextPiece; score/level/lines read PlayerState.score/PlayerState.level/PlayerState.lines; high score reads GameState.highScore; credits/start/instructions/top-out/results/name-entry read GameState.credits/GameState.phase and PlayerState.toppedOut.

**level:** src/level.json places 1 fixed front CameraActor and 1 well-border MeshActor per enabled seat, up to 2; each border encloses 10 columns by 20 rows; occupied-cell visuals spawn/reuse at runtime.

**multiplayer needs:** none for a solo well; keep independent board/input/score state for two local players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Tetris (Sega, 1988) names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 1

**why:** Abstract cell occupancy dominates; captured depth and animated characters provide little gameplay benefit.

**adaptation:** Place a front-facing block well in a captured workshop; render original blocks on a strict grid with unobstructed camera.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- MeshActor
- CameraActor
- audioComponent
- worldWidget

### missing

- Implements the 10-by-20 occupancy grid, Sega rotation masks and blocked-spawn detection.
- Produces the seeded repeating thousand-piece sequence and next preview.
- Coordinates frame-based gravity, step-reset locking, entry, line-clear delays and level timers.
- Routes modern requests to a separate guideline mode with SRS, seven-bags and hold.

## capabilities missing

- configurable-content-tables
- grid-wrapping-movement
- procedural-level-assembly
- round-phase-orchestration

**id:** tetris-sega-1988

## aliases

- tetris
- tétris
- sega tetris
- tetris arcade
- falling blocks
- juego de bloques
- jogo de blocos

**category:** arcade

**platform:** Arcade cabinet; Sega System 16 original (1988), normal difficulty specified below; not Atari/Tengen or 1999 Sega Tetris

## popularity

**evidence:** Game Machine's 1989 Japan annual table-video/software chart ranked Sega Tetris first with 4,974 evaluation points (published 1990-01-15, p.26); chart points, not cabinets or revenue. Added for puzzle coverage.

**source:** https://onitama.tv/gamemachine/pdf/19900115p.pdf

**as of:** 2026-10

## routing

### genres

- puzzle
- falling-block

### keywords

- tetromino
- line clear
- rotation
- stack
- 7-bag
- SRS
- hold

