# Mario Golf: Super Rush

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A golf game combining aim-and-power shotmaking with a race on foot to reach and sink your ball.

**core loop:** Choose club and aim, set power and spin, hit, sprint after the ball collecting stamina, and shoot again.

**template:** golf

**template status:** exists

**Base template:** golf

**Start instruction:** Start from the golf template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** golf

**template fit notes:** Candidate family supplies club aim/power, holes, par and scorecards; add simultaneous play, third-person running, stamina and a shared-hole race mode.

## rules

**objective:** Standard Golf: lowest strokes; Speed Golf time rules: lowest total time; Battle Golf: first to claim three holes.

**lose conditions:** More strokes/time loses; water or out-of-bounds incurs penalties. Battle holes claimed by others become unavailable.

**scoring:** Standard uses strokes relative to par. Speed Golf time scoring adds 30 seconds per stroke to elapsed time.

**round structure:** Selectable holes/modes, up to four players; Battle Golf places nine holes in one shared arena.

### key mechanics

- Shot gauge sets distance; shape flight and apply spin to influence landing/roll.
- Terrain, wind, rough and bunkers affect club choice and shot outcome.
- Speed Golf players tee off together, then physically run to their ball before the next shot.
- Sprinting spends stamina; hearts replenish it; coins refill special-shot energy.
- Character-specific Special Dashes disrupt rivals and Special Shots displace balls.
- Standard turn order or simultaneous play and motion/button controls are separate settings.

## players

**min:** 1

**max:** 4

**mode:** pvp

**local or online:** local or online; simultaneous split-screen on one system limited to two

**camera:** third-person-follow

## controls

**keyboard mouse:** Gizmo adaptation: mouse aim and shot power, wheel club, WASD run, Shift dash, E special.

**gamepad:** Original: stick aim/move, A sets shot power or jumps while running, B dash/backspin context, L Special Dash; motion swing optional.

**touch:** Gizmo adaptation: drag shot direction/power, club selector, running joystick and dash/special buttons.

**movement:** Ball-flight and rolling physics plus running, stamina dash and jump between strokes.

**ai:** CPU chooses clubs/landing zones, reads slopes, runs to balls, collects items and aims specials at rivals.

**world:** Connected fairways and greens, hills, bunkers, water, traversal paths; separate nine-hole shared Battle arena.

## ui hud

- Mode, character, clubs and course selection
- Hole/par and strokes
- Aim arc, distance and club
- Power/spin gauge, wind and terrain scan
- Course map and ball markers
- Speed timer and time penalties
- Stamina and special energy
- Battle holes claimed
- Scorecard, ranks and results

## ui style

**layout:** Hole/par, yardage and wind sit upper-left, with the small course map down the left; score/stroke and special gauge sit nearby. Club selection and a tall vertical power/curve gauge occupy the right; the aim line, distance labels and landing marker project onto the course, while Speed Golf adds running stamina and a prominent elapsed-time display.

**typography:** Rounded bold sans-serif, large outlined numerals and gold slanted shot-result words; Google Font: Nunito Sans (ExtraBold substitute).

**palette:**

- #FFFFFF distance, wind and score text
- #17336B dark-blue panel backing
- #FFD64A special gauge and positive shot calls
- #24B7F0 aim markers and charged-gauge fill
- #4BCD54 stamina fill

**screens:**

- Title/mode setup: bright golf art, large mode tiles, character/club/course selection.
- Hole introduction: hole number/par and a course flyover.
- Aim/scan: topographic lines, rangefinder and elevation graph replace part of the normal shot view.
- Pause: controls, restart/quit and settings overlay.
- Hole complete: large par/birdie/bogey callout, reaction animation and scorecard.
- Round results: ranked table of strokes/time or claimed holes.
- Adventure: dialogue, challenge panels, club shop, experience and stat-allocation screen.

**notes:** The bending vertical power gauge and course-projected yardage are the recognisable UI ideas; colours are estimates and racing modes add their own counters. Replace characters, special animations, course geometry, icons, title and jingles.

ui sources: https://mariogolf.nintendo.com/how-to-play/, https://www.nintendo.com/us/whatsnew/planning-your-shot-in-mario-golf-super-rush/, https://www.mariowiki.com/Mario_Golf_Super_Rush

## juice

- Power selection: vertical gauge fills, stops at the chosen strength and presents curve/spin input feedback with ticks.
- Swing: small impact flash, crisp club crack and a traced ball flight.
- Good shot: large gold NICE SHOT-style text and approving voice cue appear over the flight.
- Terrain scan: contour grid and elevation graph reveal slope without a dramatic screen effect.
- Dash: dust and motion streaks accompany faster running as stamina drains.
- Special shot/dash: short character cutaway or aura, stronger sound burst and exaggerated trajectory/contact effects.
- Cup sunk: ball drops, cup sound and success jingle lead to par/birdie text and a character reaction.
- Hole/round result: scorecard numbers update with short confirmation tones; ranked finish uses a larger winner celebration.

**look feel:** Cheerful fantasy fairways mixed with hectic footraces; crisp swing impacts and upbeat competition.

