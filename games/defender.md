# Defender

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A fast ship patrols a wrapping planet while rescuing people from abductors.

**core loop:** Read radar, thrust toward a kidnapping, shoot abductor, catch the falling person and return them.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** shmup

**template fit notes:** Candidate family, not built: supplies planar movement, projectiles, enemy spawning and score/lives. Add the title-specific movement, enemy schedules and state machines described here; existing top-down is only a shooter script, not a faithful arcade ruleset.

## rules

**objective:** Clear enemy waves while preserving 10 humanoids.

**lose conditions:** Enemy/projectile collision costs ship; exhausted stock ends run. Losing every human destroys planet and converts remaining landers into mutants, rather than instantly ending game.

**scoring:** Lander/mutant/swarmer 150; baiter 200; bomber 250; pod 1,000. Catch human 500 and return to ground another 500. End-wave survivor bonus scales 100 per human per wave to cap 500 per human. Default extra ship AND bomb every 10,000.

**round structure:** 1981 arcade: endlessly increasing waves, with restored planet/humans on five-wave cycle; exact enemy-count sequence unknown. Start with 3 smart bombs; lives operator configurable.

### key mechanics

- Up/down stick controls altitude; separate thrust and reverse controls preserve the unusual acceleration/turning feel.
- Landers lift people to upper boundary to become pursuing mutants; shooting an abductor releases a falling human; catch and lower them safely.
- Bombers leave mines; destroyed pods release swarmers; baiters arrive if a wave takes too long.
- Smart bomb spends one stock to clear visible enemies; hyperspace randomly relocates with danger.
- World wraps horizontally; scanner shows enemies, humans and current camera window beyond visible play area.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** side

## controls

**keyboard mouse:** Up/down altitude; D thrust; A reverse; Space fire; B smart bomb; H hyperspace

**gamepad:** Stick up/down; trigger thrust; bumper reverse; face buttons fire/bomb/hyperspace

**touch:** Vertical stick plus five buttons; poor fit for rapid radar-driven button coordination

**movement:** flying with thrust/reverse and horizontal scrolling

**ai:** Landers abduct; mutants/swarmers pursue; bombers lay mines; pods split; baiters hurry player.

**world:** Long horizontal wrapping landscape, ground humans and bounded altitude.

## ui hud

- Both scores
- High score
- Lives
- Smart bomb stock
- Full-world radar with view brackets
- Wave number and survivor bonus
- High-score initials
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** A dedicated black instrument strip spans the top: numeric score and tiny reserve-ship/bomb symbols flank a wide central radar. The radar compresses the complete wrapping world into coloured dots and a view-window marker; the large combat view begins below a thin divider.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF score and reserve-ship marks
- #00FFFF radar frame and instrument accents
- #FF0000 smart-bomb/enemy indicator accents
- #FFFF00 radar contacts and messages
- #000000 instrument-strip backing

**screens:**

- Attract/instructions: bright title and control demonstration, then demo flight and rankings.
- Wave start/end: centred attack-wave and survivor-bonus text over the dark scrolling world.
- Game over: bold centred message while the score remains in the instrument strip.
- High-score entry: ranked initials and score columns on black; arcade has no pause.

**notes:** The miniature radar competing with a wide fast-scrolling action view is the defining interface; colours vary across flashing frames and are approximate. Replace title graphics, alien designs, terrain traces and distinctive sound recordings.

ui sources: https://www.mobygames.com/game/140/defender/, https://strategywiki.org/wiki/Defender/Walkthrough, https://www.space.com/entertainment/space-games/defender-at-45-how-an-icon-of-space-gaming-is-in-danger-of-being-lost-to-history

## juice

- Laser: very long bright horizontal streak and a harsh electronic zap make firing immediately readable.
- Alien kill: enemy breaks into multicoloured particle flecks with an abrasive burst.
- Abduction: a rising captive and urgent humanoid cry draw attention away from ordinary targets.
- Rescue: ship catches a falling humanoid, then receives a bright cue/score award when returning it to the ground.
- Smart bomb: screen-wide flash and simultaneous enemy bursts with a loud synthesized blast.
- Death: player ship erupts into a large radial spray before the next ship appears.
- Planet lost: terrain disappears in an explosive transition and remaining landers become aggressive mutants.
- Wave complete: attack-wave/survivor-bonus text appears with electronic completion sounds.

