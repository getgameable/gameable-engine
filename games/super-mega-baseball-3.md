# Super Mega Baseball 3

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Approachable baseball with timing-based batting, aimed pitching and deep team management behind stylised athletes.

**core loop:** Choose pitch type/location and execute its timing, or aim and time a swing, then field the ball and manage runners.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family provides teams, ball and score; add phase-based pitching/batting/fielding, bases, innings, count/outs and runner AI. Management is optional.

## rules

**objective:** Score more runs than the other club by the end of the configured innings.

**lose conditions:** Fewer runs after the final complete inning loses; tied games continue into extra innings under the selected mode.

**scoring:** A runner completing first, second, third and home scores one run; three outs switch batting/fielding sides.

**round structure:** Two half-innings per inning, configurable length; conventional full game nine innings. This card focuses on on-field play, with Franchise as optional metagame.

### key mechanics

- Four balls award a walk; three strikes retire a batter; foul balls normally cannot create strike three.
- Fair hits enable base running; catches, force outs and tags retire runners.
- Choose contact versus power swings; power demands more precise timing.
- Choose pitch type and target, then execute accuracy/power; pitcher stamina and batter attributes affect results.
- Steal bases or attempt pickoffs; wild pitches/passed balls can advance runners.
- Situational traits, Mojo and fitness modify performance; Ego scales challenge. Franchise adds aging, development and free-agent choices.

## players

**min:** 1

**max:** 4

**mode:** pvp

**local or online:** local or online; online Pennant Race/Leagues 1v1, co-op team play supported elsewhere

**camera:** fixed

## controls

**keyboard mouse:** Gizmo adaptation: mouse aims batting/pitch reticle, click contact, hold/release power; WASD field/run; base shortcuts 1–4. Native PC mapping unverified.

**gamepad:** Gizmo layout: stick aims pitch/bat and moves fielders, face buttons swing/throw to selected bases, triggers power and runner control; Pennant Race requires controller.

**touch:** Gizmo adaptation: aiming drag, timed swing button, base-selection diamond and fielding joystick; precision power timing harder on touch.

**movement:** Pitch/ball flight, batting contact, sprinting fielders and base runners; camera cuts by phase.

**ai:** CPU calls pitches, evaluates swings, positions fielders, throws to suitable bases and manages runners/pitching changes.

**world:** Baseball diamond, mound, bases, foul lines, outfield fence and variable stadium dimensions.

## ui hud

- Lineup and pitcher selection
- Inning/top-bottom, runs, hits and errors
- Balls/strikes/outs
- Base occupancy diamond
- Batter/pitcher attributes, stamina, fitness and Mojo
- Pitch type, aim and accuracy/power indicators
- Batting reticle and swing feedback
- Fielding target and runner controls
- Ego/mode setup
- Box score, Franchise management and results

## ui style

**layout:** A two-row scorebug at top-centre lists team names and runs, ball/strike/out dots, inning direction/number and a small pressure meter. A base diamond sits upper-right; Full HUD stacks pitcher and batter names, portraits, Mojo/fitness and teal attribute bars down the right, with pitch-type choices above them and an outlined strike-zone/aim reticle over home plate; fielding replaces these with landing and runner markers.

**typography:** Condensed sturdy sans-serif capitals, bold numerals and tight rectangular stat labels with small dark shadows; Google Font: Barlow Condensed (substitute).

**palette:**

- #FFFFFF names, score digits and count labels
- #101010 scorebug and stat backing
- #22768C team score cells and attribute bars
- #5868B7 pitch-selection/button accents
- #E64C4C danger and negative-condition accents

**screens:**

- Main/setup: large colourful team/player art, mode buttons and granular Ego difficulty controls.
- Team/lineup: roster rows, portraits, ratings, traits, stamina, fitness and Mojo.
- Pregame: lineups and ballpark introduction before the first batter.
- Pause/substitutions: overlaid tactics, roster and statistics panels.
- Inning transition: score-line summary and batter/pitcher introduction cards.
- Final/box score: final result plus runs/hits/errors, individual stats and winning/losing pitchers.
- Franchise: schedule, standings, roster contracts, player development and finances as dense tables/cards.

**notes:** Dense readable baseball data surrounds exaggerated faces without turning every contact into a combat popup; colours are approximate. Replace fictional roster likenesses, team emblems, parks, UI art and title branding.

ui sources: https://www.pcgamer.com/super-mega-baseball-3-review/, https://steamcommunity.com/app/988910/allnews/, https://steamcommunity.com/app/988910/screenshots/

## juice

- Pitch input: aim reticle moves/shrinks through the accuracy minigame; timing produces a numerical/text quality response and glove pop.
- Swing/contact: sharp bat crack, visible ball flight and a camera cut into fielding communicate contact strength.
- Miss/strike: bat whoosh or catcher snap followed by umpire call and updated strike lights/count.
- Catch/out: glove closes with a pop, OUT appears and umpire voice confirms.
- Fielding error: dropped ball and an exclamation mark/brief reason text identify the failed play.
- Home run: longer flight emphasis, crowd swell and large home-run announcement lead into a celebratory base trot.
- Mojo change: player-status face/indicator changes colour/expression after notable successes or failures.
- Final out: players react and result music leads into the final line score and box-score screen.

**look feel:** Expressive exaggerated athletes in convincing ballparks; accessible inputs with demanding timing and tactical depth.

