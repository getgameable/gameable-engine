# Chained Together

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Friends tethered by a simulated chain coordinate jumps up a towering obstacle course where one slip can drag everyone down.

**core loop:** Agree on a landing, synchronize the jump, manage chain slack and tension, then haul a dangling partner onto the next safe platform.

**template:** obby-race

**template status:** exists

**Base template:** race

**Start instruction:** Start from the race template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** obby

**template fit notes:** Candidate family matches coordinated obstacle traversal; add wrap-aware chains, shared fall consequences, height/time leaderboards, mode-specific recovery and rising lava.

## rules

**objective:** Climb from the bottom of the course to its summit together, completing the ascent as quickly as possible.

**lose conditions:** A fall loses altitude and may pull the whole group down. Beginner checkpoints permit recovery; Normal punishes lost height; Lava mode ends the attempt when rising flames catch the team.

**scoring:** Climb progress and completion time; leaderboards compare climbs. No combat score or consumable lives are required for the base climb.

**round structure:** One long continuous vertical ascent; select Beginner, Normal or Lava before starting. The separately advertised 2v2 race has a 30-minute limit and is outside this card's base rules.

### key mechanics

- Solo or 2-4 players connected by physical chains; do not allow teammates to ignore tether length.
- Chains wrap around platforms, so contact geometry and route choice affect movement and tension.
- A safe player can anchor the group while a hanging partner is recovered; jumping without coordinating can pull an anchor off.
- Course obstacles require traversal timing and coordinated movement across changing platforms and surfaces.
- Beginner supplies checkpoints, Normal emphasizes retaining hard-won height, and Lava adds a continuously rising hazard.
- Local and online co-op are supported; route timing and leaderboard performance give replay goals.
- Leaderboard runs and achievements apply to Normal and Lava; Beginner is the assisted practice option. Chain topology can be an open line or closed loop.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** local or online

**camera:** third-person-follow

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse camera, Space jump, Shift sprint, E pull/recover partner where supported; exact native action bindings unknown.

**gamepad:** Proposed: sticks move/camera, face button jump, shoulder sprint and trigger pull partner; native mapping unknown.

**touch:** Proposed: movement stick, drag camera, jump/sprint/pull buttons and optional jump countdown ping; avoid automatic jumps that break team timing.

**movement:** run/jump/platform traversal constrained by a colliding multi-player chain

**ai:** No autonomous enemy required; moving platforms and rising lava are scripted hazards.

**world:** A tall connected platforming tower with narrow ledges, gaps, moving obstacles, checkpoint locations and a finish at the top.

## ui hud

- Height/progress and elapsed run time
- Difficulty/mode selection
- Teammate identities and visible chain state
- Checkpoint/recovery controls in Beginner
- Lava danger feedback in Lava mode
- Pause, restart and co-op lobby controls
- Completion time and leaderboard screen
- Input prompts and settings

## ui style

**layout:** A compact upper-left stack of white elapsed-time and height readouts is the main persistent overlay; small teammate names float above players. Pull/interaction prompts appear near the linked group, while the actual chain and the drop below carry most state information; there is no standard health, inventory or minimap panel.

**typography:** Simple condensed sans serif, bold white timer/height numerals with dark shadow and uppercase menu headings; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF time, height and name labels
- #222326 translucent pause/menu panels
- #BFC2C4 secondary labels
- #D6AC65 selected menu accents
- #CE5B38 lava-mode danger notices

**screens:**

- Title/host/join: scene backdrop behind straightforward rectangular menu buttons, room lists and session options.
- Character/mode setup: character preview and difficulty choices, including Beginner and Lava modes.
- Start: players appear physically tethered at the bottom with compact run counters.
- Pause/recovery: menu lists resume and save/quit; Beginner offers safe-position/highest-point/checkpoint recovery options.
- Save/load: session rows identify run progress, height/time and participants.
- Fall/failure: camera follows linked bodies down, often continuing the same run; lava defeat/restart is a separate failure case.
- Completion: final destination and run time lead into completion/leaderboard information rather than per-enemy scoring.

**notes:** The visible tether is the strongest UI: slack, tension and teammate position must be readable without invented chain meters; palette values approximate the restrained overlays. Use original characters, ascent geometry, menus, logo and audio.

ui sources: https://www.gameskinny.com/tips/how-to-use-checkpoints-and-save-game-in-chained-together/, https://steamcommunity.com/app/2567870, https://store.steampowered.com/app/2567870/

## juice

- Jump/land: footstep, effort and landing thud accompany body momentum; landing position visibly changes chain slack.
- Chain taut: links straighten and pull bodies off balance with rattling/metal sounds, making another player's mistake physically legible.
- Pull teammate: pull prompt/action reels tension through the chain and shifts the connected bodies with scraping and effort sounds.
- Near fall: the falling player swings beneath the ledge; camera and jangling links communicate danger without a health hit.
- Long fall: height counter rapidly drops as the whole group tumbles; impacts and voice panic dominate rather than a fixed damage-number popup.
- Checkpoint: entering an eligible checkpoint area unlocks recovery and produces a short confirmation/notice in Beginner mode.
- Lava danger: rising bright lava and environmental audio increase urgency; contact/failure leads to a restart decision.
- Completion/confirm: ascent gives way to a finish/time presentation with result audio; ordinary menu selections use modest highlight/click feedback.