**look feel:** Fast fluorescent combat and rescue cries; radar attention competes with immediate survival.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs waves, ship loss and planet destruction/restoration; starts with 10 humans and 3 bombs; awards extra ships/bombs every 10,000 and survivor bonuses.
- **name:** GameState; **role:** Publishes phase, wave, planet status, surviving humans, scanner entities, survivor award, high score and credits.
- **name:** PlayerState; **role:** Keeps each seat’s score, reserve ships, smart bombs and next extra-stock threshold.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Routes altitude, thrust, reverse, fire, smart-bomb and hyperspace inputs to the ship and rescue systems.
- **name:** FlyingPawn; **derive:** defineActor; **role:** Presents the ship’s velocity, facing, carried human and destruction state in the horizontally wrapped world.
- **name:** AIController; **derive:** defineAIController; **role:** Drives lander abductions, mutant pursuit, bomber mines, pod swarmers and delayed baiters.

### actors

- **name:** PlayerStart; **role:** Marks the ship restart anchor in the wrapped landscape.
- **name:** Spawner; **role:** Creates enemy waves and 10 humans; restores human stock on the 5-wave planet cycle.
- **name:** Projectile; **role:** Carries ship/enemy shots and reports seam-aware hits to damage and rescue handling.
- **name:** TargetPoint; **role:** Marks ground return locations and upper abduction destinations for humans and landers.
- **name:** MeshActor; **role:** Draws terrain, humans and enemies; rescue state controls falling/carrying, and planet state controls terrain visibility.
- **name:** CameraActor; **role:** Follows the ship horizontally while preserving altitude context and crossing the world seam smoothly.

### components

- **name:** audioComponent; **on:** CameraActor; **role:** Plays thrust, firing, rescue cries, abduction, smart-bomb and planet-destruction cues.
- **name:** worldWidget; **on:** Human MeshActor; **role:** Displays the 500-point catch or return award beside the rescued human.

### custom

- **what:** Implements horizontal world wrapping, scrolling camera coordinates and the full-world radar projection.; **capability:** grid-wrapping-movement
- **what:** Implements ship acceleration, reverse, altitude control and risky hyperspace relocation.; **capability:** vehicle-controllers
- **what:** Coordinates human abduction, falling/catching/returning, enemy spawning and the planet restoration cycle.; **capability:** item-interaction-states

**hud:** Scores/lives/bombs read PlayerState.score/PlayerState.ships/PlayerState.smartBombs; high score/credits read GameState.highScore/GameState.credits; radar reads GameState.scannerEntities/GameState.cameraWindow; wave/survivor bonus read GameState.wave/GameState.survivorAward; instructions/start/game-over/initials screens read GameState.phase.

**level:** src/level.json places 1 scrolling CameraActor, 1 PlayerStart and 2 Spawners for enemies/humans; ground/upper TargetPoint and terrain MeshActor counts depend on the authored landscape and are unspecified; 10 humans spawn initially.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Defender names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 2

**why:** Long looping flight fights a finite captured landscape and character scale.

**adaptation:** Use a captured industrial panorama repeated behind a clear planar drone-rescue lane; represent humans with original animated characters.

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
- TargetPoint
- MeshActor
- CameraActor
- audioComponent
- worldWidget

### missing

- Implements horizontal world wrapping, scrolling camera coordinates and the full-world radar projection.
- Implements ship acceleration, reverse, altitude control and risky hyperspace relocation.
- Coordinates human abduction, falling/catching/returning, enemy spawning and the planet restoration cycle.

## capabilities missing

- agent-behavior
- camera-control-modes
- grid-wrapping-movement
- item-interaction-states
- tactical-status-ui
- vehicle-controllers

**id:** defender

## aliases

- defender arcade
- williams defender
- side scrolling rescue shooter

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 70,000 units worldwide in historical best-selling list and Defender article.

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- shooter
- shmup

### keywords

- rescue
- radar
- smart bomb
- side scrolling
- abduction

