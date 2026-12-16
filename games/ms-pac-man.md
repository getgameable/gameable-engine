# Ms. Pac-Man

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A four-maze dot chase adds roaming fruit and less predictable ghost openings.

**core loop:** Clear routes while grouping ghosts; divert to intercept fruit without being trapped.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** maze-chase

**template fit notes:** Candidate family, not built: supplies grid maze, collectibles, pursuers and power-state reversal. Add this title’s exact maze sequence, ghost targeting/mode tables, tunnel behavior and fruit rules.

## rules

**objective:** Consume every dot and energizer in current maze.

**lose conditions:** Non-frightened ghost contact costs a life; no reserves ends game. Very high-level behavior is ROM dependent, not a designed ending.

**scoring:** Dots 10; energizers 50; ghost chain 200/400/800/1,600 per energizer. Fruit levels 1–7: cherry 100, strawberry 200, peach 500, pretzel 700, apple 1,000, pear 2,000, banana 5,000; level 8+ chooses random fruit. Typical one extra life at 10,000; settings vary.

**round structure:** 1982 unmodified arcade: maze A levels 1–2, B 3–5, C 6–9, D 10–13; then alternate C/D each four levels. Two fruit per board.

### key mechanics

- Fruit enters a tunnel, follows a moving path, exits; triggers after 64 and 176 dots eaten.
- Red/pink move randomly during the opening mode; blue/orange initially target corners. Thereafter pursuit replaces the original repeated scatter breaks, with occasional direction reversals.
- Pursuit targeting follows red/player, pink/ahead, blue/vector and orange/near-distance logic; exact Ms. Pac-Man opening-mode durations and speed tables unknown in this card.
- Maze A/B/D have two tunnel pairs; C has one. No original Pac-Man upward-forbidden paths; tunnel slowdown ceases after round 3.
- Energizers reverse ghosts and temporarily permit captures; vulnerability shrinks with levels and eventually disappears.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** top-down

## controls

**keyboard mouse:** Arrow keys buffered turns

**gamepad:** D-pad four-way turns

**touch:** Four-way swipe or virtual D-pad

**movement:** grid-locked continuous travel

**ai:** Opening randomness plus differentiated pursuit; never substitute identical direct chasing for all four.

**world:** Four distinct full-screen mazes with central ghost house and side tunnels.

## ui hud

- Both players scores
- High score
- Reserve lives
- Fruit history
- Ready
- Ghost/fruit points popup
- Three narrative intermissions
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** 1UP, HIGH SCORE and conditional 2UP sit above the full maze on black. Reserve face icons sit below left and collected fruit history below right; READY! and GAME OVER appear just below the centre pen.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF score labels and digits
- #FFFF00 ready message and reserve faces
- #00FFFF ghost award numerals
- #FF0000 game-over text
- #000000 HUD backing

**screens:**

- Attract: character introductions, title artwork, points explanation and demo play on black.
- Ready: yellow READY! in the maze, with a short opening tune.
- Maze clear: walls flash before the next maze/palette.
- Intermissions: three named acts use small animated scenes about meeting, chasing and a baby delivery.
- Game over: centred message in the maze, then attract; no native pause or initials-entry screen.

**notes:** The same spare score frame surrounds changing pastel mazes, roaming fruit and theatrical intermission acts; colours are approximate. Do not reproduce the bow-wearing character, ghosts, exact mazes, title art or music.

ui sources: https://strategywiki.org/wiki/Ms._Pac-Man, https://cse.sustech.edu.cn/faculty/~liujl/publications/pac-man-conquers-academia.pdf

## juice

- Pellet: dot disappears to a clipped repeated munch, and score rises in the top strip.
- Power pellet: blue frightened pursuers and a changed sound bed instantly reverse the chase.
- Ghost eaten: brief stop, point numeral replaces the body and returning eyes detach with a high electronic cue.
- Fruit pickup: bouncing fruit becomes a small score label with a collection chirp.
- Power expiry: frightened enemies flash between light and dark colours before restoring normal bodies.
- Death: the character spins through a comic collapse while the movement sounds give way to a falling phrase.
- Clear: maze flashes, play pauses, then either a new ready cue or an act-title intermission begins.

