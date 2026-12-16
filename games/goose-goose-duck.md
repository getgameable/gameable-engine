# Goose Goose Duck

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Geese complete chores and discuss suspicious neighbors while secret ducks kill them and neutral birds pursue their own objectives.

**core loop:** Visit a task station, talk to nearby birds, use a private role ability, then report a body and argue over the next vote.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** new:social-deduction

**template fit notes:** Share hidden roles, reporting, meetings and vote resolution with the Among Us card; add proximity voice, configurable special abilities and independent neutral victory predicates. No listed family provides these core rules.

## rules

**objective:** Geese finish their shared task requirement or remove all killers; ducks win through a successful critical sabotage or sufficient numerical control. Enabled neutral roles can instead satisfy their own private victory conditions.

**lose conditions:** Kills and meeting ejections remove a living player. Ducks normally win when living ducks equal or exceed living non-ducks, but Falcon/Pelican and other enabled role rules create exceptions; evaluate the selected role set rather than copying Among Us parity blindly.

**scoring:** Faction or role-specific victory, shared task progress and timed role cooldowns; no universal combat point total. Exact neutral-role thresholds depend on the lobby and are unknown for a complete current roster.

**round structure:** Secret role assignment, free movement and tasks, body reports/emergency meetings, discussion and vote, repeated until a role or faction wins; host chooses enabled roles.

### key mechanics

- Classic requires at least 5 players and supports up to 16; documented quickplay presets can impose smaller caps.
- Geese perform task minigames while ducks fake cooperation, sabotage and eliminate other players.
- Built-in proximity voice enables conversations only nearby during ordinary movement; meetings gather the surviving players for accusations and voting.
- Private special abilities vary by role; host-selected roles change what counts as reliable evidence and who can kill.
- Neutral roles are independent competitors, not automatically geese or ducks; their objective must be presented privately and checked separately.
- Report bodies, vote to remove suspects, and preserve secret information from dead players; task stations and map sight lines create alibis.

## players

**min:** 5

**max:** 16

**mode:** party

**local or online:** online

**camera:** top-down

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse select tasks and votes, contextual use/report/ability buttons, map and voice buttons; exact native bindings unknown.

**gamepad:** Proposed: stick move, face buttons use/report/ability, cursor task panels, menu map; native defaults unknown.

**touch:** Virtual stick, contextual report/use/role buttons, tap/drag tasks and voting panel; push-to-talk or microphone toggle.

**movement:** free walking through rooms with role- and map-specific traversal shortcuts

**ai:** None required for the Classic deduction loop; all suspicious actors are players.

**world:** Connected task rooms and corridors, meeting point, map-specific hazards and role-accessible routes.

## ui hud

- Private faction/role assignment, objective and ability explanation
- Task list and task progress
- Map and task markers
- Use/report and special ability cooldown controls
- Proximity voice and mute indicators
- Meeting roster, discussion, vote/skip and timer
- Dead/spectator state
- Lobby code, role settings, cosmetics and results

## ui style

**layout:** The current PC HUD combines a small role portrait/name with a collapsible duties panel and task progress at top-left; a circular map and utility/voice icons occupy top-right. Large circular role/ability controls sit at the bottom corners, with report/use controls to the right; player names float above birds and notifications use the upper screen.

**typography:** Bold rounded cartoon sans serif, uppercase compact duty labels and white text with black outline; Google Font: Nunito Sans.

**palette:**

- #FFFFFF names and labels
- #142423 near-black green-tinted duty panels
- #75BD98 panel outlines/task progress
- #D64B43 report/hostile cues
- #DFC85E task markers
- #8C78BB role ability accents

**screens:**

- Lobby/customization: explorable social room with settings/code panels and large cosmetic/role menu overlays.
- Role reveal: prominent private role name, bird portrait and objective explanation before movement.
- Tasks/map: large illustrated minigame panels; map overlays room outlines and task dots.
- Meeting intro: reported-body/call announcement, with crime-scene tape and corpse identification in the revamped presentation.
- Meeting/vote: full-view roster or expanded chat view, with caller megaphone, ghost/corpse states, status marks, timer and vote controls.
- Role info/pause: role button opens explanation; settings use dark framed lists and toggles.
- Elimination/results: role-dependent death/ejection transitions and a faction-colored winning lineup with replay/lobby options.

**notes:** The role-and-duties tab, circular illustrated buttons and expressive meeting roster distinguish it; references include the 2025 HUD/meeting redesign. Invent characters, role art, maps, logos and audio instead of copying the birds or interface assets.

ui sources: https://steamdb.info/patchnotes/18916604/, https://steamdb.info/patchnotes/19484656/, https://store.steampowered.com/app/1568590/

## juice

- Task interact: task panel opens over play with oversized clickable props and small clicks/scrapes tied to manipulation.
- Task complete: completion text/check and a short positive cue confirm the action; shared progress may update at meetings according to lobby settings.
- Kill: abrupt cartoon attack/body-drop animation and impact interrupt proximity conversation; the victim changes to a dead/ghost state.
- Report: large announcement and sharp alert cut exploration into the meeting intro, highlighting the discovered corpse.
- Vote: selected roster entry gains confirmation controls; submitted-vote/status markers and tally change with interface ticks.
- Meeting ability: special kills can animate a shot or body drop directly in the roster, with a distinct effect sound.
- Ability cooldown: circular control dims and displays remaining cooldown before returning to full color.
- Faction win: large colored winner text and surviving/winning character lineup arrive with result music.

