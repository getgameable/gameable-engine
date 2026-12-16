# Space Invaders

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A cannon shoots a descending formation of aliens through destructible shields.

**core loop:** Slide under columns, fire through cover, dodge bombs, finish the accelerating last invaders.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** shmup

**template fit notes:** Candidate family, not built: supplies planar movement, projectiles, enemy spawning and score/lives. Add the title-specific movement, enemy schedules and state machines described here; existing top-down is only a shooter script, not a faithful arcade ruleset.

## rules

**objective:** Clear each invasion formation for a high score.

**lose conditions:** Alien shot costs a cannon; no cannons ends play. Any invader reaching the ground ends the game regardless of reserves.

**scoring:** Bottom two rows: 10 each; middle two: 20; top row: 30. Saucer: 50–300, determined by shot count, not uniform randomness. Typical extra cannon at 1,500; operator settings vary.

**round structure:** 1978 original: 55 invaders, 5 rows of 11; clearing a formation starts another lower formation; endless increasing pressure.

### key mechanics

- Only one player shot may exist at a time; unlimited ammunition.
- Aliens march horizontally together, descend and reverse at a screen edge; surviving formation accelerates as aliens are removed.
- Four bunkers erode from both sides under player and alien fire; invaders can erase them.
- Saucer crosses above formation; exact shot-count award sequence unknown in this card.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** fixed

## controls

**keyboard mouse:** A/D or arrows slide; Space fire

**gamepad:** D-pad left/right; south button fire

**touch:** Left/right hold zones plus fire button

**movement:** horizontal constrained cannon

**ai:** Formation marching with descending steps; bottom aliens fire downward; saucer crosses horizontally.

**world:** Single bounded portrait playfield: cannon and shields below alien formation.

## ui hud

- 1UP/2UP scores
- High score
- Reserve cannon count/icons
- Credit count
- Saucer points popup
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** Original 1978 arcade scope: SCORE<1>, HI-SCORE and SCORE<2> headings align across the top, with four-digit scores immediately below. Reserve cannon count and tiny cannon icons sit bottom-left, CREDIT count bottom-right; the field remains black with no framed panels, and a destroyed saucer briefly displays its points at its former position.

**typography:** Rigid monospaced low-resolution arcade bitmap, uppercase and evenly spaced with no shadow or antialiasing; Google Font: Press Start 2P.

**palette:**

- #000000 screen background
- #FFFFFF original monochrome text and sprites
- #00FF00 lower-screen cellophane-overlay tint on common cabinets
- #FF0000 upper-screen overlay tint on common cabinets

**screens:**

- Attract/title: black field with the game name and score-advance table; tiny aliens and point values appear in a measured sequence.
- Credit/start: credit counter increases and a simple one-/two-player start prompt replaces attract content.
- Ready/player change: plain player identification text briefly precedes the active formation; alternating players use separate score fields.
- In play: top score headings and bottom lives/credits stay outside the main alien/shield region.
- Wave clear: new alien formation and replenished defenses start another wave, without a modern interstitial results panel.
- Game over: plain uppercase message within the black playfield; score remains visible before attract resumes.
- High score: centre top value updates when beaten; original release has no initials-entry table, shop or built-in pause menu.

**notes:** The original is monochrome; colored strips are cabinet overlays and tint whole screen regions rather than semantic widget colors. Preserve the sparse raster presentation with newly designed enemies, cannon, title, sounds and cabinet art rather than copying Taito assets.

ui sources: https://computerarcheology.com/Arcade/SpaceInvaders/Code.html, https://technologyuk.net/computing/computer-gaming/gaming-landmarks-1960-1985/space-invaders.shtml, https://alienryderflex.com/arcade_sounds.shtml

## juice