**session length:** Planning estimate: 5–15 minutes for short selections; 20–60 minutes for full rounds depending on mode.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Configured holes, up to four golfers. Standard lowest strokes; Speed Golf lowest elapsed time plus 30 seconds per stroke; Battle Golf first to claim three of nine holes. Apply water/out penalties and disable holes claimed by rivals.
- **name:** GameState; **derive:** defineActor; **role:** Publish mode, hole/par, turn or simultaneous phase, elapsed times, strokes and nine-hole ownership.
- **name:** PlayerState; **derive:** defineActor; **role:** Strokes relative to par, elapsed time plus 30 seconds per stroke, claimed holes, stamina, coins and special energy.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Aim/club/gauge/spin/shape shot with button or motion controls; Speed Golf runs/sprints/jumps to ball before next shot and activates specials.
- **name:** AIController; **derive:** defineAIController; **role:** Possess CPU golfers, navigate to their ball and run custom club/landing/item decisions.
- **name:** CharacterActor; **derive:** defineActor; **role:** Up to four golfers with swing, running, dash and jump animations; next Speed Golf shot gated by arrival at ball.

### actors

- **name:** PlayerStart; **role:** Up to four tee starts.
- **name:** TargetPoint; **role:** Tee/cup centres, safe drops and AI landing targets.
- **name:** TriggerSphere; **role:** Cup proximity candidates; custom low-speed capture decides sinking.
- **name:** TriggerBox; **role:** Water/out-of-bounds and lie-region markers; overlap is not ball buoyancy.
- **name:** Pickup; **role:** Hearts and coins: collection hook restores stamina or special energy.
- **name:** MeshActor; **role:** Course, bunkers and flag visuals with authored fixed collision.
- **name:** CameraActor; **role:** Shot setup and ball follow views.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom golf ball actor; **role:** Ball follows custom flight/roll model.
- **name:** cameraArm; **on:** CharacterActor golfer; **role:** Running camera offset in Speed/Battle Golf.
- **name:** particleEffect; **on:** CharacterActor golfer; **role:** Special Dash/Shot and stamina collection feedback.

### custom

- **what:** Club launch, wind, flight shaping/spin, rough/bunker lie, rolling and cup capture; **capability:** ball-projectile-physics
- **what:** Gauge/motion shot input, aim/terrain scan and spin/shape selection; **capability:** timing-input-minigames
- **what:** Water/out penalty and safe drop, Standard turn/simultaneous rules, Speed 30-second stroke tax and Battle three-of-nine ownership; **capability:** objective-scoring
- **what:** Running stamina/sprint, heart recovery, coin-funded energy, disruptive Special Dashes and ball-displacing Special Shots; **capability:** combat-abilities
- **what:** CPU club/landing choices, running to ball and special targeting; **capability:** tactical-team-ai

**hud:** matchSummary() for match outcome and player score; extra widgets: Mode, character, clubs and course selection; Hole/par and strokes; Aim arc, distance and club; Power/spin gauge, wind and terrain scan; Course map and ball markers; Speed timer and time penalties; Stamina and special energy; Battle holes claimed; Scorecard, ranks and results

**level:** src/level.json places tees, cups/drop TargetPoints, lie/hazard triggers, heart/coin Pickups, course meshes and shot/running cameras; Battle layout has nine cup centres. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Turn-based or low-rate shot sync for Standard; realtime character/ball sync and authoritative clocks/claims for Speed/Battle.

**ip note:** Avoid Mario characters, signature powers, Nintendo course designs and UI/music; use generic athletic abilities.

## gsplat fit

**score:** 5

**why:** Golf is grounded in terrain and human shotmaking; captured parks/courses can support both shots and foot travel.

**adaptation:** Use captured park fairways with authored collision, visible flags, original human golfers and restrained dash effects.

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
- TriggerSphere
- TriggerBox
- Pickup
- MeshActor
- CameraActor
- mesh
- cameraArm
- particleEffect
- characterMovement

### missing

- Club launch, wind, flight shaping/spin, rough/bunker lie, rolling and cup capture
- Gauge/motion shot input, aim/terrain scan and spin/shape selection
- Water/out penalty and safe drop, Standard turn/simultaneous rules, Speed 30-second stroke tax and Battle three-of-nine ownership
- Running stamina/sprint, heart recovery, coin-funded energy, disruptive Special Dashes and ball-displacing Special Shots
- CPU club/landing choices, running to ball and special targeting

## capabilities missing

- ball-projectile-physics
- customization-editor-ui
- objective-scoring
- survival-hazard-systems
- timing-input-minigames

**id:** mario-golf-super-rush

## aliases

- mario golf
- super rush
- speed golf
- golf mario
- golfe mario

**category:** sports

**platform:** Nintendo Switch

## popularity

**evidence:** 2.48 million copies as of December 31, 2022; unit-sales rank 6 here.

**source:** https://en.wikipedia.org/wiki/List_of_best-selling_Nintendo_Switch_video_games

**as of:** 2022-12

## routing

### genres

- sports
- golf
- party

### keywords

- speed golf
- stamina
- clubs
- spin
- special shots
- battle golf
- par