**look feel:** Bright cartoon birds conceal a noisy, conversational deduction game; role surprises and sudden nearby screams generate social chaos.

**session length:** unknown: role set and discussion settings change duration; no typical minutes verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Admit 5-16 players for Classic, honor smaller selected quickplay caps; assign host-enabled secret roles, alternate free movement, body reports/emergencies, discussion and votes; end on the selected faction or neutral victory.
- **name:** GameState; **role:** Replicate shared task progress, meeting phase and timers, public ejections and match result; no universal combat score.
- **name:** PlayerState; **role:** Track alive/dead state; keep faction, role, private objective and ability cooldowns owner-only through custom replication.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, use task stations or role abilities, report bodies and submit one vote; gate actions by phase and life state.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** Spectator; **role:** Dead-player view restricted by custom living/dead information and communication policy.

### actors

- **name:** PlayerStart; **role:** Seat spawns for up to 16 players.
- **name:** Interactable; **role:** Task, sabotage, report and emergency interaction endpoints; onInteract delegates validation to custom role/task systems.
- **name:** Door; **role:** Map doors with openOffset/openYaw and phase-controlled access.
- **name:** TriggerBox; **role:** Room and restricted-passage enter/exit detection.
- **name:** MeshActor; **role:** Fixed map walls and sight-line obstacles; collision=block for authored boxes.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** CharacterActor; **role:** Local player view used for visibility checks.
- **name:** worldWidget; **on:** Interactable; **role:** Nearby task/use prompts without revealing private roles.

### custom

- **what:** Secret role replication, per-player sight lines and restricted traversal; dead players cannot leak evidence to the living.; **capability:** private-player-state
- **what:** Host-configurable geese, ducks and independent neutral abilities, cooldowns and private objective presentation.; **capability:** teams-roles-loadouts
- **what:** Geese task/all-killer-removal wins, critical sabotage and duck numerical control; Falcon/Pelican and other enabled roles override ordinary parity; neutral thresholds remain role-configured, not invented.; **capability:** objective-scoring
- **what:** Task minigames, fake cooperation, sabotage repairs, persistent bodies and report validation.; **capability:** mission-puzzle-graphs
- **what:** Interrupt play for report/emergency, surviving-player discussion, voting and ejection, then resume or end after evaluating enabled roles.; **capability:** round-phase-orchestration
- **what:** Proximity speech during movement, living-player meeting discussion and isolated dead-player communication.; **capability:** voice-chat-policies

**hud:** matchSummary() plus: Private faction/role assignment, objective and ability explanation; Task list and task progress; Map and task markers; Use/report and special ability cooldown controls; Proximity voice and mute indicators; Meeting roster, discussion, vote/skip and timer; Dead/spectator state; Lobby code, role settings, cosmetics and results

**level:** src/level.json places PlayerStart seats, MeshActor room shells, Door connections, Interactable tasks/emergencies and TriggerBox rooms/passages; bodies are custom actors spawned at deaths. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 16-player authoritative movement, private role/ability state, validated kills and votes, synchronized meeting timers, proximity voice and ghost-channel separation.

**ip note:** Avoid Goose Goose Duck branding, bird character art, named roles' artwork, original maps, cosmetics and sounds; use an original cast and secret-role theme.

## gsplat fit

**score:** 3

**why:** A captured social venue supports alibis and movement, but overhead readability, private vision and voice boundaries require careful reconstruction.

**adaptation:** Use original human visitors in a captured museum or office, add high-camera occlusion fading and clear task stations, and replace bird roles with original secret jobs.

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
- MeshActor
- cameraComponent
- worldWidget
- characterMovement

### missing

- Secret role replication, per-player sight lines and restricted traversal; dead players cannot leak evidence to the living.
- Host-configurable geese, ducks and independent neutral abilities, cooldowns and private objective presentation.
- Geese task/all-killer-removal wins, critical sabotage and duck numerical control; Falcon/Pelican and other enabled roles override ordinary parity; neutral thresholds remain role-configured, not invented.
- Task minigames, fake cooperation, sabotage repairs, persistent bodies and report validation.
- Interrupt play for report/emergency, surviving-player discussion, voting and ejection, then resume or end after evaluating enabled roles.
- Proximity speech during movement, living-player meeting discussion and isolated dead-player communication.

## capabilities missing

- combat-abilities
- mission-puzzle-graphs
- objective-scoring
- private-player-state
- round-phase-orchestration
- specialized-traversal
- teams-roles-loadouts
- voice-chat-policies

**id:** goose-goose-duck

## aliases

- ggd
- goosegooseduck
- duck duck goose game
- goose game impostor
- ganso ganso pato
- ganso ganso marreco

**category:** friendslop

**platform:** Steam, also mobile; Classic hidden-role mode

## popularity

**evidence:** 702,845 all-time peak concurrent Steam players, 12 January 2023; rank 1 of this selection by Steam peak

**source:** https://steamdb.info/app/1568590/charts/

**as of:** 2026-10

## routing

### genres

- party
- social-deduction
- pvp

### keywords

- geese
- ducks
- hidden roles
- neutral roles
- tasks
- proximity voice
- voting
- sabotage