**look feel:** Exaggerated ascent from hellish depths through surreal structures; suspense comes from the distance below, audible panic and the visible chain tightening.

**session length:** unknown: a complete climb can vary widely with falls; optional 2v2 race is explicitly 30 minutes

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run continuous timed summit ascent for solo or 2-4 players. Select Beginner checkpoints, Normal altitude-loss consequences or Lava rising-flame failure; no finite lives. Exclude separate 30-minute 2v2 race.
- **name:** GameState; **role:** Shared run timer, height/progress, selected difficulty, open-line/closed-loop chain topology and summit completion.
- **name:** PlayerState; **role:** Connected seat/chain neighbors, grounded/hanging state and mode-dependent checkpoint; completion time instead of combat score.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move/jump with tether-aware limits, coordinate anchoring and recover hanging partners; allocate local controllers separately.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.

### actors

- **name:** PlayerStart; **role:** 1-4 linked ascent starts.
- **name:** PhysicsJoint; **role:** Distance-joint scaffolding between custom chain bodies; full wrapping/tension needs custom solver.
- **name:** MovingPlatform; **role:** Timed course platforms using authored points/seconds/mode.
- **name:** CheckpointVolume; **role:** Beginner recovery checkpoints only; disabled as recovery sources in Normal/Lava.
- **name:** DamageVolume; **role:** Rising flame damage marker controlled by custom Lava rules.
- **name:** BlockingVolume; **role:** Simplified course contact surfaces.
- **name:** TriggerBox; **role:** Height milestones and summit finish.
- **name:** MeshActor; **role:** Fixed course platform art and obstacles.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** physicsJoint; **on:** Custom chain segment actor; **role:** Segment joints; custom chain solver enforces contact/wrap and multi-player tension.
- **name:** carryRiders; **on:** MovingPlatform; **role:** Carry supported players while tether solver applies pulls.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Online player ascent view.

### custom

- **what:** Stable chain simulation wrapping around platform collision, finite tether length, group tension, safe-player anchoring and hanging-partner recovery; support open line or closed loop.; **capability:** networked-grab-constraints
- **what:** Beginner checkpoint recovery, Normal retained altitude loss and Lava attempt-ending rising flames; coordinate group resets and summit finish.; **capability:** round-phase-orchestration
- **what:** Continuously raise Lava hazard over run time.; **capability:** world-calendar-scheduling
- **what:** Shared climb time/height records, Normal/Lava leaderboard submissions and achievements; Beginner remains assisted practice without leaderboard runs.; **capability:** persistent-state
- **what:** Local player input allocation and co-op cameras alongside online play.; **capability:** local-multiplayer-input

**hud:** matchSummary() plus: Height/progress and elapsed run time; Difficulty/mode selection; Teammate identities and visible chain state; Checkpoint/recovery controls in Beginner; Lava danger feedback in Lava mode; Pause, restart and co-op lobby controls; Completion time and leaderboard screen; Input prompts and settings

**level:** src/level.json places 1-4 PlayerStart, fixed BlockingVolume/MeshActor course, MovingPlatform, Beginner CheckpointVolume, summit TriggerBox, Lava DamageVolume and chain joint scaffolding; custom segment bodies/solver implement wrapping. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Four-player realtime movement and tightly synchronized chain constraints; authoritative falls and recovery, stable contact resolution and shared timer/checkpoints.

**ip note:** Avoid Chained Together title, original hell-to-heaven course, character models, costumes, props and audio; build original tethered traversal challenges.

## gsplat fit

**score:** 4

**why:** A captured ruin gives height and ledges context, but the extreme vertical course and wrapping chain need substantial authored geometry.

**adaptation:** Capture a quarry, tower or multilevel ruin and connect real surfaces with mesh platforms; use simplified collision and a physical tether over the visual capture.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- PlayerStart
- PhysicsJoint
- MovingPlatform
- CheckpointVolume
- DamageVolume
- BlockingVolume
- TriggerBox
- MeshActor
- physicsJoint
- carryRiders
- cameraComponent
- characterMovement

### missing

- Stable chain simulation wrapping around platform collision, finite tether length, group tension, safe-player anchoring and hanging-partner recovery; support open line or closed loop.
- Beginner checkpoint recovery, Normal retained altitude loss and Lava attempt-ending rising flames; coordinate group resets and summit finish.
- Continuously raise Lava hazard over run time.
- Shared climb time/height records, Normal/Lava leaderboard submissions and achievements; Beginner remains assisted practice without leaderboard runs.
- Local player input allocation and co-op cameras alongside online play.

## capabilities missing

- camera-control-modes
- local-multiplayer-input
- mutable-world-collision
- networked-grab-constraints
- objective-scoring
- persistent-state
- round-phase-orchestration
- specialized-traversal
- survival-hazard-systems
- tactical-status-ui

**id:** chained-together

## aliases

- chained
- chain together
- chained toghether
- chainedtogether
- encadenados
- acorrentados
- only up with chains

**category:** friendslop

**platform:** Steam; base 1-4-player cooperative climb

## popularity

**evidence:** 94,480 all-time peak concurrent Steam players, 26 June 2024; rank 12 of this selection by Steam peak

**source:** https://steamdb.info/app/2567870/charts/

**as of:** 2026-10

## routing

### genres

- platformer
- coop
- party

### keywords

- chain
- tether
- climb
- height
- synchronized jumps
- lava
- checkpoints

