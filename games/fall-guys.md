# Fall Guys

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A crowd of clumsy contestants races and survives elimination obstacle rounds until one wins the final.

**core loop:** Run through a moving obstacle, jump and dive across a gap, recover from a collision and hurry to qualify ahead of the cutoff.

**template:** obby-race

**template status:** exists

**Base template:** race

**Start instruction:** Start from the race template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** race

**template fit notes:** Existing race supplies checkpoint obstacle traversal for 12 players; extend to 32, add qualify caps, dive/grab/ragdoll collisions, survival rounds and a multi-round elimination controller.

## rules

**objective:** Qualify through elimination rounds and win the final by its stated race or survival condition.

**lose conditions:** Fail the qualification cutoff, hit an elimination surface in a survival round or lose the final; ordinary race falls often respawn at a checkpoint instead of eliminating immediately.

**scoring:** Race rounds use finish order and a qualification cap; survival rounds use remaining contestants or a timer. Final victory awards the show win; cosmetics/progression are outside match scoring.

**round structure:** Documented May 2024 Knockout baseline: 32 entrants and 3 rounds. Live playlists change; this is not a claim that every October 2026 mode has this structure.

### key mechanics

- Move, jump, dive and grab are the core actions; bodies collide and temporarily tumble.
- Race courses combine checkpoints, moving barriers, rotating sweepers, launchers and narrow routes.
- A grab can hold an opponent briefly or grip a ledge; mistimed physical contact can ruin both players' runs.
- Survival stages remove contestants for falling into slime or another lethal boundary.
- Only a specified subset qualifies from early rounds; the final changes from qualifying to selecting the winner.
- Friends can queue together and squad playlists aggregate team performance; this card's base rebuild is individual Knockout.

## players

**min:** 5

**max:** 32

**mode:** party

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, mouse camera, Space jump, Ctrl dive, Shift grab; bindings are remappable.

**gamepad:** Left stick move, right stick camera, A/Cross jump, X/Square dive, RT/R2 grab.

**touch:** Virtual stick, drag camera and three large jump/dive/grab buttons; keep landing zones visible above the thumb controls.

**movement:** run/jump/dive/grab with recoverable ragdoll tumbles and checkpoint respawn

**ai:** No opponent AI required; rotating, swinging and timed obstacles run scripted motion.

**world:** Linear obstacle race tracks and enclosed survival arenas, separated by qualification and final screens.

## ui hud

- Round objective and controls prompt
- Qualified count versus available places
- Round countdown when applicable
- Elimination or qualification banner
- Spectator target and exit prompt
- Between-round surviving-player presentation
- Winner celebration and progression results
- Party roster, playlist selection, cosmetics and settings

## ui style

**layout:** Rounded objective capsule sits top-left and qualified/eliminated count sits top-right, with round timer only when relevant. A small marker identifies the player in the crowd; huge centre-spanning result banners temporarily dominate the screen, while ordinary running has no health/ammo-style panel.

**typography:** Extra-bold rounded geometric sans serif, uppercase/italic display words, white fill with thick colored outline and drop shadow; Google Font: Fredoka.

**palette:**

- #FFFFFF objective text and counters
- #F351AD hot-pink banners and selections
- #26C9E4 cyan qualification/panel accents
- #27244B dark-purple backing
- #F3C743 winner/reward emphasis

**screens:**

- Home/party: central character pedestal, colorful tabs, party slots and a large Play tile.
- Round intro: course flyover with round title, objective and controls in bright rounded panels.
- Ready: oversized countdown numbers and Go text animate in front of the start line.
- Qualification/elimination: enormous cyan/pink outlined word on a full-width patterned strip.
- Between rounds: surviving contestants appear in a grid of cubbies; eliminated ones drop away before next-round selection.
- Spectate/pause: target name and cycle/exit prompts; simple colorful settings overlay.
- Winner/results: winner celebration on a podium, crown/gold treatment and progression/reward cards.
- Customization/shop/pass: large cosmetic preview, rounded tile grids, currency counters and reward track.

**notes:** Broadcast-like rounded capsules, pink/cyan result strips and bouncy typography are crucial; seasonal menus change. Invent contestants, course layouts, icons, celebration animations and music without copying beans, crowns or branding.

ui sources: https://annirunge.squarespace.com/game-ui-portfolio, https://fallguysultimateknockout.fandom.com/wiki/Round_Over_Screen, https://store.steampowered.com/app/1097150/

## juice

- Countdown: large numbers pop one after another with pitched beeps; Go arrives with a brighter start cue.
- Jump/dive/land: squashy body motion, small puffs and rubbery foot/impact sounds reinforce the bounce.
- Obstacle hit: character flops into a spinning ragdoll with a cartoon whack and vocal squeak.
- Fall/respawn: falling yell and quick reposition at a checkpoint keep race momentum; no persistent damage bar.
- Qualify: large cyan/pink banner sweeps in with a celebratory sting as the player crosses the goal.
- Eliminate: pink/cyan failure banner and lower result cue interrupt play, then spectator controls appear.
- Round cull: eliminated avatars tumble out of the between-round grid with comic motion and sound.
- Win/rewards: confetti, podium performance and fanfare lead into ticking progression and reward-card reveals.