- Fire: one thin bright shot leaves the cannon with a descending electronic zap; no muzzle-flash cloud or camera shake.
- Invader hit: alien becomes a small spiky explosion sprite, disappears and increments score with a short crunchy electronic burst.
- March: two-frame alien poses step side to side to a repeating four-note low pulse; motion and pulse become faster as the formation thins.
- Shield hit: pixel chunks disappear permanently where either side's projectile strikes, making cover damage a direct visual record.
- Saucer: a bright object traverses the top with a wavering electronic tone; destroying it replaces it briefly with a numeric points award and hit sound.
- Cannon hit: cannon cycles an exploding flicker with a noisy blast, action pauses briefly, and a reserve is removed before replacement.
- Extra cannon: bonus-life tone and changed reserve display acknowledge the configured score threshold.
- Wave clear/invasion: last kill resolves into the next formation; aliens reaching the bottom or exhausted lives end play with plain game-over text.

**look feel:** Sparse luminous sprites over black, four-note march speeds up with danger.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs formation start, play, cannon loss and game over; restarts lower formations after 55 kills; awards the configurable extra cannon, typically at 1,500 points.
- **name:** GameState; **role:** Tracks phase, wave, living invaders, formation direction, invasion boundary, high score and credits for both alternating seats.
- **name:** PlayerState; **role:** Keeps each seat’s score, reserve cannons and current formation progress between alternating turns.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Maps left/right input to cannon sliding and fire input to the single-shot gate for the active seat.
- **name:** FlyingPawn; **derive:** defineActor; **role:** Represents the cannon on its horizontal rail; presents firing and destruction animations without free flight.
- **name:** AIController; **derive:** defineAIController; **role:** Directs the 55-alien formation, selects bottom-survivor shooters and schedules saucer crossings.

### actors

- **name:** PlayerStart; **role:** Marks the cannon’s restart position on the bottom rail.
- **name:** Spawner; **role:** Creates each 5-by-11 alien formation and replacement saucers under the formation scheduler.
- **name:** Projectile; **role:** Carries upward cannon shots and downward alien shots; reports shooter ownership and swept impacts to bunker masks and damage handling.
- **name:** MeshActor; **role:** Draws aliens, saucers and 4 bunkers; bunker damage masks control their visible erosion and collision.
- **name:** TriggerBox; **role:** Detects invaders crossing the ground line and requests immediate game over.
- **name:** CameraActor; **role:** Keeps the cannon rail, 4 bunkers and full alien formation visible in one fixed planar view.

### components

- **name:** audioComponent; **on:** CameraActor; **role:** Plays the accelerating four-note march, cannon fire, bunker impacts, saucer tone and cannon-loss cues.
- **name:** worldWidget; **on:** Saucer MeshActor; **role:** Displays the 50–300 point award at the destroyed saucer’s position.

### custom

- **what:** Coordinates formation stepping, edge descent, surviving-alien firing and population-dependent acceleration.; **capability:** agent-behavior
- **what:** Maintains erodible collision masks for the four bunkers.; **capability:** mutable-world-collision
- **what:** Controls the one-live-player-shot gate and shot-count-based saucer awards.; **capability:** weapon-handling

**hud:** Scores read PlayerState.score per seat; high score/credits read GameState.highScore/GameState.credits; cannon icons read PlayerState.cannons; saucer popup reads GameState.lastSaucerAward; instructions/start/game-over screens read GameState.phase.

**level:** src/level.json places 1 fixed CameraActor, 1 PlayerStart, 4 bunker MeshActors, 1 alien Spawner and 1 ground TriggerBox; 55 aliens and projectiles spawn at runtime.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Space Invaders names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 2

**why:** Fixed formation and readable silhouette combat use little captured-world depth or character animation.

**adaptation:** Use a locked camera over a captured plaza with cannon on a ground rail and bright aerial targets; keep all collisions on one plane.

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

- Coordinates formation stepping, edge descent, surviving-alien firing and population-dependent acceleration.
- Maintains erodible collision masks for the four bunkers.
- Controls the one-live-player-shot gate and shot-count-based saucer awards.

## capabilities missing

- agent-behavior
- configurable-content-tables
- mutable-world-collision
- weapon-handling

**id:** space-invaders

## aliases

- space invaders
- spaceinvaders
- invasores del espacio
- invasores do espaço
- alien formation shooter

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** 750,000 hardware units in the historical best-selling arcade list; reported cutoff 1979 in Arcade video game table. Historical estimate, not current sales.

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- shooter
- shmup

### keywords

- aliens
- formation
- bunkers
- descending
- one shot

