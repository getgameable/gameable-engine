# Donkey Kong

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Climb a construction site while jumping barrels and removing the gorilla’s supports.

**core loop:** Time jumps and ladder climbs around barrels, fire enemies and moving lifts.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** platformer-2d-in-3d

**template fit notes:** Candidate family, not built: supplies planar movement, jumping, platforms and hazard deaths. Add ladders, four board types, barrel logic, rivet removal, hammer restrictions and US/Japan board schedules.

## rules

**objective:** Reach rescue platform on first three board types; remove all 8 rivets on final board.

**lose conditions:** Enemy contact, long falls or bonus timer reaching zero costs life; exhausted reserve ends run. Level 22 timer overflow is original kill screen.

**scoring:** Jump 1 obstacle 100, 2 at once 300, 3+ actually 500 although popup says 800. Rivet 100. Items 300/500/800 at levels 1/2/3+. Brown barrel hammer kill generally 300; other hammer targets 300/500/800. Remaining bonus awarded on completion. Default one extra life at 7,000; configurable.

**round structure:** 1981 US arcade: B=barrels, C=conveyors, E=elevators, R=rivets. Levels: 1 B,R; 2 B,E,R; 3 B,C,E,R; 4 B,C,B,E,R; 5+ B,C,B,E,B,R. Japan cycles four board types each level.

### key mechanics

- Four board types are 25m sloped girders/barrels, 50m conveyors with cement pans, 75m lifts with bouncing springs, and 100m rivets with fire enemies.
- Ladders require alignment; broken ladders cannot be climbed through. Jump has fixed arc; falling beyond safe height kills.
- Temporary hammer destroys eligible hazards but prevents jumping or climbing; never treat it as permanent invulnerability.
- Barrels may descend ladders; fire enemies navigate platforms/ladders. Exact ROM-revision hazard timings unknown.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** side

## controls

**keyboard mouse:** Arrows run/climb; Space jump

**gamepad:** D-pad run/climb; south button jump

**touch:** Four-way pad and jump button

**movement:** run/jump/climb with constrained platform planes

**ai:** Barrel spawning and ladder decisions; roaming fire enemies; periodic lift/spring paths.

**world:** Single-screen stacked construction platforms with four distinct layouts.

## ui hud

- 1UP/2UP score
- High score
- Reserve lives
- Level indicator
- Decreasing BONUS counter
- Point popups
- Stage-clear/rescue intermission
- High-score name entry
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** 1UP and 2UP scores flank HIGH SCORE across the top black strip. Small reserve figures sit upper-left below it; L= level and a cyan-outlined BONUS box sit upper-right above the girders, with white point awards appearing near jumps and pickups.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF scores and point awards
- #FF0000 score headings and BONUS label
- #00FFFF bonus-box outline and level text
- #FFFF00 bonus digits
- #000000 HUD background

**screens:**

- Title/attract: large block title, credit text and gameplay demonstration.
- Stage introduction: HOW HIGH CAN YOU GET? above a stack of gorilla sprites and height labels.
- Stage clear/rescue: remaining bonus is awarded; rivet board ends with collapsing supports and a short reunion scene.
- Game over: GAME OVER overlays the board before the ranking screen.
- High-score entry: black screen with ranked names and scores and letter-selection instructions; no native pause or continue.

**notes:** The visible dwindling bonus box and height interlude turn a construction site into a timed climb; palette estimates refer to the arcade display. Replace the gorilla/plumber silhouettes, rescue art, logo, board geometry and melodies with original work.

ui sources: https://people.cs.nott.ac.uk/pszmdf/g54gam/g54gam_lecture02.pdf, https://gamefaqs.gamespot.com/arcade/584001-donkey-kong/faqs/74551/points, https://flick-fun.com/ac-donkey-kong/

## juice

- Jump: quick springy note and fixed arc; clearing a hazard produces a small white point label.
- Pickup: handbag/umbrella-type object vanishes, points appear at its position and a short cue plays.
- Hammer: looping hammer theme replaces normal music while the oversized hammer alternates up/down.
- Hammer hit: enemy bursts into fragments with a smack and a point award.
- Death: character tumbles or spins to a fallen pose; descending failure phrase interrupts action.
- Board clear: gameplay stops and the bonus transfers into the score with a completion phrase.
- Rivets removed: final support loss makes the upper platform collapse and the antagonist fall before the reunion jingle.

