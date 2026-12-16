# Among Us

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A hidden killer sabotages a crew's shared chores while everyone argues over who should be ejected.

**core loop:** Walk to a task, complete a short interaction, watch who enters the room, then report a body or respond to a sabotage and discuss suspicions.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** new:social-deduction

**template fit notes:** No listed family supplies hidden faction information, kill/report/meeting transitions and voting victory rules. social-roleplay provides a hangout but misses the defining game; add a dedicated deduction state machine.

## rules

**objective:** Crew wins by completing every required task, including dead crewmates' tasks, or ejecting all impostors; impostors win by eliminating enough crew or letting a critical sabotage expire.

**lose conditions:** Killed or ejected players lose their living role and become ghosts; crew loses at impostor parity or failed critical sabotage, while impostors lose when all are removed or tasks finish.

**scoring:** Binary faction victory; shared task progress bar rather than kills as match score. Kill cooldown, discussion time and task allocation are lobby settings.

**round structure:** One hidden-role assignment per match; movement/task phases alternate with report or emergency meetings and timed votes until a faction wins.

### key mechanics

- Classic supports 4-15 players with secret roles; host configures impostors and optional special roles.
- Crew tasks are short panels such as wiring connections, card swipes and uploads; impostors receive a fake task list.
- Reporting a body or using the emergency button interrupts movement for discussion and voting; plurality ejects a suspect, while ties or skip can eject nobody.
- Impostors kill on cooldown, use vents and sabotage systems; crew must repair critical failures before their countdown expires.
- Limited vision, security cameras and room occupancy information create evidence; dead players must not reveal the killer to living players.
- Base game does not require built-in proximity voice; ordinary discussion is text or an external voice arrangement.

## players

**min:** 4

**max:** 15

**mode:** party

**local or online:** online or local Wi-Fi

**camera:** top-down

## controls

**keyboard mouse:** WASD or click-to-move, click contextual Use/Report/Kill/Sabotage buttons, mouse for task panels and voting; exact keyboard shortcuts unknown.

**gamepad:** Proposed: left stick move, face buttons contextual actions, cursor navigation for tasks and votes.

**touch:** Virtual stick or tap movement, large contextual action buttons, drag/tap task panels, voting and chat overlay.

**movement:** free walking through rooms and corridors; role-restricted vent shortcuts

**ai:** None required for Classic; suspicious behavior is driven by human players.

**world:** Looping room-and-corridor map with task stations, choke points, vents, camera coverage and central emergency button.

## ui hud

- Private role reveal and faction victory screens
- Shared task progress and individual task list
- Room/task map
- Contextual use, report, kill cooldown, vent and sabotage buttons
- Task minigame panels
- Sabotage alerts and critical countdown
- Meeting roster, dead indicators, chat, vote/skip and vote timer
- Lobby code, player list and rules settings

## ui style

**layout:** A long thin green task bar sits top-left above the collapsible task list; map/settings controls occupy the upper-right. Large outlined contextual buttons cluster bottom-right for use/report and role actions, with cooldown numerals inside; player names sit above characters and room name appears low-centre, while task panels temporarily cover the middle.

**typography:** Casual rounded/handwritten sans serif with uneven strokes, white lettering and heavy black outlines; Google Font: Patrick Hand.

**palette:**

- #FFFFFF names and outlined button art
- #111111 heavy outlines and modal backing
- #5EA76F shared task progress
- #C93636 sabotage/hostile role alerts
- #A8CDE8 meeting tablet surfaces
- #F1D75A task-location markers

**screens:**

- Title/lobby: starfield menu or explorable waiting room, lobby code/rules and cosmetic laptop/wardrobe panels.
- Role reveal: black screen with dramatic colored role word and character lineup, following a quiet/shush introduction.
- Tasks: large flat illustrated minigame window with close button, tactile switches, wires or sliders.
- Meeting intro: loud horizontal report/emergency splash interrupts movement.
- Meeting/vote: pale blue tablet-style roster grid with portraits/nameplates, dead marks, chat, timer and Skip Vote; selecting a player opens confirm/cancel.
- Ejection: isolated character travels through a map-specific backdrop with verdict text.
- Pause/settings: small rounded dark/pale panel with large toggles and sliders.
- Victory/defeat: huge blue/red lettering and a winning-role lineup against black, with continue/play-again controls.

**notes:** The heavy black contour, oversized action icons and toy-like task panels are essential; role buttons vary by mode. Invent characters, task artwork, ships, sounds and branding, avoiding the crewmate silhouette and exact report/reveal assets.

ui sources: https://among-us.fandom.com/wiki/Voting, https://store.steampowered.com/app/945360/

## juice

- Task input: toggles snap, wires connect or progress advances with short clicks/beeps tied to the puzzle.
- Task finish: large completion text sweeps into view with a bright cue; local task entry turns green and shared bar updates per settings.
- Kill: victim sees a sudden large attack animation on a red streaked backdrop with a sharp sting; world body appears immediately.
- Report/emergency: red graphic sweeps across the screen with an alarm, then meeting opens.
- Sabotage: critical alarms flash red over the scene and countdown/task text turns urgent, with repeating warning audio.
- Vote: selected entry gains check/cancel controls; submitted votes mark the roster and tally icons accumulate with ticks.
- Ejection: pause for verdict text as the expelled character drifts/falls through the map-specific scene; result sound resolves the suspense.
- Win/lose: gameplay cuts to colored result word, faction lineup and a short victory/defeat cue.

