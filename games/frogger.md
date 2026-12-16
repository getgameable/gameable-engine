# Frogger

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Hop across traffic and a river to fill five safe homes.

**core loop:** Wait for a traffic gap, hop across lanes, ride moving logs and turtles, enter an empty home before timeout.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** obby

**template fit notes:** Candidate family, not built: supplies obstacle traversal, moving platforms and lethal volumes. Add discrete four-way hops, lane conveyors, timed submergence and five occupied goals; do not use race template checkpoints as substitutes.

## rules

**objective:** Fill all five homes to advance to harder crossing.

**lose conditions:** Vehicle, hostile animal, water, submerged turtle, drifting offscreen, occupied/blocked home or timeout costs frog; no frogs ends run.

**scoring:** New forward progress 10 per row (maximum 100 per home); home 50; fly 200; lady frog delivered 200; five homes 1,000. Time bonus 10 per displayed remaining unit; exact real-second conversion unknown because references conflict. Arcade bonus-life default unknown; operator setting must be verified.

**round structure:** 1981 arcade: five distinct home arrivals clear level; reaching home or dying resets per-frog timer. Difficulty rises with relief after five levels. Lives configurable 3/5/7. Timer duration unknown: Wikipedia reports 30 real seconds/60 ticks; Arcade Italia says 60 seconds.

### key mechanics

- Four-way single-cell hops; no dedicated jump button or diagonal movement.
- Lower five traffic lanes, safe central median, upper five river lanes and five separated homes.
- Logs/turtles carry frog laterally between hops; turtle groups periodically dive. River itself is fatal.
- Alligator backs can be ridden but jaws kill; snakes/otters and home alligators add hazards.
- Lady frog can be picked up from log and carried home; fly bonus occupies a home temporarily.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** top-down

## controls

**keyboard mouse:** Four arrow keys one hop per press

**gamepad:** D-pad four-way hops

**touch:** Four-way swipe or four large buttons

**movement:** grid hops plus moving-platform drift

**ai:** Vehicles and floating supports follow lane paths; turtles dive; timed animal and bonus spawning.

**world:** Bounded road/median/river crossing with five home slots at top.

## ui hud

- 1UP/2UP scores
- High score
- Frogs remaining
- Level icons
- TIME countdown bar
- Filled home slots
- Bonus/time score popups
- Attract/instructions and credit/start screen
- Game-over and high-score display

## ui style

**layout:** 1-UP and HI-SCORE with white numeric scores sit above the home bank; 2-UP appears for alternating play. Reserve frogs are bottom-left; a long green TIME bar runs across the lower-right margin with small round indicators nearby, leaving road and river unobstructed.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF score digits and TIME label
- #FF0000 score headings
- #00FF00 remaining-time bar and reserve frogs
- #FFFF00 round/bonus accents
- #000000 score margin

**screens:**

- Title/instructions: large green title and multicoloured uppercase crossing instructions on black.
- Start: PLAYER ONE/ready-style announcement precedes the live crossing board.
- Home/round clear: frogs fill five top slots, time bonus is credited, then the next board starts.
- Game over: centred GAME OVER over the crossing field before attract resumes; no native pause or initials-entry table.

**notes:** The shrinking bottom time strip and visible occupied homes provide almost all progress feedback; palette is approximate. Replace frog/car/log sprites, title, exact road layout and familiar melodies.

ui sources: https://strategywiki.org/wiki/Frogger/Gameplay, https://investors.bxp.com/static-files/4c1e867d-baa2-4549-92aa-9d8e79751676

## juice

- Hop: a single grid jump with a short plopping electronic note.
- Home reached: frog settles into a top slot, short success phrase plays and a fresh frog appears below.
- Fly/lady bonus: pickup or escorted arrival earns bonus numerals with a bright cue.
- Traffic death: frog becomes a flattened/death sprite and the cheerful loop breaks for a failure sound.
- Water death: splash/drowning animation and descending electronic effect.
- Time running low: shrinking time strip and warning sound prompt urgency.
- Five homes: board pauses, completion music plays and a new, harder arrangement begins.

**look feel:** Cheerful melodies over dangerous timing, readable opposing traffic and lively river.

