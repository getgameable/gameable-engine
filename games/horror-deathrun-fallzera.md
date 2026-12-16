# HORROR DEATHRUN

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A horror-themed obstacle course advertising more than four hundred stages and cosmetic visual rewards.

**core loop:** Read an obstacle, time the movement, jump through it and continue to the next stage; exact checkpoint cadence unknown.

**template:** obby-race

**template status:** exists

**Base template:** race

**Start instruction:** Start from the race template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** obby

**template fit notes:** Obby is the core staged traversal family; add horror lighting and cosmetics. A horror-coop template would incorrectly imply scavenging and monsters.

## rules

**objective:** Complete the deathrun course.

**lose conditions:** Failure/retry rules unknown; do not assume a life limit or a particular checkpoint system.

**scoring:** Course completion/progress; stage count advertised as 400+; exact timer, death score and reward thresholds unknown.

**round structure:** Long staged traversal course; source does not establish total rounds or typical completion time.

### key mechanics

- Advertised as Horror Deathrun 400+.
- Traversal is tagged parkour/deathrun/survival.
- Custom visual-effect heads and trails are advertised.
- Multiplayer capacity 16; proximity chat listed.
- Specific hazards, damage values and checkpoint positions are unknown.

## players

**min:** unknown

**max:** 16

**mode:** solo

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Authored horror-themed obstacle sequence; exact obstacle order/layout unknown.

## ui hud

- Proposed HUD: current stage/total, next-stage marker, retry/checkpoint feedback, run timer and deaths if enabled, effects/trails selection, completion screen. Original HUD unknown.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** The course should remain visually dominant, with typical Creative deathrun stage/checkpoint information at the upper edge and local directional/checkpoint markers in the world. A compact effects selection overlay supports the documented custom heads and trails; exact stage counter, timer/death counters and native HUD visibility are unverified, so these positions are a plausible layout rather than observed custom coordinates.

**typography:** Heavy condensed sans serif, white outlined stage/instruction text against dark scenes; horror-style accent lettering should be limited to headings; Google Font: Oswald.

**palette:**

- #FFFFFF instructions and stage labels (approximate)
- #1D1728 dark overlay backing (approximate)
- #E68237 Halloween/active accents (approximate)
- #B166D5 cosmetic/trail selection accents (approximate)
- #DB4949 hazard/close emphasis (approximate)

**screens:**

- Course entry: brief Horror Deathrun instructions leading directly onto the obstacle route; listing advertises 400+ stages.
- Traversal/checkpoint: compact stage/progress information and world-space route cues; exact HUD unverified.
- Effects selection: custom VFX head/trail choices, with equipped preview/state; menu grid/list design unverified.
- Death/retry: native elimination and quick checkpoint/course recovery typical of deathruns; precise checkpoint policy and card styling unverified.
- Completion: route-finish acknowledgement, but no verified detailed time/death-results leaderboard.
- Pause/settings: Fortnite system overlay; a separate monster-hunt inventory, health-drain horror interface or high-score entry is not documented.

**notes:** This is a long obstacle course with horror dressing and cosmetic trails/heads, not a verified pursuit-monster game. Custom HUD/audio and the approximate palette need cautious interpretation; exclude Fallzera branding, Fortnite assets, KPop Demon Hunters characters/art and licensed music.

ui sources: https://fortnite.gg/island/3790-5254-6852, https://fortnite-maps.com/map/horror-deathrun-3790-5254-6852

## juice

- Jump/land: native movement animation and contact sounds keep the parkour readable; custom cosmetics may leave a visible trail.
- Cross stage boundary: typical deathrun feedback is a brief progress/checkpoint acknowledgement; this island's exact animation and sound are unverified.
- Touch lethal obstacle: abrupt native elimination feedback interrupts movement; do not assume a bespoke horror jumpscare.
- Retry: quick return to an allowed restart point keeps attempts short; exact delay and reset sound unverified.
- Equip trail: particles follow the moving avatar, visibly confirming the cosmetic selection; a unique equip sound is unverified.
- Equip head effect: VFX change around the avatar head while course play remains visible; the original listing confirms these cosmetic effects.
- Reach finish: completion acknowledgement is plausible after the long course, but confetti, medal sounds and result timing are not documented.

**look feel:** Horror dressing over approachable-to-master platforming; source advertises custom trails/heads, not a verified monster AI loop.