**look feel:** Bright inflatable television obstacle show, bouncy silhouettes, readable hazard colors and comic impacts; fairness depends on readable motion despite crowd chaos.

**session length:** unknown: documented baseline is 3 rounds; no verified typical real-time duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Use the documented May 2024 individual Knockout baseline: 32 entrants and 3 rounds. Race finish order/cap or survival timer selects qualifiers; final selects the show winner. Friends may queue together; squad scoring is outside this base rebuild.
- **name:** GameState; **role:** Round index, current stage, qualification cap, finish order, timer and surviving contestant set; no claim that all live playlists use this baseline.
- **name:** PlayerState; **role:** Qualification/elimination, checkpoint, tumble/recovery and grab state; cosmetics/progression do not affect match score.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, jump, dive and hold grab for brief opponent contact or ledge grip; spectate after elimination.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** Spectator; **role:** Eliminated players watch remaining contestants until show result.

### actors

- **name:** PlayerStart; **role:** 32 starting-grid positions.
- **name:** CheckpointVolume; **role:** Ordered race checkpoints; ordinary race falls respawn at the latest checkpoint.
- **name:** KillVolume; **role:** Race falls route to checkpoint; survival boundaries require custom permanent elimination policy.
- **name:** MovingPlatform; **role:** Moving barriers and platforms with authored points, seconds and loop/pingPong mode.
- **name:** JumpPad; **role:** Course launchers with authored launch velocity.
- **name:** TriggerBox; **role:** Finish line and survival safety detection.
- **name:** BlockingVolume; **role:** Invisible lane boundaries and narrow-route collision.
- **name:** MeshActor; **role:** Fixed course art and obstacles.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md. Use it while grounded and under locomotion control; custom ragdoll/knockback states hand off to physics and restore it on recovery.
- **name:** rotatingMovement; **on:** Custom sweeper actor; **role:** Visual sweep rotation; custom collider update keeps contacts aligned.
- **name:** carryRiders; **on:** MovingPlatform; **role:** Carry contestants on translating platforms.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Race player view.

### custom

- **what:** 32-player interest management and race state replication beyond the 12-seat race template.; **capability:** large-session-streaming
- **what:** Authoritative body collision, temporary tumbles and recovery transitions.; **capability:** ragdoll-recovery
- **what:** Brief opponent holds, ledge grip and coordinated grab ownership.; **capability:** networked-grab-constraints
- **what:** Qualification caps, 3-round elimination bracket, checkpoints versus survival elimination and final race/survival win rules.; **capability:** round-phase-orchestration
- **what:** Rotating sweeper collision and survival arena obstacle contacts synchronized with movement.; **capability:** mutable-world-collision

**hud:** matchSummary() plus: Round objective and controls prompt; Qualified count versus available places; Round countdown when applicable; Elimination or qualification banner; Spectator target and exit prompt; Between-round surviving-player presentation; Winner celebration and progression results; Party roster, playlist selection, cosmetics and settings

**level:** src/level.json places 32 PlayerStart, course MeshActor/BlockingVolume, race CheckpointVolume, fall KillVolume, finish TriggerBox, JumpPad launchers and MovingPlatform; custom rotating sweepers supply moving collision. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 32-player realtime movement and body contacts, authoritative qualification order, synchronized moving hazards, checkpoint respawns and eliminated-player spectating.

**ip note:** Avoid Fall Guys name, bean characters, crowns/branding, course layouts, music and obstacle artwork; use an original outdoor game-show setting.

## gsplat fit

**score:** 3

**why:** A captured environment can host courses, but the original depends on artificial clean silhouettes, moving geometry and simplified collision rather than photographic clutter.

**adaptation:** Capture a playground or sports venue; overlay bright mesh platforms, padded moving hazards and clear checkpoint markers using simple invisible collision.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- CheckpointVolume
- KillVolume
- MovingPlatform
- JumpPad
- TriggerBox
- BlockingVolume
- MeshActor
- rotatingMovement
- carryRiders
- cameraComponent
- characterMovement

### missing

- 32-player interest management and race state replication beyond the 12-seat race template.
- Authoritative body collision, temporary tumbles and recovery transitions.
- Brief opponent holds, ledge grip and coordinated grab ownership.
- Qualification caps, 3-round elimination bracket, checkpoints versus survival elimination and final race/survival win rules.
- Rotating sweeper collision and survival arena obstacle contacts synchronized with movement.

## capabilities missing

- large-session-streaming
- mutable-world-collision
- networked-grab-constraints
- objective-scoring
- ragdoll-recovery
- round-phase-orchestration

**id:** fall-guys

## aliases

- fall guys ultimate knockout
- fallguys
- fall guy
- bean game
- party obstacle battle royale
- a game like fall guys

**category:** friendslop

**platform:** Steam legacy owners only: delisted for new Steam users in June 2022; new PC players use Epic Games Store. Card specifies the documented May 2024 Knockout ruleset.

## popularity

**evidence:** 172,213 all-time peak concurrent Steam players, 22 August 2020; historical Steam audience, not current cross-platform population; rank 7 of this selection by Steam peak

**source:** https://steamdb.info/app/1097150/charts/

**as of:** 2026-10

## routing

### genres

- racing
- party
- platformer

### keywords

- obstacles
- qualify
- elimination
- dive
- grab
- checkpoints
- survival final

