# Human: Fall Flat

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Wobbly humans solve physical escape puzzles by independently grabbing with each hand and dragging the world into useful arrangements.

**core loop:** Grab a ledge or box, swing or haul it into position, pull a lever with a friend and stumble through the newly opened route.

**template:** obby-race

**template status:** exists

**Base template:** race

**Start instruction:** Start from the race template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** sandbox-physics

**template fit notes:** Candidate family supplies object manipulation and emergent interactions; add goal-directed puzzle chains, independent ragdoll hands, checkpoint resets and level exits.

## rules

**objective:** Reach a level's exit by solving environmental physics obstacles; many puzzles allow multiple routes or improvised solutions.

**lose conditions:** Falling out of the level returns the player at a checkpoint; the base puzzle loop does not consume a finite stock of lives or eliminate friends.

**scoring:** Level and checkpoint completion; no required competitive score. Achievements and optional challenges are secondary.

**round structure:** Independent dream levels composed of sequential puzzle areas and checkpoints; continue or select another level after escape.

### key mechanics

- Solo or up to 8 players online; two-player local play is a separate supported option.
- Left and right hands grab independently while held; camera aim raises or lowers the arms and changes leverage.
- Pull the body upward by gripping a reachable ledge and changing posture/camera direction rather than pressing an automatic mantle button.
- Drag crates onto pressure plates, move platforms, operate machinery and use swinging objects to open paths.
- Players can grip each other, producing ladders, rescues and accidental chains of falling bodies.
- Physics props remain in the world rather than being abstract inventory items; checkpoint resets prevent permanent dead ends.

## players

**min:** 1

**max:** 8

**mode:** coop

**local or online:** online; separate 2-player local split-screen

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, mouse camera/arm aim, Space jump, hold left/right mouse for corresponding hand grip; exact collapse binding unknown.

**gamepad:** Left stick move, right stick camera/arm aim, A jump, LT left arm, RT right arm, X collapse on Xbox layout.

**touch:** Proposed: virtual move stick, drag camera/arm aim, independent hold buttons for each hand and a jump button.

**movement:** walk/jump with active ragdoll, independent arm grips, swinging, dragging and body leverage

**ai:** No autonomous opponents are required for the core environmental puzzle loop.

**world:** Floating dream levels: linked rooms, cliffs and machinery with physical gates, alternate routes and checkpoint zones.

## ui hud

- Minimal in-play display without a required score, health or stamina bar
- Contextual tutorial prompts
- Checkpoint/save feedback
- Lobby roster and invitations
- Level select and workshop browsing
- Character painting/costume customization
- Pause/settings and checkpoint restart
- Level-completion transition

## ui style

**layout:** Normal play leaves the screen almost entirely empty: no standard score, health, stamina, minimap or inventory strip. Temporary tutorial/controller prompts and small checkpoint/save messages sit at the margins, leaving the full third-person body, hands and puzzle props as the main information; multiplayer names appear when relevant.

**typography:** Large light-to-regular plain sans serif, simple mixed-case menu labels and modest white prompts with dark shadow; Google Font: Open Sans.

**palette:**

- #FFFFFF menu labels and prompts
- #2A2D30 translucent pause backing
- #A8ADB0 secondary/disabled text
- #D8E9EE pale menu panels and selection surfaces

**screens:**

- Title/main menu: soft sky/dreamscape backdrop with large sparse text options.
- Level select: horizontal/grid thumbnails of dream levels, plus workshop browsing where supported.
- Tutorial: picked-up instructional devices introduce movement/grabbing with voice narration and brief visual control hints.
- Pause: sparse list for resume, checkpoint restart, settings and exit over the current scene.
- Customization: rotatable character preview with paint/costume tools and simple category controls.
- Multiplayer lobby: host/join listings, player roster and invitation/session settings.
- Checkpoint restart: quick relocation/fall-in at the latest checkpoint rather than a life-loss screen.
- Level completion: drop through an exit into the next dream/loading transition; no conventional score tally or high-score entry.

**notes:** The absence of a persistent HUD is a defining reference: show hand attachment and physical motion directly. Use original human designs, puzzle layouts, costume art, title treatment, narration and soundtrack.

ui sources: https://www.trueachievements.com/game/Human-Fall-Flat/walkthrough/2, https://steamcommunity.com/app/477160/discussions/0/353916981476822180/, https://store.steampowered.com/app/477160/

## juice

- Grab: raised hand sticks to a contacted surface; arm stretches and body weight hang visibly, with soft contact sounds.
- Drag/lift: object scrapes/clunks and the ragdoll leans against its mass rather than displaying strength numbers.
- Jump/land: floppy limbs lag behind the torso, then compress and tumble on landing with a soft thud.
- Fall: body pinwheels through empty space and is returned from above near a checkpoint; there is no damage-meter subtraction.
- Puzzle mechanism: lever, door, cable or machine visibly moves with mechanical sounds, making success readable in the world.
- Tutorial pickup: instructional device triggers narrated guidance and contextual controls without adding a permanent HUD.
- Checkpoint: a brief save/checkpoint notice confirms progress; presentation remains quieter than a level-clear fanfare.
- Exit/confirm: entering the goal leads to a falling transition; menu selections use a modest highlight/click rather than an arcade reward burst.

**look feel:** Soft simplified dreamscapes and blank floppy humans; comedy comes from effort, hand attachment and barely controlled momentum rather than fast combat.