**look feel:** Readable cartoon silhouettes, limited vision and quiet task work interrupted by alarm sounds, sudden kills and social accusations.

**session length:** unknown: depends on lobby task and discussion settings; no fixed duration verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Admit 4-15 Classic players; assign impostors and optional roles once, then alternate task movement and report/emergency meetings. Crew wins on all tasks (including ghost tasks) or all impostors ejected; impostors win at parity or critical sabotage expiry.
- **name:** GameState; **role:** Shared task bar, phase, configured discussion/vote/kill timers, sabotage countdowns and public result; no kill-score total.
- **name:** PlayerState; **role:** Owner-private faction, optional role and task list; alive/ghost status, remaining tasks and cooldowns.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, perform tasks or sabotage, vent when authorized, report/use emergency button and vote; ghosts retain crew tasks but cannot expose killers to living players.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** Spectator; **role:** Ghost view and traversal with crew task access; custom privacy prevents living clients from receiving dead-player chat.

### actors

- **name:** PlayerStart; **role:** 4-15 starting seats.
- **name:** Interactable; **role:** Task panels, emergency button, body-report and repair endpoints; game-specific onInteract.
- **name:** Door; **role:** Room closures controlled by sabotage/repair state.
- **name:** TriggerBox; **role:** Vent endpoints and room occupancy markers.
- **name:** CameraActor; **role:** Security viewpoints; feeds require custom capture.
- **name:** MeshActor; **role:** Fixed map geometry defining limited sight lines.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Player view constrained by custom visibility.
- **name:** worldWidget; **on:** Interactable; **role:** Task/report prompts and repair status.

### custom

- **what:** Private roles and fake task lists, limited vision, corpse visibility and living/ghost information separation.; **capability:** private-player-state
- **what:** Wiring, card-swipe and upload tasks; ghost completion, vents, corpse reports and critical sabotage repairs.; **capability:** mission-puzzle-graphs
- **what:** Pause movement on report/emergency, time discussion/vote, eject plurality winner; ties/skip may eject nobody; resume or end match.; **capability:** round-phase-orchestration
- **what:** Configured impostor count and optional-role abilities, including kill permission and cooldown enforcement.; **capability:** teams-roles-loadouts
- **what:** Security camera feeds and room occupancy evidence displays.; **capability:** camera-feeds-recording
- **what:** Living/dead text-chat separation and meeting channel permissions; base card does not require proximity voice or control external voice apps.; **capability:** voice-chat-policies

**hud:** matchSummary() plus: Private role reveal and faction victory screens; Shared task progress and individual task list; Room/task map; Contextual use, report, kill cooldown, vent and sabotage buttons; Task minigame panels; Sabotage alerts and critical countdown; Meeting roster, dead indicators, chat, vote/skip and vote timer; Lobby code, player list and rules settings

**level:** src/level.json places fixed map meshes, PlayerStart, task/emergency/repair Interactable stations, Door closures, TriggerBox rooms/vent endpoints and security CameraActor viewpoints; spawn custom corpse actors on kills. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 15-player authoritative movement, secret per-client role information, server-validated kills and reports, synchronized vote timers and isolated ghost communications.

**ip note:** Avoid Among Us branding, crewmate spacesuit silhouettes, original ships, task artwork and sound effects; use original characters and locations.

## gsplat fit

**score:** 3

**why:** Rooms and human avatars translate well, but captured geometry can obscure overhead visibility and the flat original's clean information rules.

**adaptation:** Use an original captured office or research station with a high camera, occlusion fading, explicit vision masks and strong task markers.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- Interactable
- Door
- TriggerBox
- CameraActor
- MeshActor
- cameraComponent
- worldWidget
- characterMovement

### missing

- Private roles and fake task lists, limited vision, corpse visibility and living/ghost information separation.
- Wiring, card-swipe and upload tasks; ghost completion, vents, corpse reports and critical sabotage repairs.
- Pause movement on report/emergency, time discussion/vote, eject plurality winner; ties/skip may eject nobody; resume or end match.
- Configured impostor count and optional-role abilities, including kill permission and cooldown enforcement.
- Security camera feeds and room occupancy evidence displays.
- Living/dead text-chat separation and meeting channel permissions; base card does not require proximity voice or control external voice apps.

## capabilities missing

- mission-puzzle-graphs
- objective-scoring
- private-player-state
- round-phase-orchestration
- specialized-traversal
- voice-chat-policies

**id:** among-us

## aliases

- amongus
- amogus
- sus game
- impostor game
- among us classic
- juego del impostor
- jogo do impostor

**category:** friendslop

**platform:** Steam; also mobile and consoles; card covers Classic rather than Hide n Seek

## popularity

**evidence:** 447,476 all-time peak concurrent Steam players, 26 September 2020; rank 3 of this selection by Steam peak

**source:** https://steamdb.info/app/945360/charts/

**as of:** 2026-10

## routing

### genres

- party
- social-deduction
- pvp

### keywords

- impostor
- hidden roles
- tasks
- sabotage
- meetings
- voting
- betrayal

