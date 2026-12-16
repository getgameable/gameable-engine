# Wii Sports

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A motion-controlled party sports collection; this rebuild reference specifies bowling and doubles tennis.

**core loop:** Bowling: choose lane position and aim, swing and release, watch pins and adjust for the spare. Tennis: read the bounce and time forehand/backhand returns.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** arena-party

**template fit notes:** Candidate family supplies sport selection, party seats and result flow; add two separate rule modules, bowling pin/rack simulation and automatic doubles positioning.

## rules

**objective:** Win bowling with the highest ten-frame total; win tennis by taking the selected number of games.

**lose conditions:** Bowling ends after ten frames; tennis loses a point on an out ball, netted return or second bounce.

**scoring:** Bowling: one point per pin; spare = 10 plus next roll, strike = 10 plus next two rolls; maximum 300. Tennis uses love/15/30/40, deuce and advantage.

**round structure:** Bowling: two rolls per frame except strike; tenth-frame spare/strike grants bonus rolls. Tennis offers single game, best of three or best of five games.

### key mechanics

- Bowling has ten pins reset each frame; remaining pins persist for the spare attempt.
- Bowling adjusts starting position and angle separately; release and wrist rotation affect speed and curve.
- Tennis is doubles, even with one human; avatars run automatically and the player times swings.
- Early versus late tennis contact changes return direction; serve by tossing then swinging.
- Other original sports are baseball, golf and boxing; their rules are outside this card’s rebuild scope.

## players

**min:** 1

**max:** 4

**mode:** party

**local or online:** local

**camera:** fixed

## controls

**keyboard mouse:** Gizmo adaptation: mouse drag sets bowling aim/power/spin; click or swipe at contact for tennis. No native PC controls.

**gamepad:** Original: Wii Remote swing; bowling hold B then release during forward swing, D-pad position/angle; tennis swing to serve/return.

**touch:** Gizmo adaptation: drag/release bowling gesture plus spin slider; timed forehand/backhand swipe with automatic tennis movement.

**movement:** Ball physics; automatic tennis locomotion; stationary bowler delivery animation.

**ai:** Tennis CPU teammates and opponents track the ball and choose timed returns; bowling needs pin simulation, no opponent navigation.

**world:** Bowling alley with lanes, gutters and pin deck; separate rectangular doubles tennis court with net and line zones.

## ui hud

- Sport and Mii selection
- Player order and handedness
- Bowling aim arrow and lane position
- Ten-frame score grid, pins and total
- Tennis point score and game count
- Serve/point/fault messages
- CPU skill level and Pro status
- Pause, training and results

## ui style

**layout:** White and pale-blue rounded panels sit at the edges, with player faces/names and compact score boxes above the action. Bowling puts its frame grid across the top and an aim arrow on the lane; tennis uses a small point/game scoreboard near the upper edge, while golf adds a hole map, wind and club information and boxing uses curved health indicators beside the fighters.

**typography:** Soft rounded sans-serif, mixed-case instructions, bold score numerals and lightly shadowed large announcements; Google Font: Nunito Sans (substitute).

**palette:**

- #FFFFFF menus and score-panel faces
- #D7EDF7 pale-blue panel shading
- #288CC8 selected controls and player accents
- #555555 labels and body text
- #F5B742 medals and achievement accents

**screens:**

- Title/sport menu: white background, grey title, blue sport tiles and simple sport pictograms.
- Player setup/ready: Mii portraits, handedness choices and illustrated controller instructions on white.
- Pause: rounded translucent menu over the frozen sport.
- Point/frame/hole result: large short announcement, replay where appropriate and updated score panel.
- Results/skill: player portraits, final score and a rising/falling skill graph with Pro status.
- Training/fitness: sport drill choices, medal results and fitness-age reveal on pale panels.

**notes:** The quiet white/blue framing, patient instructions and score-sheet graphics make it feel like a shared leisure activity; palette is approximate. Use original avatars, pictograms, menus and jingles rather than Miis, Nintendo marks or copied layouts/art.

ui sources: https://www.nintendo.co.jp/wii/rspj/whatis/index.html, https://en.wikipedia.org/wiki/Wii_Sports, https://www.gamespot.com/articles/wii-sports-hands-on-with-bowling/1100-6157677/

## juice

- Tennis hit: clean racket pop and a small contact flash; strong serves leave a more conspicuous trail.
- Tennis point: crowd applause, spoken score call and a replay break the rally.
- Bowling release: ball visibly rolls with lane rumble before pin collision.
- Strike/spare: pins scatter with layered clatter, large announcement appears and an approving voice/crowd celebrates.
- Gutter/miss: ball drops into the gutter with subdued response rather than damage effects.
- Golf shot: crisp club impact, tracked ball flight and a short positive voice call for a good strike.
- Boxing hit/KO: glove thud and recoil, stronger flashes on big hits, then knockdown count and result.
- Session result: cheerful result phrase accompanies score/skill movement; medals receive a short fanfare.

**look feel:** Friendly simplified people, clean bright venues, gentle crowd reactions, pin clatter and racket pops; relaxed turns alternate with quick rallies.