**session length:** unknown; survival time depends on skill and operator settings; no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs hop, home arrival, death and level clear; resets the per-frog clock, advances at 5 occupied homes and applies the configured 3/5/7 life stock.
- **name:** GameState; **role:** Publishes phase, level, frog clock, 5 home occupancies, lane/dive phases, high score and credits.
- **name:** PlayerState; **role:** Keeps each alternating seat’s score, frogs remaining, furthest row and carried lady-frog status.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Converts four-way input into single-cell hop requests; rejects diagonal input and repeated hops while airborne.
- **name:** CharacterActor; **derive:** defineActor; **role:** Presents the frog’s hop, facing, landing, carried bonus and death state on moving supports.
- **name:** AIController; **derive:** defineAIController; **role:** Coordinates road traffic, turtle dives, alligator jaws, snakes, otters and temporary home hazards.

### actors

- **name:** PlayerStart; **role:** Marks the frog restart position at the bottom after death or home arrival.
- **name:** MovingPlatform; **role:** Moves logs, turtle groups and alligator backs across the 5 river lanes; support validity follows dive and jaw states.
- **name:** TriggerBox; **role:** Marks 5 home entrances, river bounds and moving lethal contacts for landing validation.
- **name:** TargetPoint; **role:** Marks the 5 home centers and lane entry/exit positions.
- **name:** MeshActor; **role:** Draws road vehicles and river animals at lane-controller positions.
- **name:** Pickup; **role:** Reports lady-frog collection and temporary home-fly collection to carried-bonus and scoring state.
- **name:** CameraActor; **role:** Frames all 5 road lanes, the median, 5 river lanes and 5 homes overhead.

### components

- **name:** gridMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and grounded NPC/enemy walkers tile by tile with collision: 'Pawn'; reserve occupied/destination tiles and bump on blocked steps. See docs/recipes/move-on-a-grid.md. Custom hop input requests one step per press; carryRiders supplies moving-support drift and custom rules judge traffic/water landings.
- **name:** carryRiders; **on:** MovingPlatform; **role:** Carries a supported frog laterally; the hop controller reconciles support velocity and removes support when turtles dive.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays hop, traffic death, splash, countdown warning, home arrival and five-home completion cues.
- **name:** worldWidget; **on:** Player CharacterActor; **role:** Displays home, fly, lady-frog and remaining-time point awards at the frog’s landing position.

### custom

- **what:** Request one gridMovement step per hop input; customize hop animation, moving-support attachment and lethal unsupported landings.; **capability:** grid-wrapping-movement
- **what:** Drives lane traffic, turtle dives, hostile animals and home occupancy validation.; **capability:** configurable-content-tables
- **what:** Coordinates per-frog countdowns, progress awards and five-home level progression.; **capability:** round-phase-orchestration

**hud:** Scores/frogs read PlayerState.score/PlayerState.frogs; high score/credits read GameState.highScore/GameState.credits; level icons read GameState.level; TIME reads GameState.frogTime; home slots read GameState.homes; award popups read GameState.lastAward; instructions/start/game-over screens read GameState.phase.

**level:** src/level.json places 1 overhead CameraActor, 1 PlayerStart, 5 home TargetPoints and 5 home TriggerBoxes across 5 road and 5 river lanes with 1 median; lane markers, MovingPlatforms, hazard TriggerBoxes, animal/vehicle meshes and bonus Pickup counts are layout-dependent and unspecified. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none for original local play; separate score/life state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Frogger names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 5

**why:** Captured roads and streams naturally support crossing hazards and animated characters.

**adaptation:** Use captured park-road and creek scenery with original hopping avatar; overlay exact lane collision, floating platforms and overhead camera.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- MovingPlatform
- TriggerBox
- TargetPoint
- MeshActor
- Pickup
- CameraActor
- carryRiders
- audioComponent
- worldWidget
- gridMovement

### missing

- Implements discrete hops, moving-support attachment and lethal unsupported landings.
- Drives lane traffic, turtle dives, hostile animals and home occupancy validation.
- Coordinates per-frog countdowns, progress awards and five-home level progression.

## capabilities missing

- configurable-content-tables
- grid-wrapping-movement
- mutable-world-collision
- objective-scoring
- round-phase-orchestration

**id:** frogger

## aliases

- frogger arcade
- frog crossing
- ranita
- sapo atravessando
- cross the road like frogger

**category:** arcade

**platform:** Arcade cabinet; original version specified in rules

## popularity

**evidence:** Over $135 million in US cabinet sales for Sega/Gremlin, reported by Frogger article; revenue is hardware sales, not coin drop or home-game sales.

**source:** https://en.wikipedia.org/wiki/Frogger

**as of:** 2026-10

## routing

### genres

- obstacle
- arcade

### keywords

- frog
- traffic
- river
- logs
- crossing
- hop

