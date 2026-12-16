# Centipede

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A trackball shooter breaks a descending segmented creature through a mushroom field.

**core loop:** Strafe within the bottom zone, carve firing lanes and shoot heads while dodging spiders.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** shmup

**template fit notes:** Candidate family, not built: supplies planar movement, projectiles, enemy spawning and score/lives. Add the title-specific movement, enemy schedules and state machines described here; existing top-down is only a shooter script, not a faithful arcade ruleset.

## rules

**objective:** Destroy all centipede segments and spawned heads to advance.

**lose conditions:** Contact with enemy costs shooter; no shooters ends run; reaching bottom alone is not immediate game over.

**scoring:** Body 10, head 100; flea 200; spider 300/600/900 by distance; scorpion 1,000; normal mushroom destruction 1. Death repairs damaged/poisoned mushrooms for 5 each regenerated. Bonus shooter every 12,000 in common default; 10/12/15/20k settings exist. Poisoned mushroom destruction award unknown: sources conflict.

**round structure:** 1981 arcade: normally 12 segments initially; subsequent waves shorten main chain by one and add detached heads until all heads, then repeat. Operator/variant can use 10-segment start.

### key mechanics

- Trackball moves shooter freely within bottom rectangular zone; fire upward only.
- Head hits wall or mushroom: drop a row and reverse. Shooting body creates mushroom and a new independent head behind break; killed head promotes next segment.
- Mushrooms take 4 shots; centipede segments one. Flea needs 2 shots and speeds after first hit; drops mushrooms when bottom field is sparse.
- Scorpion poisons mushrooms; contact makes centipede dive to player zone. Spider zigzags through lower field and eats mushrooms.
- Centipede reaching bottom stays in player zone and generates more side-entry heads until cleared.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** top-down

## controls

**keyboard mouse:** Mouse moves shooter in bottom zone; left button fire; arrows alternative

**gamepad:** Analog stick move; south/trigger fire

**touch:** Drag relative shooter movement within bottom zone; hold fire button

**movement:** free planar motion in restricted rectangle

**ai:** Obstacle-reactive segmented movement with splitting; mushroom-spawning fleas, roaming spider, poisoning scorpion.

**world:** Portrait mushroom grid with lower player movement zone.

## ui hud

- Player scores
- High score
- Reserve shooters
- Credit count
- Spider score popup
- High-score initials
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** Scores and a smaller high-score readout occupy the black margin at the top of the tall mushroom field; reserve blaster symbols sit near the active score. Only spider-kill numerals briefly enter the playfield; the moving blaster has no health panel.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF score numerals
- #FF0000 ranking text and first-wave life accents
- #00FF00 reserve/blaster accents in green phases
- #000000 HUD background

**screens:**

- Attract/instructions: large title, enemy-point examples and moving demonstration.
- Wave change: mushroom/enemy palette changes within the same field rather than a separate clear screen.
- Death/restart: damaged mushrooms restore before the replacement blaster.
- Game over/high scores: game-over text, then ranked initials and scores on black; qualified players enter initials. No native pause.

**notes:** The HUD is tiny beside a colour-cycling garden; these are approximate representative colours, not a fixed all-wave palette. Do not copy title artwork, insect sprites, exact sound effects or cabinet illustrations.

ui sources: https://strategywiki.org/wiki/Centipede/Gameplay, https://gamefaqs.gamespot.com/gbc/575335-centipede/reviews/179415, https://electronicsandbooks.com/edt/manual/Magazine/R/Retro%20Gamer%20UK/21.pdf

## juice

- Fire: repeated tiny vertical shots make a rapid electronic firing rhythm.
- Mushroom hit: mushroom visibly loses chunks; its final hit removes it with a short pop.
- Segment kill: segment pops into a mushroom, splitting the remaining creature into separately moving heads.
- Spider kill: 300/600/900 appears where it was, with an emphatic electronic burst.
- Flea/scorpion: falling whine or wavering insect cue announces the new threat.
- Death: blaster explodes, then damaged mushrooms refill one by one with popping sounds.
- New wave: whole garden changes colours and another centipede enters to the characteristic stepping sound.