**session length:** Planning estimate: 5–15 minutes per sport; varies with selected tennis format.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Select bowling or tennis only. Bowling ends after ten frames and highest total wins; manage two rolls except strikes and tenth-frame bonus rolls. Tennis supports one game or best of three/five games; award points for out/net/second bounce and love/15/30/40, deuce/advantage games.
- **name:** GameState; **derive:** defineActor; **role:** Publish selected sport, active frame/roll or server/game/point, remaining pin identities and match winners.
- **name:** PlayerState; **derive:** defineActor; **role:** Bowling frame rolls and running total (maximum 300); tennis points/games and seat ownership.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Bowling: position/angle then delivery gesture and spin; tennis: toss/serve and timed swing, with early/late contact direction; allocate shared local controllers.
- **name:** AIController; **derive:** defineAIController; **role:** Track tennis ball landing and run doubles positioning behavior per possessed athlete; bowling has no opponent navigation.
- **name:** CharacterActor; **derive:** defineActor; **role:** Four doubles athletes with character bundles and swing clips; stationary bowling delivery avatar; custom gesture logic drives animation.

### actors

- **name:** PlayerStart; **role:** Bowling delivery stance and four doubles court starts.
- **name:** MeshActor; **role:** Lane, net and original pin/ball visuals; collision block only for authored fixed box surfaces, not dynamic pins.
- **name:** BlockingVolume; **role:** Lane edges, gutters and court barriers using measured halfExtents.
- **name:** TriggerBox; **role:** Pin-deck exit, gutters and service/line regions report overlaps to custom judges.
- **name:** CameraActor; **role:** Bowling lane view and doubles overview; fov 60, activateOnStart for initial sport view.

### components

- **name:** characterMovement; **on:** Tennis CharacterActor athletes only; **role:** Move automatically positioned tennis athletes on foot with collision: 'Pawn'; AIController supplies court targets. Stationary bowling delivery stays animation-driven. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom ball and pin actors; **role:** Render ten bowling pins and balls with transforms from custom rigid-body simulation.
- **name:** audioComponent; **on:** GameMode; **role:** Pin impacts, tennis contact, score and frame/game announcements.

### custom

- **what:** Ten-pin rigid bodies, rack reset and spare persistence; ball speed/spin and tennis bounce/contact/line judging; **capability:** ball-projectile-physics
- **what:** Bowling strike/spare lookahead including tenth-frame bonuses and 300 maximum; tennis fault/point/game adjudication; **capability:** objective-scoring
- **what:** Gesture delivery, wrist spin and early/late swing/serve timing; **capability:** timing-input-minigames
- **what:** Automatic doubles positioning and CPU return selection; **capability:** tactical-team-ai
- **what:** Local seat/controller sharing and sport-specific split views; **capability:** local-multiplayer-input

**hud:** matchSummary() for match outcome and player score; extra widgets: Sport and Mii selection; Player order and handedness; Bowling aim arrow and lane position; Ten-frame score grid, pins and total; Tennis point score and game count; Serve/point/fault messages; CPU skill level and Pro status; Pause, training and results

**level:** src/level.json places lane collision boxes, ten tagged pin rack Target transforms supplied by custom pin spawning, bowling PlayerStart, doubles starts, net/line meshes and trigger regions, and CameraActor views. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Original: none, local only. Gizmo option: turn-based bowling; realtime authoritative ball and swing events for tennis.

**ip note:** Avoid Wii Sports branding, Miis, Nintendo UI, music and venue layouts; use original people and leisure-centre design.

## gsplat fit

**score:** 5

**why:** Bowling alleys and tennis courts are bounded real venues that can be captured with clear sightlines.

**adaptation:** Use a captured leisure centre, animated human bowlers/players and dynamic mesh balls, pins and net colliders.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- MeshActor
- BlockingVolume
- TriggerBox
- CameraActor
- mesh
- audioComponent
- characterMovement

### missing

- Ten-pin rigid bodies, rack reset and spare persistence; ball speed/spin and tennis bounce/contact/line judging
- Bowling strike/spare lookahead including tenth-frame bonuses and 300 maximum; tennis fault/point/game adjudication
- Gesture delivery, wrist spin and early/late swing/serve timing
- Automatic doubles positioning and CPU return selection
- Local seat/controller sharing and sport-specific split views

## capabilities missing

- ball-projectile-physics
- local-multiplayer-input
- objective-scoring
- tactical-team-ai
- timing-input-minigames

**id:** wii-sports

## aliases

- wii bowling
- wii tennis
- WiiSports
- sports resort like wii
- boliche Wii
- tenis Wii

**category:** sports

**platform:** Wii; original 2006 game, local motion controls

## popularity

**evidence:** 82.90 million copies worldwide through March 2021, including hardware bundles; unit-sales rank 1 in this selection.

**source:** https://en.wikipedia.org/wiki/Wii_Sports

**as of:** 2021-03

## routing

### genres

- sports
- party
- bowling
- tennis

### keywords

- motion controls
- ten pins
- spares
- strikes
- doubles
- timed swing

