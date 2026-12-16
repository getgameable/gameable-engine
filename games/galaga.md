# Galaga

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A fighter shoots diving alien swarms and can rescue a captured ship for double firepower.

**core loop:** Slide beneath incoming patterns, prioritize diving bosses, dodge shots and attempt a perfect challenge.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** shmup

**template fit notes:** Candidate family, not built: supplies planar movement, projectiles, enemy spawning and score/lives. Add the title-specific movement, enemy schedules and state machines described here; existing top-down is only a shooter script, not a faithful arcade ruleset.

## rules

**objective:** Destroy each attack fleet and maximize score.

**lose conditions:** Alien or shot contact costs fighter; capture also consumes current fighter; no reserves ends play. Dual fighter can lose one half independently.

**scoring:** Bee 50 formation/100 diving; butterfly 80/160; boss 150 formation, 400 diving alone, 800 with one escort, 1,600 with two. Transforms 160 each; complete scorpion/stingray/flagship trio 1,000/2,000/3,000. Captured fighter 1,000. Perfect challenge 10,000 bonus. Extra fighter schedule operator selectable.

**round structure:** 1981 arcade: fleets enter in patterns then assemble and dive. Challenge stages 3,7,11,... have 40 non-firing targets in five groups of eight. Stage 256 behavior depends on difficulty DIP.

### key mechanics

- Horizontal movement and upward fire only. Boss needs two hits; ordinary enemies one.
- Boss tractor beam can capture fighter; shoot captor while diving to rescue into side-by-side dual fighter with two shot lanes and wider target.
- Shooting captor in formation makes captive hostile; shooting captive destroys that ship.
- Challenge group clear bonus: 1,000 in challenges 1–2, 1,500 in 3–4, 2,000 in 5–6, 3,000 from 7 onward; non-perfect end tally 100 per destroyed enemy.
- Increasing enemy aggression changes dive and firing cadence; exact path coordinates and per-stage attack limits unknown here.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** fixed

## controls

**keyboard mouse:** A/D or left/right move; Space fire

**gamepad:** D-pad horizontal; south fire

**touch:** Left/right hold zones and fire button

**movement:** horizontal rail-constrained fighter

**ai:** Scripted entrance/challenge splines; formation dives with aimed fire; boss capture state machine.

**world:** Portrait fixed arena, player below formation and clear aerial attack paths.

## ui hud

- Both player scores
- High score
- Reserve fighters
- Stage emblem badges
- Challenge hit count and bonus/perfect message
- End-run shots fired, hits and hit/miss ratio
- Credit count
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** Red 1UP/HIGH SCORE/2UP labels and white scores occupy the top black band. Reserve fighter icons line the bottom-left, stage-emblem badges accumulate bottom-right; stage titles and challenge awards are centred in otherwise open starfield.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FF0000 score headings and stage accents
- #FFFFFF score numerals
- #00FFFF challenge/result text
- #FFFF00 stage badges and bonus accents
- #000000 HUD/starfield backing

**screens:**

- Title/attract: large multicoloured title, enemy-value chart, demo and BEST 5 rankings.
- Ready/stage: PLAYER and STAGE text in the starfield before formations arrive.
- Challenging stage: centred title, followed by hit-count/bonus or PERFECT result text.
- Game over/results: GAME OVER followed by shots, hits and HIT-MISS RATIO.
- High-score entry: TOP 5-style score list and initials cursor; no native arcade pause.

**notes:** The tiny medal-like stage history and post-run accuracy report are distinctive; colours are approximate. Use original insect/ship designs, badges, logo and synthesized melodies.

ui sources: https://strategywiki.org/wiki/Galaga/Gameplay, https://www.mobygames.com/game/8402/galaga/screenshots/arcade/1152809/, https://gamesdb.launchbox-app.com/games/details/7556-galaga

## juice

- Shot: narrow projectile leaves the ship with a clipped firing chirp.
- Enemy hit: small colourful starburst and electronic pop; a damaged boss changes colour before its second hit.
- Dive: descending, warbling attack sound follows the swooping enemy.
- Tractor beam: expanding striped blue cone and sustained oscillating sound draw the fighter upward.
- Rescue: captured fighter descends and joins beside the player to a celebratory phrase.
- Ship death: broad coloured explosion and brief pause before replacement.
- Challenge: enemies arrive to a distinctive musical cue; completed result tallies hits, with a stronger PERFECT fanfare for a clean sweep.