**look feel:** Color-changing mushroom garden and insect sounds, precision trackball movement under increasing pressure.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs waves and shooter loss; repairs mushrooms on death, advances after every head is destroyed and grants configurable bonus shooters, commonly every 12,000 points.
- **name:** GameState; **role:** Publishes phase, wave composition, remaining heads/segments, mushroom damage/poison state, high score and credits.
- **name:** PlayerState; **role:** Keeps each seat’s score, reserve shooters and progress toward the selected bonus-shooter threshold.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Converts relative pointer/trackball input into bounded shooter motion and routes fire upward.
- **name:** FlyingPawn; **derive:** defineActor; **role:** Presents the shooter within the lower rectangular zone and handles hit/destruction animation.
- **name:** AIController; **derive:** defineAIController; **role:** Drives centipede turns/dives, flea drops, spider zigzags/mushroom eating and scorpion poison runs.

### actors

- **name:** PlayerStart; **role:** Marks shooter respawn inside the lower movement rectangle.
- **name:** Spawner; **role:** Creates the initial 12-segment chain and later heads, fleas, spiders and scorpions under wave control.
- **name:** Projectile; **role:** Travels upward and reports mushroom, segment and auxiliary-enemy hits to their damage counters.
- **name:** MeshActor; **role:** Draws mushroom damage/poison variants and centipede bodies at custom grid positions.
- **name:** TriggerBox; **role:** Defines the shooter rectangle and the bottom region used for dives and side-entry heads.
- **name:** CameraActor; **role:** Frames the complete mushroom field and lower shooter zone from overhead.

### components

- **name:** audioComponent; **on:** CameraActor; **role:** Plays firing, mushroom damage, segment breaks and distinct flea, spider and scorpion cues.
- **name:** worldWidget; **on:** Player FlyingPawn; **role:** Displays the 300/600/900 spider award beside the shooter when a spider is destroyed.

### custom

- **what:** Converts relative trackball motion into clamped planar shooter movement.; **capability:** timing-input-minigames
- **what:** Maintains mushroom damage/poison cells and centipede chain splitting, head promotion and obstacle turns.; **capability:** mutable-world-collision
- **what:** Provides poison-dive transitions, bottom side entries and wave composition tables.; **capability:** agent-behavior

**hud:** Scores/shooter icons read PlayerState.score/PlayerState.shooters; high score/credits read GameState.highScore/GameState.credits; spider popup reads GameState.lastSpiderAward; instructions/start/game-over/results/initials screens read GameState.phase.

**level:** src/level.json places 1 fixed CameraActor, 1 PlayerStart, 1 lower-zone TriggerBox and 1 enemy Spawner; initial mushroom MeshActor count is unspecified; a 12-segment chain normally spawns at runtime, with the 10-segment operator variant retained.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Centipede names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 3

**why:** Garden captures fit insect scale, but mushrooms and paths need uncluttered overhead contrast.

**adaptation:** Use a scanned garden bed with original 3D pests and explicit mushroom collision grid; fixed overhead camera.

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
- TriggerBox
- CameraActor
- audioComponent
- worldWidget

### missing

- Converts relative trackball motion into clamped planar shooter movement.
- Maintains mushroom damage/poison cells and centipede chain splitting, head promotion and obstacle turns.
- Provides poison-dive transitions, bottom side entries and wave composition tables.

## capabilities missing

- agent-behavior
- configurable-content-tables
- grid-wrapping-movement
- mutable-world-collision
- networked-grab-constraints
- timing-input-minigames

**id:** centipede

## aliases

- centipede arcade
- ciempiés
- centopeia
- bug shooter

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 55,988 cabinets in historical best-selling arcade list.

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- shooter
- shmup

### keywords

- trackball
- mushrooms
- segments
- spider
- insects

