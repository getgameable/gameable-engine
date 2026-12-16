# Pac-Man

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Eat a maze of dots while four ghosts switch between pursuit and retreat.

**core loop:** Clear a corridor, anticipate intersections, use an energizer to escape or chain ghost captures.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** maze-chase

**template fit notes:** Candidate family, not built: supplies grid maze, collectibles, pursuers and power-state reversal. Add this title’s exact maze sequence, ghost targeting/mode tables, tunnel behavior and fruit rules.

## rules

**objective:** Eat all 240 dots and 4 energizers to advance.

**lose conditions:** Touch a non-frightened ghost to lose a life; exhausted lives end run. Original level 256 is corrupted and cannot be completed normally.

**scoring:** Dot 10; energizer 50; successive ghosts per energizer 200/400/800/1,600. Fruit by level: cherry 100 (1), strawberry 300 (2), orange 500 (3–4), apple 700 (5–6), melon 1,000 (7–8), flagship 2,000 (9–10), bell 3,000 (11–12), key 5,000 (13+). Typical one extra life at 10,000; configurable.

**round structure:** 1980 original, one repeating maze; speeds and frightened durations are level dependent. Level 1 scatter/chase seconds: 7/20/7/20/5/20/5/indefinite. Later schedules and speed tables: Dossier Appendix A.

### key mechanics

- Fruit appears at 70 and 170 dots eaten, lasts about 9–10 seconds.
- Ghosts choose legal next tile minimizing squared distance to target; no voluntary reversal; ties up, left, down, right. Scatter corners are red upper-right, pink upper-left, blue lower-right, orange lower-left.
- Chase: red targets player tile; pink targets 4 tiles ahead; blue doubles vector from red to a point 2 tiles ahead of player; orange chases at distance >=8 tiles, otherwise targets scatter corner. Up-facing lookahead bug also offsets left by 4/2 tiles for pink/blue.
- Scatter/chase changes and energizers force reversals; frightened expiry does not. Energizers pause mode timer; frightened turns are pseudorandom. Eyes return to house after capture.
- Side tunnel wraps; ghosts slow there. Four upper junctions restrict upward ghost turns outside frightened mode. Release counters, Cruise Elroy and per-level exact speeds must follow linked Dossier tables.
- Normal ghosts exiting the house head left; returning eyes ignore ordinary pursuit restrictions. Exact release/Elroy counters and all later-level schedules are specified in the linked Dossier, not fully transcribed here.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** top-down

## controls

**keyboard mouse:** Arrow keys buffered four-way turns

**gamepad:** D-pad four-way turns

**touch:** Four-way swipe or D-pad; buffer next turn

**movement:** grid-locked continuous travel

**ai:** Deterministic target-tile ghost AI with scatter, chase, frightened and returning-eyes states.

**world:** 28 by 36 tile screen; navigable maze, central ghost house, side warp tunnel.

## ui hud

- Current and second-player scores
- High score
- Reserve lives
- Fruit level-history icons
- Ready and death animation
- Fruit/ghost point popups
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** White scores occupy a black strip above the maze: 1UP left, HIGH SCORE centre, 2UP right when applicable. Reserve icons sit below the maze left, fruit history below right; READY! and GAME OVER occupy the corridor below the central pen.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF score digits and labels
- #FFFF00 READY text and reserve icons
- #00FFFF captured-ghost point text
- #FF0000 GAME OVER text
- #000000 HUD background

**screens:**

- Attract/instructions: black background, character introductions and point-value demonstration around a large title graphic.
- Start/ready: PLAYER ONE then yellow READY! inside the maze before control begins.
- Level clear/intermission: maze flashes pale, then resets; selected rounds insert small comic sprite scenes.
- Game over: red GAME OVER in the maze; scores remain above, then attract resumes. No initials-entry table or native pause.

**notes:** The uncluttered score strip, tiny reserve silhouettes and in-maze messages define the presentation; colours are approximate. Use original maze geometry, symbols, characters, branding and sound compositions rather than copied sprites, logo or audio.

ui sources: https://strategywiki.org/wiki/Pac-Man/Gameplay, https://www.gamedeveloper.com/design/the-pac-man-dossier

## juice

- Dot: pellet vanishes immediately with alternating short chomp notes; score advances without a floating label.
- Energizer: pursuers reverse and turn blue, accompanied by a different pulsing sound bed.
- Ghost capture: action briefly pauses, cyan 200/400/800/1600 replaces the captured body, a sharp cue plays and eyes return to the pen.
- Power ending: frightened bodies alternate blue and white as a visual expiry warning.
- Fruit: pickup disappears into a point label with a bright electronic chirp.
- Death: movement stops, the yellow body folds away through a shrinking animation with a descending electronic phrase.
- Maze complete: play pauses and maze walls flash before the next ready state.