**look feel:** Colorful insect fleets, memorable entry music, tractor-beam risk/reward and relaxed non-firing challenges.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs fleet entry, combat, capture, rescue and challenge tally; schedules 40-target challenges at stages 3,7,11 onward and applies the selected extra-fighter schedule.
- **name:** GameState; **role:** Publishes phase, stage, formation occupancy, challenge hits/bonus, capture status, high score and credits.
- **name:** PlayerState; **role:** Keeps each seat’s score, reserve fighters, shots fired, hits and surviving dual-fighter halves.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Maps left/right movement and upward fire to the active single or dual fighter.
- **name:** FlyingPawn; **derive:** defineActor; **role:** Presents the horizontally constrained fighter, with independently vulnerable left/right halves when rescued into dual mode.
- **name:** AIController; **derive:** defineAIController; **role:** Schedules alien entry, formation, dives, firing, tractor beams and transformed-trio attacks.

### actors

- **name:** PlayerStart; **role:** Marks the single/dual fighter restart anchor on the bottom rail.
- **name:** Spawner; **role:** Creates stage fleets and 5 groups of 8 non-firing challenge targets under stage control.
- **name:** Projectile; **role:** Carries player and alien shots; custom hit handling distinguishes boss armor, captive fighters and dual halves.
- **name:** TargetPoint; **role:** Marks formation slots and entrance/dive/challenge path controls.
- **name:** MeshActor; **role:** Draws aliens, tractor beams and captive fighters according to formation/capture state.
- **name:** CameraActor; **role:** Frames the full formation, dive space and player rail in one fixed view.

### components

- **name:** spline; **on:** Derived alien MeshActor; **role:** Stores entrance, dive and challenge route geometry; the stage scheduler advances each alien along its selected route.
- **name:** box; **on:** Dual-fighter FlyingPawn; **role:** Exposes independent left/right hit rectangles for the rescued dual fighter.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays fleet entry, firing, tractor-beam, capture/rescue and challenge-result cues.
- **name:** worldWidget; **on:** Player FlyingPawn; **role:** Displays capture/rescue status beside the fighter and its challenge award at tally time.

### custom

- **what:** Provides stage-specific entrance, dive, transformation and challenge flight paths.; **capability:** configurable-content-tables
- **what:** Manages captive hostility, diving-captor rescue and dual-fighter hitboxes and fire lanes.; **capability:** item-interaction-states
- **what:** Coordinates formation occupancy, stage aggression, challenge scoring and difficulty tables.; **capability:** agent-behavior

**hud:** Scores/fighter icons read PlayerState.score/PlayerState.fighters; high score/credits read GameState.highScore/GameState.credits; stage badges read GameState.stage; challenge hits/bonus/perfect read GameState.challengeHits/GameState.challengeBonus; shots/hits/ratio read PlayerState.shotsFired/PlayerState.hits; instructions/start/game-over/results read GameState.phase.

**level:** src/level.json places 1 fixed CameraActor, 1 PlayerStart and 1 fleet Spawner; formation/path TargetPoint counts are unspecified per stage; challenge stages spawn 40 targets as 5 groups of 8 at runtime.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Galaga names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 2

**why:** Sky swarms and tiny fighters make limited use of scanned ground or humanoid characters.

**adaptation:** Use a scanned airfield beneath a strictly planar drone combat display, original insectlike drones, clear flight silhouettes.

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
- spline
- box
- audioComponent
- worldWidget

### missing

- Provides stage-specific entrance, dive, transformation and challenge flight paths.
- Manages captive hostility, diving-captor rescue and dual-fighter hitboxes and fire lanes.
- Coordinates formation occupancy, stage aggression, challenge scoring and difficulty tables.

## capabilities missing

- agent-behavior
- combat-abilities
- configurable-content-tables
- item-interaction-states

**id:** galaga

## aliases

- galaga arcade
- galagga
- galaga shooter
- space bugs
- naves tipo galaga

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** Japan’s third-highest-grossing arcade game of 1982 (sixth in 1981), as reported in Space.com retrospective dated 2026-09-30. No verified cabinet total used.

**source:** https://www.space.com/entertainment/space-games/galaga-at-45-how-the-classic-arcade-shooter-became-a-gaming-icon

**as of:** 1982

## routing

### genres

- shooter
- shmup

### keywords

- formation
- diving aliens
- tractor beam
- dual fighter
- challenging stage