**session length:** 26.5 minutes observed average session time in the retrieved Fortnite.GG island-page snapshot; round/completion duration unknown. This is a changing analytics metric, not a prescribed game timer.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 16 independent players completing a 400+ stage horror traversal course. Stage/final triggers advance progress. Retry, checkpoint, life limit and timer policy stay unconfigured until verified.
- **name:** GameState; **role:** Shared authored stage definitions and course availability; no assumed finite round clock.
- **name:** PlayerState; **role:** Current stage/completion progress and selected cosmetic head/trail; no assumed death score or checkpoint save.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Course entry starts for up to 16 seats; no presumed checkpoint positions.
- **name:** MeshActor; **role:** Authored horror obstacle sequence with collision proxies matched to playable surfaces.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** TriggerBox; **role:** Stage entry/completion markers and authored hazard reports; no invented damage or retry outcome.
- **name:** AmbientSound; **role:** Original looping horror ambience using sound manifest IDs, looping=true and an authored volume.
- **name:** PostProcessVolume; **role:** Horror scene grading with features.vfx enabled; unbound or authored halfExtents and supported bloom/vignette/tint settings.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** particleEffect; **on:** CharacterActor (player cosmetic attachment); **role:** Selected original head/trail cosmetic VFX; selection comes from custom inventory, with no assumed unlock threshold.

### custom

- **what:** Authored 400+ stage order, hazard references and completion gates; exact count/layout unknown.; **capability:** configurable-content-tables
- **what:** Failure/retry/checkpoint policy hook; unresolved and not assigned a life limit or assumed checkpoint recovery.; **capability:** round-phase-orchestration
- **what:** Head/trail effect inventory and unlock/selection state; unlock prices/conditions unknown.; **capability:** inventory-ownership
- **what:** Apply original cosmetic head/trail attachments to player representation.; **capability:** avatar-customization
- **what:** Proximity voice policy for the advertised multiplayer chat.; **capability:** voice-chat-policies
- **what:** Scale room replication to 16 players across the long course.; **capability:** large-session-streaming

**hud:** matchSummary() course progress/completion summary plus current stage out of the authored 400+ sequence and head/trail selection; timer, lives and checkpoint indicators await verified rules.

**level:** src/level.json places 400+ authored stage regions with MeshActors/BlockingVolumes, stage TriggerBoxes, entry PlayerStarts, AmbientSound and PostProcessVolume. Exact obstacle sequence is unknown; no automatic checkpoint or KillHeight respawn policy is assumed. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 16 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use HORROR DEATHRUN only as a reference/search label. Do not ship its title, creator branding (fallzera), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters. Listing is tagged KPDH partner content; avoid copying any KPop Demon Hunters characters, designs or soundtrack.

## gsplat fit

**score:** 4

**why:** A captured abandoned venue supplies convincing horror scenery, while course geometry needs an authored collision layer.

**adaptation:** Capture a derelict hall and lay out original modular parkour stages with clearly readable landing surfaces; keep visual trails optional.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- PlayerStart
- MeshActor
- BlockingVolume
- TriggerBox
- AmbientSound
- PostProcessVolume
- characterMovement
- cameraArm
- cameraComponent
- particleEffect

### missing

- Authored 400+ stage order, hazard references and completion gates; exact count/layout unknown.
- Failure/retry/checkpoint policy hook; unresolved and not assigned a life limit or assumed checkpoint recovery.
- Head/trail effect inventory and unlock/selection state; unlock prices/conditions unknown.
- Apply original cosmetic head/trail attachments to player representation.
- Proximity voice policy for the advertised multiplayer chat.
- Scale room replication to 16 players across the long course.

## capabilities missing

- avatar-customization
- configurable-content-tables
- inventory-ownership
- mutable-world-collision
- persistent-state
- progression-upgrades
- round-phase-orchestration

**id:** horror-deathrun-fallzera

## aliases

- horror parkour
- 400 horror deathrun
- fallzera deathrun
- 3790-5254-6852

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 534 players right now in retrieved island-page snapshot; 4,870 all-time peak on 2026-10-17. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/3790-5254-6852

**as of:** 2026-10

## routing

### genres

- deathrun
- parkour
- horror

### keywords

- 400 stages
- horror deathrun
- trails
- obstacle course