**look feel:** Bright flat maze, constant chomps and siren, sudden reversal of predator and prey.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs ready, play, death and level-clear phases; clears at 244 collected Pickups; grants the configurable 10,000-point extra life; owns scatter/chase and frightened timers.
- **name:** GameState; **role:** Publishes phase, level, remaining dots, fruit visibility/history, ghost mode, high score and credits; retains maze progress for alternating seats.
- **name:** PlayerState; **role:** Owns each seat’s score, reserve lives, extra-life eligibility and 200/400/800/1,600 ghost-capture chain.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Buffers one four-way direction from keys, D-pad or swipe until the player reaches a legal turn.
- **name:** CharacterActor; **derive:** defineActor; **role:** Provides the player and 4 ghost bodies, facing, capture/death animations and tile positions for custom grid movement.
- **name:** AIController; **derive:** defineAIController; **role:** Possesses one ghost; requests its next legal tile and handles chase, scatter, frightened, returning-eyes and house-release states.

### actors

- **name:** PlayerStart; **role:** Marks the player’s restart tile below the ghost house.
- **name:** Pickup; **role:** Reports collection of 240 ten-point dots, 4 fifty-point energizers and timed fruit; energizers request frightened mode and reset the capture chain.
- **name:** BlockingVolume; **role:** Blocks maze walls while leaving corridors and tunnel entrances open to the tile movement system.
- **name:** TriggerBox; **role:** Marks the 2 side-tunnel mouths for wrap transfers and ghost slowdown.
- **name:** TargetPoint; **role:** Marks house entry/exit and 4 scatter corners for ghost targeting and return routes.
- **name:** CameraActor; **role:** Frames the complete maze from overhead so dots, ghosts and both tunnel mouths remain visible.

### components

- **name:** gridMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and grounded NPC/enemy walkers tile by tile with collision: 'Pawn'; reserve occupied/destination tiles and bump on blocked steps. See docs/recipes/move-on-a-grid.md. Custom arcade input keeps travel continuous and buffers junction turns; custom rules handle reversals, tunnel wrapping and capture instead of treating Pawn blocking as damage.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays dot chomps, the remaining-dot siren, frightened warning, fruit collection, ghost capture and player death cues.
- **name:** worldWidget; **on:** Ghost CharacterActor; **role:** Shows the captured ghost’s 200/400/800/1,600 point award at its capture position.

### custom

- **what:** Use gridMovement for tile travel; customize continuous input, buffered junction turns, speed changes, reversals and tunnel wrapping.; **capability:** grid-wrapping-movement
- **what:** Implements the four ghost target formulas, legal-turn selection, house release and Cruise Elroy behavior.; **capability:** navigation-job-ai
- **what:** Provides level-indexed movement speeds, frightened durations, mode schedules and fruit timing/value tables, including the level-256 limitation.; **capability:** configurable-content-tables

**hud:** Both scores read PlayerState.score; high score/credits read GameState.highScore/GameState.credits; reserve icons read PlayerState.lives; fruit history reads GameState.fruitHistory and GameState.level; READY/start/instructions/game-over screens read GameState.phase; death animation reads PlayerState.alive; fruit/ghost popups read GameState.lastAward.

**level:** src/level.json places 240 dot and 4 energizer Pickups, 1 PlayerStart, 2 tunnel TriggerBoxes, 4 scatter TargetPoints, 2 house entry/exit TargetPoints and 1 overhead CameraActor; maze BlockingVolume count is unspecified; fruit spawns at runtime. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Pac-Man names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 4

**why:** A navigable hedge maze and animated pursuers suit captured environments if overhead visibility is retained.

**adaptation:** Use a scanned garden with modular hedge collision and original collectible and pursuer designs; lock high overhead to expose the complete maze.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- Pickup
- BlockingVolume
- TriggerBox
- TargetPoint
- CameraActor
- audioComponent
- worldWidget
- gridMovement

### missing

- Implements tile-centered travel, buffered turns and side-tunnel transfers.
- Implements the four ghost target formulas, legal-turn selection, house release and Cruise Elroy behavior.
- Provides level-indexed movement speeds, frightened durations, mode schedules and fruit timing/value tables, including the level-256 limitation.

## capabilities missing

- agent-behavior
- configurable-content-tables
- grid-wrapping-movement
- navigation-job-ai

**id:** pac-man

## aliases

- pacman
- pac man
- puck man
- comecocos
- come come
- maze game like pacman

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 400,000 cabinets in the historical best-selling list; Arcade video game gives cutoff 1982.

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- maze
- chase

### keywords

- pellets
- ghosts
- power pellet
- maze
- scatter
- comecocos

