# EA Sports FC 24

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** An eleven-a-side soccer simulation with tactical team control, assisted/manual passing and contextual shooting.

**core loop:** Build possession, switch controlled players, pass around pressure, shoot or cross, then jockey and tackle on defence.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family supplies teams, ball and goals; add 11v11 switching/tactical AI, soccer restarts, offside/fouls and simulation attributes.

## rules

**objective:** Score more goals than the opponent in an 11v11 match.

**lose conditions:** Fewer goals after full time loses; tied league matches may draw, knockout formats use extra time/penalties.

**scoring:** Each legal goal is one; match clock represents 90 minutes plus added time at an accelerated rate.

**round structure:** Two 45-minute simulated halves with configurable real-time half length; this card specifies conventional matches, not Ultimate Team’s economy or VOLTA.

### key mechanics

- One active athlete per human in team-control play; CPU maintains formation and controls other athletes.
- Offside, fouls, cards, corners, throw-ins, goal kicks and penalties interrupt play with appropriate restarts.
- Pass power and direction select receiver/space; through balls lead a run while lobbed crosses reach aerial targets.
- Timed/aimed shots, finesse and power shots trade placement, speed and windup.
- Controlled Sprint and effort dribble touches change close control; PlayStyles give athlete-specific strengths.
- Stamina, substitutions and formations affect tactical pressure and late-match performance.

## players

**min:** 1

**max:** 22

**mode:** pvp

**local or online:** local or online; 22 humans refers to Clubs, conventional head-to-head uses team control

**camera:** side

## controls

**keyboard mouse:** Gizmo adaptation: WASD move, J pass, K through pass, L shoot, I cross, Q switch, Shift sprint; simplify keyboard skill moves.

**gamepad:** Classic Xbox: LS move, A pass, Y through, X cross, B shoot/standing tackle, LB switch, RT sprint, LT jockey; PlayStation equivalents supported.

**touch:** Gizmo adaptation: movement stick and contextual pass/shoot/tackle/switch buttons; advanced manual precision is harder.

**movement:** Run/sprint, dribble, shield, slide tackle and jump for headers; ground and aerial ball physics.

**ai:** CPU follows formations, makes support runs, marks zones, presses, intercepts and keeps goal.

**world:** Rectangular soccer pitch with touchlines, penalty areas, goals, offside line logic and restart positions.

## ui hud

- Team kits, lineups and formation menus
- Score, half and match clock
- Active-player marker and names
- Stamina bars
- Pass/shot power and optional trainer aim
- Pitch radar
- Cards, substitutions and offside/foul notices
- Set-piece aim and penalty interface
- Pause tactics, match stats and final result

## ui style

**layout:** A compact broadcast scorebug sits upper-left with team abbreviations, scores and running match time; competition-specific packages vary. Player-name/stamina panels sit bottom-left and bottom-right, the translucent pitch radar bottom-centre, and coloured control triangles float over players; set pieces replace ordinary aiming with ball/reticle and trajectory guides.

**typography:** Condensed modern sans-serif, uppercase team abbreviations, clean tabular clock digits and bold angular menu headings; Google Font: Barlow Condensed (substitute).

**palette:**

- #FFFFFF scoreboard and player-name text
- #161A1F dark translucent panels
- #B6FF32 menu selection and power accents
- #EE4654 controlled-player/opponent cues
- #4DA9FF alternate player/radar cues

**screens:**

- Main/hub: dark navigation, lime highlights, large player photography and mode cards.
- Team/lineup: kit previews, squad/formation pitch and player lists.
- Match introduction: broadcast graphics, stadium shots and lineup overlays.
- Pause/tactics: dark overlaid menu, formation diagram, substitutions and statistics.
- Goal/replay: score update, celebration camera and replay transition.
- Half/full time: centred period result, match facts, highlights and rematch/advance choices.
- Career/Ultimate Team: calendar/squad management or player-card grids, pack/store and objective panels.

**notes:** The broadcast scorebug plus two low player strips distinguish live play from the dark lime-highlighted menus; colours are representative and competition skins differ. Replace club/league marks, athletes, kits, broadcast packages, card art and commentary recordings.

ui sources: https://www.ea.com/able/resources/ea-sports-fc/fc-24, https://www.fifagamenews.com/fc-24-game-settings-guide/

## juice

- Pass/shot: ball impact, foot animation and grass/debris detail carry the contact; held input fills a small power bar.
- Timed finish: enabled indicator changes colour to report timing, with green used for a well-timed strike.
- Tackle: body recoil/fall, contact sound and crowd reaction; whistle interrupts if penalized.
- Goal: net deforms, crowd surges, score changes and camera cuts to celebration before replay.
- Save/woodwork: glove slap or loud post clang and ball deflection provide distinct outcomes.
- Foul/card/offside: referee whistle and stoppage, with card graphic or broadcast notice.
- Substitution: touchline animation and name/arrow overlay accompany the announced player change.
- Full time: whistle sequence, winner/loser reactions and final-score/stat panels replace live control.

**look feel:** Televised stadium football with realistic animation, crowds and commentary; controlled build-up broken by fast transitions.

