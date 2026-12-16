# NBA 2K25

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A basketball simulation built around timed shooting, dribble moves, tactical spacing and team defence.

**core loop:** Advance a possession, call a screen or pass to create space, time a shot, then switch to defence and rebound.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family supplies possession, teams, goals and clocks; add timed shot resolution, rebounds, fouls, court violations, screens and tactical AI.

## rules

**objective:** Score more than the opponent in a standard five-on-five game.

**lose conditions:** Trail after the final period; tied games continue to overtime. Turnovers give the opponent possession.

**scoring:** Field goals inside arc = 2, outside = 3, free throws = 1; NBA rules use a 24-second shot clock.

**round structure:** Four configurable quarters; NBA regulation is 12 minutes each, while game presets may shorten them. This card covers on-court 5v5, not City economy.

### key mechanics

- Each side fields five players; team-control modes switch the human-controlled athlete while CPU controls others.
- Hold/release the shot button for timing; rhythm shooting uses a down-to-up right-stick motion matching the animation.
- Contests, stamina, distance and attributes alter shot success; rebound missed attempts.
- Use screens, pick-and-roll, icon passes, post play and defensive assignments.
- Apply out-of-bounds, fouls/free throws, backcourt and shot-clock violations; offensive rebounds normally reset clock to 14.

## players

**min:** 1

**max:** 10

**mode:** pvp

**local or online:** local or online; full ten-human games in supported online team modes

**camera:** side

## controls

**keyboard mouse:** Gizmo adaptation: WASD move, mouse aim, hold/release click shoot, Space pass, E switch, Shift sprint; native PC bindings not verified.

**gamepad:** Left stick move, right stick dribble/shoot, X (Xbox)/Square shoot, A/Cross pass, RT/R2 sprint; detailed context commands depend on preset.

**touch:** Gizmo adaptation: left stick, pass/switch/shoot buttons and optional timed shot meter; simplify advanced stick combos.

**movement:** Run, sprint, dribble, pivot, jump, layup and dunk within a bounded court.

**ai:** CPU handles off-ball cuts, spacing, help defence, screens, rebounding and opponent play calling.

**world:** Full basketball court with two hoops, three-point arcs, paint, sidelines and benches.

## ui hud

- Team selection and lineups
- Score, quarter, game and shot clocks
- Controlled-player marker
- Stamina and takeover meters
- Optional shot meter and release/coverage feedback
- Player name, fouls and stats
- Play-call and pass-target overlays
- Substitution/time-out/pause menus
- Box score, replay and final results

## ui style

**layout:** In standard broadcast play, a dense horizontal scorebug sits bottom-right with team scores, quarter, game clock and shot clock. Controlled-player rings/names, stamina and takeover indicators track players on court; optional shot meter sits beside the shooter and configurable timing/coverage feedback appears in a compact upper overlay, while MyCAREER adds its own grade/task panels.

**typography:** Condensed athletic sans-serif capitals, tabular clock digits and bold white statistics with thin dark shadow; Google Font: Barlow Condensed (substitute).

**palette:**

- #FFFFFF scores and feedback text
- #181818 translucent scorebug/menu backing
- #E42432 menu selection accents
- #39E66A excellent-release feedback
- #FFBE35 stamina/takeover emphasis

**screens:**

- Main/mode menus: large athlete imagery, dark panels and bold coloured navigation tiles.
- Team/lineup setup: facing team graphics, roster rows and player ratings.
- Tip-off: broadcast team introductions and camera cuts before the scorebug settles.
- Pause/time-out: dark translucent menu with stats, substitutions, tactics and replay.
- Halftime/quarter break: broadcast analysis, score panels and highlight footage.
- Final: final scorebug, player-of-game/replay and box-score tabs.
- MyCAREER/MyTEAM: player build/progression or card-grid management; screen inventory and HUD vary by mode/platform.

**notes:** Broadcast score packaging coexists with highly visible personal release feedback; palette and default HUD placement are representative and configurable. Do not copy league/team marks, athlete likenesses, card art, announcer recordings or 2K branding.

ui sources: https://www.destructoid.com/how-to-turn-on-shot-feedback-in-nba-2k25/, https://primagames.com/tips/how-to-turn-off-shot-meters-in-nba-2k25, https://nba.2k.com/2k25/pt-BR/courtside-report/gameplay/

## juice

- Dribble/pass: timed ball thumps, sneaker squeaks and catching animations convey possession without point popups.
- Shot charge: enabled meter animates alongside the shooter, then timing/coverage labels report the release.
- Excellent release: configurable green flash/animation and feedback sound mark the ideal timing.
- Basket: net swish or rim rattle, score change, crowd swell and commentary call.
- Dunk/block: forceful contact animation and bass-heavy impact, often followed by a broadcast replay at a stoppage.
- Foul: whistle stops the possession and a foul/stat overlay appears.
- Takeover: meter and player indicator brighten as ability stages activate; presentation depends on mode.
- End: arena buzzer and player reactions lead into the final score and statistical recap.

**look feel:** Broadcast presentation, realistic athlete motion, squeaking shoes, arena crowd and commentary; possession-based tactical rhythm.