**look feel:** Pastel solid-wall mazes, brisk motion, bouncing fruit and short comic breaks.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs maze start, death, clear and 3 intermissions; selects A/B/C/D layouts, triggers 2 fruit visits and awards the configurable 10,000-point extra life.
- **name:** GameState; **role:** Publishes phase, level, maze index, dots remaining, fruit path/history, ghost mode, high score and credits.
- **name:** PlayerState; **role:** Keeps each seat’s score, lives, extra-life eligibility and energizer capture chain between alternating turns.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Buffers four-way turns from keys, D-pad or swipe for the next legal maze junction.
- **name:** CharacterActor; **derive:** defineActor; **role:** Provides the player and 4 ghosts with tile positions, facing and capture/death animations.
- **name:** AIController; **derive:** defineAIController; **role:** Chooses each ghost’s legal turns using opening randomness, later pursuit, energizer reversal and returning-eyes states.

### actors

- **name:** PlayerStart; **role:** Marks the player restart tile in the selected maze.
- **name:** Pickup; **role:** Reports ten-point dots, fifty-point energizers and moving-fruit collection to scoring and frightened-state handling.
- **name:** BlockingVolume; **role:** Provides the active A/B/C/D maze’s fixed wall collision.
- **name:** TriggerBox; **role:** Marks tunnel mouths: 4 in A/B/D and 2 in C, with slowdown disabled after round 3.
- **name:** TargetPoint; **role:** Marks house access and the moving fruit’s authored entry, travel and exit route.
- **name:** CameraActor; **role:** Frames the whole selected maze overhead, including its tunnel mouths and fruit route.

### components

- **name:** gridMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and grounded NPC/enemy walkers tile by tile with collision: 'Pawn'; reserve occupied/destination tiles and bump on blocked steps. See docs/recipes/move-on-a-grid.md. Custom arcade input keeps travel continuous and buffers junction turns; custom rules handle reversals, tunnel wrapping and capture instead of treating Pawn blocking as damage.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays dot chomps, fruit motion/collection, frightened, capture, death and intermission cues.
- **name:** worldWidget; **on:** Ghost CharacterActor; **role:** Displays the ghost-capture award at its capture position.

### custom

- **what:** Selects the four maze layouts and drives the two fruit visits along maze-specific paths.; **capability:** configurable-content-tables
- **what:** Provides opening ghost modes, pursuit/reversal policy and level-dependent vulnerability tables.; **capability:** agent-behavior
- **what:** Use gridMovement for tile travel; customize continuous input, buffered junction turns, speed changes, reversals and tunnel wrapping.; **capability:** grid-wrapping-movement

**hud:** Both scores/lives read PlayerState.score/PlayerState.lives; high score/credits read GameState.highScore/GameState.credits; fruit history reads GameState.fruitHistory; READY, 3 intermissions, instructions/start/game-over screens read GameState.phase/GameState.intermission; capture/fruit popups read GameState.lastAward.

**level:** src/level.json places 1 PlayerStart, 1 overhead CameraActor and 4 energizer Pickups per maze; A/B/D place 4 tunnel TriggerBoxes, C places 2; dot Pickup, wall BlockingVolume and house/fruit TargetPoint counts are unspecified per authored layout; moving fruit spawns at runtime. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Ms. Pac-Man names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 4

**why:** Scanned hedge courtyards support chase and animated characters; full-route visibility matters.

**adaptation:** Use four original garden layouts with overhead camera and high-contrast wandering pickups.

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

- Selects the four maze layouts and drives the two fruit visits along maze-specific paths.
- Provides opening ghost modes, pursuit/reversal policy and level-dependent vulnerability tables.
- Implements buffered grid turns and maze-specific tunnel transfers.

## capabilities missing

- agent-behavior
- configurable-content-tables
- grid-wrapping-movement

**id:** ms-pac-man

## aliases

- ms pacman
- mspacman
- miss pac man
- mrs pacman
- ms pac man
- señora pacman

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 125,000 cabinets in historical best-selling list; highest-grossing table cutoff 1988.

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- maze
- chase

### keywords

- moving fruit
- ghosts
- pellets
- four mazes
- power pellet