**session length:** Configurable; planning estimate 12–20 minutes with short halves and stoppages.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 11v11, one point per legal goal; two simulated 45-minute halves plus added time at configured acceleration. League ties draw; knockout ties use extra time/penalties. Conventional matches only.
- **name:** GameState; **derive:** defineActor; **role:** Publish score, half/match clock, added time, possession, referee/restart phase and knockout shootout state.
- **name:** PlayerState; **derive:** defineActor; **role:** Team, controlled athlete, goals, cards, stamina, selected formation and substitution roster.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move active athlete, switch with possess, aim/power passes/through balls/crosses and timed finesse/power shots, controlled sprint, effort touches, tackle and substitute.
- **name:** AIController; **derive:** defineAIController; **role:** Possess all CPU athletes and keepers; navigate/focus while custom team behavior maintains formation and restarts.
- **name:** CharacterActor; **derive:** defineActor; **role:** Twenty-two animated athletes, one active per human; custom code aligns foot/ball and keeper contact.

### actors

- **name:** PlayerStart; **role:** Twenty-two athlete kickoff positions.
- **name:** TargetPoint; **role:** Goals, formation slots, corner/penalty/free-kick restart targets.
- **name:** TriggerBox; **role:** Goal-line/touchline candidate crossings, penalty areas and boundary regions.
- **name:** BlockingVolume; **role:** Stadium perimeter outside playable boundary.
- **name:** NavigationBounds; **role:** Full pitch navigation footprint.
- **name:** MeshActor; **role:** Pitch, goal and stadium visuals.
- **name:** CameraActor; **role:** Broadcast pitch camera.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom soccer ball actor; **role:** Ball flight/possession render.
- **name:** worldWidget; **on:** CharacterActor athlete; **role:** Active athlete marker and stamina feedback.
- **name:** audioComponent; **on:** GameMode; **role:** Whistles, restart and goal cues.

### custom

- **what:** First-touch possession, dribble, ground/through/lob passes, headers and timed finesse/power shooting with stamina/PlayStyles modifiers; **capability:** ball-projectile-physics
- **what:** Offside, fouls/cards, corners, throw-ins, goal kicks, penalties, added time and restart officiating; **capability:** objective-scoring
- **what:** Formation support runs, pressing, marking, interceptions, keeper saves and active-athlete switching; **capability:** tactical-team-ai
- **what:** Athlete PlayStyles, stamina, substitutions and formation/loadout attributes; **capability:** teams-roles-loadouts
- **what:** Contextual shielding, dribble, sprint/touches, tackles, headers and keeper animation alignment; **capability:** avatar-customization

**hud:** matchSummary() for match outcome and player score; extra widgets: Team kits, lineups and formation menus; Score, half and match clock; Active-player marker and names; Stamina bars; Pass/shot power and optional trainer aim; Pitch radar; Cards, substitutions and offside/foul notices; Set-piece aim and penalty interface; Pause tactics, match stats and final result

**level:** src/level.json places twenty-two starts, pitch/nav bounds, goal/touchline triggers, formation/set-piece TargetPoints and broadcast CameraActor. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime authoritative ball/athlete state and rules, prediction for controlled athletes; 22 seats if implementing Clubs.

**ip note:** Avoid EA/FIFA/FC branding, real clubs, athlete likenesses, licensed kits, stadium identities and broadcast assets.

## gsplat fit

**score:** 5

**why:** Human football in a captured stadium or local pitch directly fits photoreal environments.

**adaptation:** Use a captured municipal field, original teams and a broadcast side camera; implement a focused kickoff mode first.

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
- TriggerBox
- BlockingVolume
- NavigationBounds
- MeshActor
- CameraActor
- mesh
- worldWidget
- audioComponent
- characterMovement

### missing

- First-touch possession, dribble, ground/through/lob passes, headers and timed finesse/power shooting with stamina/PlayStyles modifiers
- Offside, fouls/cards, corners, throw-ins, goal kicks, penalties, added time and restart officiating
- Formation support runs, pressing, marking, interceptions, keeper saves and active-athlete switching
- Athlete PlayStyles, stamina, substitutions and formation/loadout attributes
- Contextual shielding, dribble, sprint/touches, tackles, headers and keeper animation alignment

## capabilities missing

- avatar-customization
- ball-projectile-physics
- item-interaction-states
- objective-scoring
- survival-hazard-systems
- tactical-team-ai
- teams-roles-loadouts

**id:** ea-sports-fc-24

## aliases

- ea fc
- fc24
- fifa
- fifa 24
- football like fifa
- futbol
- futebol

**category:** sports

**platform:** PC, PlayStation, Xbox, Switch; gameplay feature parity varies by generation

## popularity

**evidence:** More than 11.3 million players in first launch week, including EA Play trials; unique-player milestone rank 1 among FC24/Knockout City here, not sales.

**source:** https://www.gamespot.com/articles/no-fifa-no-problem-ea-sports-fc-24-starts-better-than-last-year-ea-says/1100-6518248/

**as of:** 2023-10

## routing

### genres

- sports
- soccer
- simulation

### keywords

- 11v11
- passing
- offside
- tactics
- team switching
- clubs
- football