**session length:** Planning estimate: 15–40 minutes for shortened-quarter games; full regulation longer.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Five versus five across four configurable quarters (NBA regulation 12 minutes each), overtime for ties. Award 2 inside arc, 3 outside, 1 free throw; enforce 24-second possession and normal 14-second offensive-rebound reset.
- **name:** GameState; **derive:** defineActor; **role:** Publish team scores, period/clock, shot clock, possession, fouls, free-throw phase and winners; court play only.
- **name:** PlayerState; **derive:** defineActor; **role:** Team, controlled athlete, points, fouls, stamina and athlete attributes; team score distinguishes 1/2/3-point baskets.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move active athlete, switch possession with possess, select icon pass/screen, hold-release shot or down/up rhythm input, defend and rebound.
- **name:** AIController; **derive:** defineAIController; **role:** One controller per CPU athlete: navigate to tactical targets, focus ball and run custom team behavior.
- **name:** CharacterActor; **derive:** defineActor; **role:** Ten animated athletes with character/animation props; PlayerController possesses the selected athlete while CPU handles others.

### actors

- **name:** PlayerStart; **role:** Ten court athlete starts and free-throw lineup poses.
- **name:** TargetPoint; **role:** Hoop, screen, post, defensive and free-throw formation targets.
- **name:** TriggerBox; **role:** Court boundary and hoop candidate overlaps; custom judge validates ball crossing.
- **name:** BlockingVolume; **role:** Court barriers and fixed backboard collision bounds.
- **name:** NavigationBounds; **role:** Court navigation footprint for off-ball athletes.
- **name:** MeshActor; **role:** Court, rim/backboard visuals; rim contact is custom physics.
- **name:** CameraActor; **role:** Broadcast court view; fov 60 initially.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom basketball actor; **role:** Visible basketball follows custom possession/flight state.
- **name:** worldWidget; **on:** CharacterActor athlete; **role:** Controlled-player marker and contextual shot feedback.
- **name:** audioComponent; **on:** GameMode; **role:** Whistles, shot-clock warning and basket feedback.

### custom

- **what:** Possession, dribbling, rim/backboard collision, passes, rebounds, layups and dunks; **capability:** ball-projectile-physics
- **what:** Hold/release and rhythm shot windows with contest, stamina, distance and attribute modifiers; **capability:** timing-input-minigames
- **what:** Boundary, backcourt, foul/free-throw and shot-clock officiating including 14-second rebound reset; **capability:** objective-scoring
- **what:** Five-player spacing, screens, pick-and-roll, cuts, help defence and active-athlete switching; **capability:** tactical-team-ai
- **what:** Contextual dribble, pass, shot, screen and contact animation alignment; **capability:** avatar-customization

**hud:** matchSummary() for match outcome and player score; extra widgets: Team selection and lineups; Score, quarter, game and shot clocks; Controlled-player marker; Stamina and takeover meters; Optional shot meter and release/coverage feedback; Player name, fouls and stats; Play-call and pass-target overlays; Substitution/time-out/pause menus; Box score, replay and final results

**level:** src/level.json places court meshes/collision, two hoop sensor regions, ten PlayerStarts, tactical TargetPoints, navigation bounds and broadcast CameraActor. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime sync for ball, ten athletes, possession and contact; prediction for dribbling and shooting with authoritative clock/scoring.

**ip note:** Avoid NBA/2K branding, league/team logos, athlete likenesses, commentary and licensed arenas.

## gsplat fit

**score:** 5

**why:** A captured indoor gym or outdoor court naturally supports human avatars and realistic basketball.

**adaptation:** Use a captured community court with measured invisible collision and authored hoops; original teams and a stripped-down match mode.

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
- NavigationBounds
- MeshActor
- CameraActor
- mesh
- worldWidget
- audioComponent
- characterMovement

### missing

- Possession, dribbling, rim/backboard collision, passes, rebounds, layups and dunks
- Hold/release and rhythm shot windows with contest, stamina, distance and attribute modifiers
- Boundary, backcourt, foul/free-throw and shot-clock officiating including 14-second rebound reset
- Five-player spacing, screens, pick-and-roll, cuts, help defence and active-athlete switching
- Contextual dribble, pass, shot, screen and contact animation alignment

## capabilities missing

- avatar-customization
- ball-projectile-physics
- combat-abilities
- item-interaction-states
- objective-scoring
- tactical-team-ai
- teams-roles-loadouts
- timing-input-minigames

**id:** nba-2k25

## aliases

- nba 2k
- 2k25
- nba2k
- basketball simulator
- basquete 2k
- baloncesto 2k

**category:** sports

**platform:** PC, PlayStation, Xbox and Switch; features vary by platform

## popularity

**evidence:** Nearly 10 million units sold-in by fiscal year ended March 31, 2025, per Take-Two; unit-sales rank 3 here. Sold-in is shipments/digital distribution, not consumer sell-through.

**source:** https://www.sec.gov/Archives/edgar/data/946581/000162828025036188/ttwo-20250728.htm

**as of:** 2025-03

## routing

### genres

- sports
- basketball
- simulation

### keywords

- 5v5
- timed shooting
- rhythm shooting
- shot clock
- screens
- rebound
- team switching