**session length:** unknown: level solve time varies by puzzle familiarity; no typical duration verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Run independent dream puzzle levels for 1-8 online players or separate 2-player local play; advance checkpoints and exit, then select/continue level. Falls respawn without finite lives or eliminating friends.
- **name:** GameState; **role:** Shared puzzle dependencies, machinery state, checkpoint completion and level exit; achievements/optional challenges are secondary, with no required competitive score.
- **name:** PlayerState; **role:** Checkpoint, left/right hand grip ownership and optional challenge/achievement progress.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Independently hold each hand to grab, aim camera to raise/lower arms, change posture to pull body up, move/jump and release.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.

### actors

- **name:** PlayerStart; **role:** Online seats up to 8 or 2 local seats.
- **name:** PhysicsJoint; **role:** Hinge/slider/point joints for machinery using actorA/actorB custom dynamic bodies.
- **name:** Interactable; **role:** Machinery activation endpoints; custom puzzles consume interactions.
- **name:** Door; **role:** Kinematic doors opened by puzzle completion.
- **name:** MovingPlatform; **role:** Authored moving platforms with points/seconds/mode.
- **name:** CheckpointVolume; **role:** Ordered puzzle-area respawns.
- **name:** KillVolume; **role:** Falls invoke checkpoint respawn, no life decrement.
- **name:** TriggerBox; **role:** Pressure plate occupancy and level exit bounds.
- **name:** MeshActor; **role:** Fixed dream-level shell; movable crates require custom rigid bodies.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md. Use it while grounded and under locomotion control; custom ragdoll/knockback states hand off to physics and restore it on recovery.
- **name:** physicsJoint; **on:** Custom hand actor; **role:** Grip joint to a prop, ledge or other player; custom solver manages shared ownership.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Camera direction drives independent arm targets.
- **name:** carryRiders; **on:** MovingPlatform; **role:** Carry supported bodies on translating platforms.

### custom

- **what:** Active ragdoll locomotion, camera-directed arm reaching and posture-driven body pull-up instead of automatic mantle.; **capability:** ragdoll-recovery
- **what:** Independent held left/right grips, shared prop handling, player chains and stable multi-body ownership/constraints.; **capability:** networked-grab-constraints
- **what:** Dynamic crates, swinging props and machinery remain physical world bodies rather than abstract inventory.; **capability:** mutable-world-collision
- **what:** Pressure plate/door/machinery dependencies, alternate solutions, exit checks and checkpoint resets preventing permanent dead ends.; **capability:** mission-puzzle-graphs
- **what:** Two local controllers, split-screen views and separate hand inputs; support independent online players up to 8.; **capability:** local-multiplayer-input

**hud:** matchSummary() plus: Minimal in-play display without a required score, health or stamina bar; Contextual tutorial prompts; Checkpoint/save feedback; Lobby roster and invitations; Level select and workshop browsing; Character painting/costume customization; Pause/settings and checkpoint restart; Level-completion transition

**level:** src/level.json places fixed shells, PlayerStart, checkpoint/fall volumes, pressure/exit TriggerBox, Door, MovingPlatform and machine Interactable/joints; custom dynamic crates/swinging props and ragdoll bodies fill puzzle areas. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Eight-player realtime ragdoll and object physics, synchronized hand joints and moving mechanisms, authoritative checkpoints and reliable recovery of stuck puzzle states.

**ip note:** Avoid Human: Fall Flat title, Bob design, original dream levels, costumes and soundtrack; use original humans and physical puzzle arrangements.

## gsplat fit

**score:** 4

**why:** Ruins and industrial captures suit physical puzzles, but much of the interactive scenery must move and cannot be baked into the splat.

**adaptation:** Capture a courtyard or factory shell; build all crates, gates, planks and machines as separate physics meshes with invisible clean collision under static scenery.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- PlayerStart
- PhysicsJoint
- Interactable
- Door
- MovingPlatform
- CheckpointVolume
- KillVolume
- TriggerBox
- MeshActor
- physicsJoint
- cameraComponent
- carryRiders
- characterMovement

### missing

- Active ragdoll locomotion, camera-directed arm reaching and posture-driven body pull-up instead of automatic mantle.
- Independent held left/right grips, shared prop handling, player chains and stable multi-body ownership/constraints.
- Dynamic crates, swinging props and machinery remain physical world bodies rather than abstract inventory.
- Pressure plate/door/machinery dependencies, alternate solutions, exit checks and checkpoint resets preventing permanent dead ends.
- Two local controllers, split-screen views and separate hand inputs; support independent online players up to 8.

## capabilities missing

- authoritative-network-validation
- camera-control-modes
- local-multiplayer-input
- mission-puzzle-graphs
- networked-grab-constraints
- ragdoll-recovery

**id:** human-fall-flat

## aliases

- human fall flat
- humanfallflat
- hff
- human falls flat
- human fall
- ragdoll co op puzzle

**category:** friendslop

**platform:** Steam; also consoles/mobile; card uses Steam's 8-player online limit

## popularity

**evidence:** 127,517 all-time peak concurrent Steam players, 4 April 2020; rank 9 of this selection by Steam peak

**source:** https://steamdb.info/app/477160/charts/

**as of:** 2026-10

## routing

### genres

- puzzle
- coop
- physics

### keywords

- ragdoll
- independent hands
- grab
- climb
- crates
- levers
- checkpoints