**look feel:** Sparse construction geometry, deliberate jumps, rhythmic barrels and escalating hazards.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs board start, rescue, rivet clear, death and intermission; sequences the US boards, awards the 7,000-point extra life and applies the level-22 timer limitation.
- **name:** GameState; **role:** Publishes phase, level, board type, remaining bonus, rivets remaining, high score and credits.
- **name:** PlayerState; **role:** Keeps each alternating seat’s score, reserve lives, hammer status and extra-life eligibility.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Maps left/right movement, aligned ladder climbing and jump input; suppresses jump/climb while the hammer is active.
- **name:** CharacterActor; **derive:** defineActor; **role:** Provides the climber and fire-enemy bodies, ladder alignment, fixed-arc jumping and hit/death animation states.
- **name:** AIController; **derive:** defineAIController; **role:** Chooses fire-enemy platform/ladder routes and barrel ladder descents under the board’s hazard schedule.

### actors

- **name:** PlayerStart; **role:** Marks the climber’s restart position on the active board.
- **name:** BlockingVolume; **role:** Supplies ground, stage edges and sloped-girder collision for each board.
- **name:** MovingPlatform; **role:** Moves the 75m lifts along their authored routes and transports supported riders.
- **name:** Pickup; **role:** Reports collection of hammers, level-valued bonus items and the rivet board’s 8 removable rivets.
- **name:** Spawner; **role:** Creates barrels, cement pans, springs and fire enemies according to the active board’s timing table.
- **name:** TriggerBox; **role:** Marks aligned ladder regions and the rescue platform on non-rivet boards.
- **name:** MeshActor; **role:** Draws girders, ladders and hazards; ladder art leaves traversal decisions to the alignment controller.
- **name:** CameraActor; **role:** Shows the full active board side-on, including its rescue platform or all 8 rivets.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** carryRiders; **on:** MovingPlatform; **role:** Carries the climber on the 75m lifts and reports support changes to the fall-height check.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays jump, barrel, hammer, bonus countdown, rescue and death cues for the active board.
- **name:** worldWidget; **on:** Player CharacterActor; **role:** Displays jump, hammer-kill and collected-item score awards near the climber.

### custom

- **what:** Implements fixed-arc jumps, ladder alignment and board-specific platform traversal.; **capability:** specialized-traversal
- **what:** Provides regional board sequences, bonus countdowns and hazard schedules.; **capability:** configurable-content-tables
- **what:** Controls temporary hammer attacks, traversal restrictions and lethal fall-height checks.; **capability:** item-interaction-states

**hud:** Scores/lives read PlayerState.score/PlayerState.lives; high score/credits read GameState.highScore/GameState.credits; level/BONUS read GameState.level/GameState.bonus; point popups read GameState.lastAward; rescue/start/instructions/game-over/name-entry screens read GameState.phase.

**level:** src/level.json places 1 PlayerStart and 1 side CameraActor per board, 1 rescue TriggerBox on each non-rivet board or 8 rivet Pickups on the final board; girder/ladder meshes, BlockingVolumes, ladder TriggerBoxes, lifts, other Pickups and hazard Spawner counts are board-specific and unspecified. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Donkey Kong names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 4

**why:** Scanned construction scenery supports physical platforms and animated climbers; exact silhouettes need clear collision.

**adaptation:** Build original scaffold paths in a captured industrial site with side camera and separate precise collision geometry.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- BlockingVolume
- MovingPlatform
- Pickup
- Spawner
- TriggerBox
- MeshActor
- CameraActor
- carryRiders
- audioComponent
- worldWidget
- characterMovement

### missing

- Implements fixed-arc jumps, ladder alignment and board-specific platform traversal.
- Provides regional board sequences, bonus countdowns and hazard schedules.
- Controls temporary hammer attacks, traversal restrictions and lethal fall-height checks.

## capabilities missing

- configurable-content-tables
- item-interaction-states
- objective-scoring
- specialized-traversal

**id:** donkey-kong

## aliases

- donkey kong arcade
- dk
- jumpman
- donkeykong
- barrel jumping game

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 132,000 arcade units in historical best-selling list (1982 cutoff in highest-grossing table).

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- platformer

### keywords

- barrels
- ladders
- hammer
- rivets
- single screen

