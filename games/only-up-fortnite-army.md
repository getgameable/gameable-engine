# Only Up Fortnite!

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A long vertical precision-platforming climb whose advertised fall penalty is restarting from the beginning.

**core loop:** Inspect the next ledge, line up a jump, land and stabilize, then climb to another themed section while protecting accumulated height.

**template:** obby-race

**template status:** exists

**Base template:** race

**Start instruction:** Start from the race template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** obby

**template fit notes:** Obby gives jumping and obstacle traversal; disable checkpoint recovery, add altitude/run timing and a long vertical route.

## rules

**objective:** Reach the summit through Chapter 1 season-themed sections.

**lose conditions:** Falling restarts the climb from the beginning, per creator description; exact reset trigger versus landing on a lower surface unknown.

**scoring:** Altitude meter and run timer; fastest completion is a natural speedrun goal, but leaderboard implementation unknown.

**round structure:** Long climb with repeated fresh attempts; no checkpoint recovery advertised.

### key mechanics

- Measure and display current altitude.
- Time the ascent.
- A fall resets the run according to the listing.
- Progress through sections themed after Fortnite Chapter 1 seasons; replace these with original locations.
- Current island listing capacity is 32; an older history snapshot says 50.

## players

**min:** unknown

**max:** 32

**mode:** solo

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Tall authored chain of narrow platforms and props with long fall gaps and changing themed sections.

## ui hud

- Verified HUD: altitude meter and timer.
- Proposed HUD: start/restart controls, best completed time, finish results, fall/reset feedback, section title, settings and spectator/friend markers.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Altitude and elapsed time are the primary custom readouts, grouped as conspicuous edge-of-screen counters so the center remains clear for foot placement and long sightlines. World-space route props and other players supply orientation rather than a quest panel; the listing confirms both meters, but exact corner placement and any remaining native health/item HUD are unverified.

**typography:** Large bold condensed sans serif counter numerals, white with black shadow/outline and compact unit labels; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF altitude/time digits (approximate)
- #202735 counter backplates/shadows (approximate)
- #F1D04D milestone emphasis (approximate)
- #48BDE5 secondary readout accents (approximate)

**screens:**

- Start/instructions: route base explains the climb and full restart on falling, with timer/height information over the world.
- Climb: continuous altitude and elapsed-time readouts as the player moves through season-themed sections.
- Fall/restart: long fall or reset back to the beginning; do not show a checkpoint-reached card as if progress were protected.
- Finish: top-of-route completion/elapsed-time feedback is plausible, but a specific leaderboard, personal-best modal or victory animation is not established.
- Pause/settings: native Fortnite menu over the shared world; no shop, combat death-results or arcade high-score-name-entry screen verified.

**notes:** Height gained and then lost is the main feedback; the sparse meter-and-timer presentation supports that exposure. Counter positions, colors and custom sounds are reconstructed; do not copy the title, Army branding, Fortnite season landmarks, art or music.

ui sources: https://www.fortnite.com/@army/4366-9611-6988, https://www.dexerto.com/fortnite/how-to-play-only-up-map-in-fortnite-2186675/

## juice

- Jump: the native avatar launch and jump/whoosh sounds accompany a clear upward camera movement, without routine impact shakes.
- Mantle: a short hand/body pull-up and movement sound give physical confirmation of a marginal ledge save.
- Land safely: contact/footstep sound and stable footing provide a small relief beat; no verified confetti on ordinary platforms.
- Gain height: the altitude readout increases while the timer continues, making small progress visible without a level-clear interruption.
- Enter themed section: changing landmark/prop language marks progression; custom section-title/music stings are unverified.
- Slip/fall: the camera follows a potentially long drop and altitude rapidly falls; wind/native movement audio intensifies the loss.
- Restart: return to the course beginning makes the failure concrete; precise timer-reset animation/sound is unverified.
- Reach top: completion/time feedback is expected at the goal, but exact celebration audio, slow motion and results artwork are unverified.

**look feel:** Exposure, careful landings and escalating fear of losing progress; frantic falls contrast with slow planning.

**session length:** 17.3 minutes observed average session time in the retrieved Fortnite.GG island-page snapshot; round/completion duration unknown. This is a changing analytics metric, not a prescribed game timer.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 32 independent climbers; fresh attempts start at the beginning, no checkpoint recovery. Summit completes the ascent; a classified fall resets the run. Exact distinction between falling and landing lower remains unknown.
- **name:** GameState; **role:** Shared authored course/section availability, while run clocks remain per player.
- **name:** PlayerState; **role:** Per-attempt start time, altitude, section and completion duration; no assumed persistent leaderboard.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Beginning-of-course start and every full-run reset destination; no checkpoint starts.
- **name:** MeshActor; **role:** Tall authored narrow platforms and original themed sections replacing Chapter 1 references.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** TriggerBox; **role:** Section/summit markers report progress and completion; authored fall markers feed custom fall classification.
- **name:** KillVolume; **role:** Bottom fail-safe reports a fall and routes respawn to the beginning; exact boundary remains unknown.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.

### custom

- **what:** Per-player altitude and ascent-timer widgets, freezing finish time on the summit trigger and resetting on a new attempt.; **capability:** tactical-status-ui
- **what:** Classify course falls and reset the entire run/player position via GameMode; lower-surface landing policy remains unresolved.; **capability:** round-phase-orchestration
- **what:** Stream/replicate the tall course and up to 32 climbers with appropriate interest management.; **capability:** large-session-streaming

**hud:** matchSummary() completion summary plus per-player altitude meter, ascent timer, current section and restart feedback; no assumed saved fastest-time leaderboard.

**level:** src/level.json places the tall MeshActor course and BlockingVolumes aligned to captured scenery, beginning PlayerStarts, section/summit TriggerBoxes and a bottom KillVolume. No CheckpointVolume is placed; exact platform layout remains unknown. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 32 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use Only Up Fortnite! only as a reference/search label. Do not ship its title, creator branding (army), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 3

**why:** Natural captured cliffs provide atmosphere but cannot alone deliver a carefully graded floating obstacle route.

**adaptation:** Capture a quarry or tower exterior and overlay original platforms with exact collision; retain a visible ground reference and restart penalty.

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
- KillVolume
- characterMovement
- cameraArm
- cameraComponent

### missing

- Per-player altitude and ascent-timer widgets, freezing finish time on the summit trigger and resetting on a new attempt.
- Classify course falls and reset the entire run/player position via GameMode; lower-surface landing policy remains unresolved.
- Stream/replicate the tall course and up to 32 climbers with appropriate interest management.

## capabilities missing

- mutable-world-collision
- objective-scoring
- round-phase-orchestration
- tactical-status-ui

**id:** only-up-fortnite-army

## aliases

- onlyup
- only up
- only up fortnite
- sube sin caer
- so subir
- 4366-9611-6988

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 926 players right now in retrieved island-page snapshot; 113,933 all-time peak on 2023-07-06. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/4366-9611-6988

**as of:** 2026-10

## routing

### genres

- parkour
- platformer
- deathrun

### keywords

- only up
- altitude
- no checkpoints
- fall restart
- vertical climb