**session length:** Planning estimate: 15–45 minutes depending on innings and scoring.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Configured innings (normally nine), two halves each, three outs swaps sides, ties extend into extras. One run for first/second/third/home completed; four balls walk, three strikes out and ordinary fouls cannot create strike three. On-field play; Franchise optional.
- **name:** GameState; **derive:** defineActor; **role:** Publish inning/top-bottom, runs/hits/errors, count/outs, base occupancy, batting/fielding phase and extra innings.
- **name:** PlayerState; **derive:** defineActor; **role:** Club/control seat, batting order, player statistics, pitcher stamina, fitness, Mojo, traits and Ego configuration.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Aim/type/time pitch or contact/power swing; power needs tighter timing. Move fielder, select throw base, manage runners/steals and pitcher changes.
- **name:** AIController; **derive:** defineAIController; **role:** Possess CPU batters, pitcher, fielders and runners; custom behavior selects pitches/throws/running decisions.
- **name:** CharacterActor; **derive:** defineActor; **role:** Animated club rosters with pitch, contact/power swing, catch, throw, sprint and tag clips.

### actors

- **name:** PlayerStart; **role:** Batters, pitcher and defensive lineup start poses.
- **name:** TargetPoint; **role:** First/second/third/home, mound, fielding positions and throw destinations.
- **name:** TriggerBox; **role:** Base occupancy, foul territory and strike-zone candidates; custom judge evaluates tags/forces/fairness.
- **name:** BlockingVolume; **role:** Outfield fence and stadium boundaries.
- **name:** MeshActor; **role:** Diamond, bases and original stadium props.
- **name:** CameraActor; **role:** Pitch/bat and fielding phase views.
- **name:** NavigationBounds; **role:** Diamond/outfield movement bounds.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom baseball actor; **role:** Pitch/hit/throw ball render.
- **name:** worldWidget; **on:** CharacterActor athlete; **role:** Selected fielder/runner and target-base cues.
- **name:** audioComponent; **on:** GameMode; **role:** Bat impact and count/out calls.

### custom

- **what:** Pitch flight/accuracy, contact versus power bat-ball timing, batted/throw ball and catch physics modified by stamina/attributes; **capability:** ball-projectile-physics
- **what:** Balls/strikes/fouls, walks, catches, force/tag outs, fair/foul, steals/pickoffs, wild pitches/passed balls and run/inning adjudication; **capability:** objective-scoring
- **what:** Pitch selection, fielding/throw-base tactics and coordinated base running; **capability:** tactical-team-ai
- **what:** Situational traits, Mojo, fitness and Ego performance modifiers; **capability:** progression-upgrades
- **what:** Pitch/bat/field phase cameras, reticles and runner/base-target controls; **capability:** camera-control-modes
- **what:** Optional Franchise roster aging, development and free-agent persistence; **capability:** persistent-state

**hud:** matchSummary() for match outcome and player score; extra widgets: Lineup and pitcher selection; Inning/top-bottom, runs, hits and errors; Balls/strikes/outs; Base occupancy diamond; Batter/pitcher attributes, stamina, fitness and Mojo; Pitch type, aim and accuracy/power indicators; Batting reticle and swing feedback; Fielding target and runner controls; Ego/mode setup; Box score, Franchise management and results

**level:** src/level.json places mound/bases/foul-line markers, defensive starts/nav bounds, fence collision and phase CameraActors; stadium dimensions authored rather than assumed universal. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders.

**multiplayer needs:** Realtime pitch/swing/fielding sync for matches, authoritative contact and base-outs; separate persistent league state.

**ip note:** Avoid Super Mega branding, fictional roster likenesses, logos, stadiums and UI art.

## gsplat fit

**score:** 5

**why:** Captured ballparks and human avatars fit naturally; phase-based cameras preserve readable fielding.

**adaptation:** Use a captured community baseball field with measured foul lines and original teams; start with short exhibition games.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- TargetPoint
- TriggerBox
- BlockingVolume
- MeshActor
- CameraActor
- NavigationBounds
- mesh
- worldWidget
- audioComponent
- characterMovement

### missing

- Pitch flight/accuracy, contact versus power bat-ball timing, batted/throw ball and catch physics modified by stamina/attributes
- Balls/strikes/fouls, walks, catches, force/tag outs, fair/foul, steals/pickoffs, wild pitches/passed balls and run/inning adjudication
- Pitch selection, fielding/throw-base tactics and coordinated base running
- Situational traits, Mojo, fitness and Ego performance modifiers
- Pitch/bat/field phase cameras, reticles and runner/base-target controls
- Optional Franchise roster aging, development and free-agent persistence

## capabilities missing

- ball-projectile-physics
- camera-control-modes
- objective-scoring
- persistent-state
- round-phase-orchestration
- tactical-status-ui
- tactical-team-ai
- teams-roles-loadouts
- timing-input-minigames

**id:** super-mega-baseball-3

## aliases

- super mega baseball
- smb3 baseball
- arcade baseball
- beisbol
- beisebol

**category:** sports

**platform:** PC, PS4, Xbox One and Switch

## popularity

**evidence:** SteamCharts all-time Steam peak 680 concurrent players, snapshot accessed October 2026 (page snapshot September 2026); Steam-peak rank 3 here. Global unit sales unknown.

**source:** https://steamcharts.com/app/988910

**as of:** 2026-10

## routing

### genres

- sports
- baseball
- arcade

### keywords

- pitch
- bat
- innings
- base running
- Ego
- Mojo
- franchise

