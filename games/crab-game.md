# Crab Game

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A first-person crowd competes in lethal playground minigames until a single survivor claims the fictional prize.

**core loop:** Read the current minigame rule, sprint or jump toward safety, shove or tag a rival and survive until the timer or qualification resolves.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** arena-party

**template fit notes:** Candidate family supplies rotating minigames and last-survivor elimination; add first-person movement, 40-player scaling and individual controllers for stop/go, tag, bombs, possession and races.

## rules

**objective:** Survive each selected minigame and outlast every other contestant in the elimination session.

**lose conditions:** Each minigame eliminates failures: moving while watched, missing a finish before timeout, falling into hazards, holding a losing tag/bomb state or losing the mode's score comparison. Elimination persists for the session.

**scoring:** Session victory belongs to the last survivor; individual minigames use timers, qualification, possession time or team tile counts. The prize is a game fiction, not real-money wagering.

**round structure:** Lobby followed by successive selected minigames that reduce the contestant pool, with spectating after death and a winner/restart at the end; no fixed number of rounds.

### key mechanics

- Online lobbies support up to 40 contestants; the card's minimum of 2 is a meaningful competitive rebuild setting, not a verified native lobby-start restriction.
- Red Light, Green Light: cross the goal line before time expires, but freeze when the watcher can see movement.
- Tag: a tagger hits a runner to transfer the losing role; remaining taggers are eliminated when time runs out.
- Bomb Tag: pass the explosive to another player before its fuse expires; the holder dies on detonation.
- Race and Floor Is Lava: reach the finish or remain on surviving platforms while falls remove contestants.
- King of the Hill and Hat King reward occupying a zone or holding an item; low performers are removed according to that minigame's displayed rule.
- Tile Drive compares team-colored floor coverage; the losing team is eliminated. Stepping Stones uses dangerous route choices across a bridge.
- Player pushing, momentum and fast platform traversal let friends interfere with each other's otherwise simple objectives.

## players

**min:** 2

**max:** 40

**mode:** party

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Rebuild layout: WASD move, mouse look, Space jump, Shift sprint, crouch button and click shove/tag/use held weapon; exact native defaults unknown.

**gamepad:** Proposed: sticks move/look, face button jump, shoulder sprint, trigger shove/tag and crouch button; native support/mapping unknown.

**touch:** Proposed: dual sticks, jump/crouch/sprint and contextual shove/tag buttons; precise momentum and crowded first-person platforms make this a demanding mobile fit.

**movement:** fast first-person sprint/jump/crouch with momentum, sliding surfaces and player pushes

**ai:** No contestant AI required; watcher, bomb timing and arena hazards follow deterministic mode rules.

**world:** A lobby and separate playground race tracks, jumping arenas, hill/possession zones and team tile floors selected between rounds.

## ui hud

- Current minigame name and objective
- Round timer and remaining contestants
- Health or damage feedback where combat applies
- Role/team, held bomb or possession status
- Mode-specific score or finish qualification
- Elimination and spectator target controls
- Winner/prize and lobby restart screen
- Server browser, lobby configuration, chat/voice and settings

## ui style

**layout:** Round instructions announce the minigame before play; active-round timer and role/survivor counters occupy the upper-right, and arenas also use huge white countdowns on black physical signboards. A tiny white crosshair sits centre-screen and health is a thin green circular counter with a white number at bottom-right. Names and player numbers float above contestants, while red outlines identify taggers and other role cues vary by minigame.

**typography:** Tall narrow sans serif with slightly irregular geometric timer digits, blunt bold headings and simple shadows; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF timers, health number and objectives
- #141414 timer signboards and menu backing
- #64E218 circular health gauge
- #E3423B tagger outline and danger
- #54B6DD secondary signboard timer
- #E5D365 role/round emphasis

**screens:**

- Title/server browser: intentionally plain menu with host/find-game buttons and rectangular server rows.
- Lobby/rules: contestant list, host settings, chat and ready/start information against the waiting area.
- Minigame intro: large mode name and concise rule text over the arena before the countdown.
- Active round: timer/survivor information, mode-specific tag/bomb/team state and in-world signs.
- Pause/settings: straightforward translucent list of options with few decorative frames.
- Eliminated/spectate: death announcement then free/target spectator view and switching prompts.
- Winner/prize: surviving winner and prize/result text dominate the end screen before lobby restart.
- Inventory/cosmetics: simple item grid and character preview separate from the minigame HUD.

**notes:** Cheap signboards, plain condensed text and abrupt round announcements suit the rough playground presentation; details vary across minigames. Invent branding, characters, costumes, contest symbols, maps and sounds, avoiding both Crab Game and Squid Game signature assets.

ui sources: https://steamdb.info/app/1782210/, https://store.steampowered.com/app/1782210/, https://steamcommunity.com/sharedfiles/filedetails/?id=2642012789

## juice

- Round start: rule text gives way to countdown/start cue, then full movement begins abruptly.
- Jump/slide/bump: fast camera motion, footstep/landing sounds and collision knockback sell speed rather than elaborate particles.
- Punch/weapon hit: sharp impact/report, hit reaction and screen jolt communicate contact; victims can be knocked toward lethal edges.
- Bomb/tag transfer: overhead marker/role state moves to the new holder with a notification cue, immediately changing who is chased.
- Red/green phase: environmental sign/light state and spoken/audio cue switch together, making stop/go timing readable.
- Elimination: sudden gunshot, explosion, fall or hazard reaction leads to a limp body and death/spectator state.
- Qualification/round end: finish or survivor state updates and a large announcement cuts to the next contest.
- Win: last survivor/prize presentation and result cue end the sequence; menu clicks remain short and plain.

**look feel:** Deliberately rough low-poly playground spectacle, abrupt lethal failures, rapid movement and noisy crowd interactions; very simple rules produce tactical betrayal.

**session length:** unknown: depends on contestant count and selected minigames; no typical duration verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Admit 2-40 competitive contestants, with minimum 2 explicitly a rebuild choice. Lobby -> selected minigames -> persistent elimination -> last-survivor winner and restart; no fixed round count or real-money prize.
- **name:** GameState; **role:** Current minigame/objective, round timer, survivors, finish qualifiers, tags/bomb fuse, possession scores and team tile coverage.
- **name:** PlayerState; **role:** Alive/eliminated, role/team, bomb/hat holder, possession time and mode score.
- **name:** PlayerController; **derive:** definePlayerController; **role:** First-person momentum move/sprint/jump/crouch, shove/tag/use held weapon; spectator target controls after death.
- **name:** CharacterActor; **derive:** defineActor; **role:** Possessed player body; movement and collision feed the controller and custom systems below.
- **name:** Spectator; **role:** Elimination persists for session; follow survivors under communication policy until winner/restart.

### actors

- **name:** PlayerStart; **role:** Up to 40 lobby/arena starts.
- **name:** TriggerBox; **role:** Race/stop-go finish and bridge route regions.
- **name:** TriggerSphere; **role:** Hill occupancy and local transfer range checks.
- **name:** KillVolume; **role:** Lethal arena falls permanently eliminate for session.
- **name:** DamageVolume; **role:** Lava/arena damage inputs to mode elimination.
- **name:** MovingPlatform; **role:** Moving/disappearing-route scaffolding; disappearing collision needs custom logic.
- **name:** MeshActor; **role:** Fixed playgrounds, tile floor visuals and bridge surfaces.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraComponent; **on:** CharacterActor; **role:** First-person view for stop/go and shove aiming.
- **name:** worldWidget; **on:** CharacterActor; **role:** Public team/role indications allowed by minigame.

### custom

- **what:** 40-player movement and arena interest management.; **capability:** large-session-streaming
- **what:** Server-validated momentum, sprint/jump/crouch, sliding, player pushes and tag/contact inputs.; **capability:** authoritative-network-validation
- **what:** Select minigames, preserve session elimination across rounds, resolve timeouts/qualifiers and end on last survivor.; **capability:** round-phase-orchestration
- **what:** Red Light movement detection while watched; Tag role transfer and timeout losses; Bomb Tag pass/fuse holder death; race finish cutoffs and Floor Is Lava survivors; hill/hat possession comparison; team-colored Tile Drive coverage and losing-team elimination; Stepping Stones unsafe-route choices.; **capability:** objective-scoring
- **what:** Collapsing/disappearing Floor Is Lava and Stepping Stones surfaces with authoritative collision changes.; **capability:** mutable-world-collision
- **what:** Proximity voice and eliminated/spectator communication policy.; **capability:** voice-chat-policies

**hud:** matchSummary() plus: Current minigame name and objective; Round timer and remaining contestants; Health or damage feedback where combat applies; Role/team, held bomb or possession status; Mode-specific score or finish qualification; Elimination and spectator target controls; Winner/prize and lobby restart screen; Server browser, lobby configuration, chat/voice and settings

**level:** src/level.json places 40 PlayerStart, playground MeshActor routes/tiles, finish TriggerBox, hill TriggerSphere, fall KillVolume, lava DamageVolume and MovingPlatform; custom mode controllers update fragile route collision. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 40-player realtime movement, authoritative shove/tag and stop/go checks, synchronized fuse/round timers, reliable elimination state, voice and spectating.

**ip note:** Avoid Crab Game branding, Dani likeness, original maps, assets and sounds; also avoid Squid Game costumes, symbols, doll and set designs. Use original playground contests.

## gsplat fit

**score:** 3

**why:** Captured playgrounds are thematically apt, but dense photoreal clutter conflicts with the clean, fast competitive movement and hazardous platform readability.

**adaptation:** Use a captured recreation yard as scenery, overlay simplified mesh routes and brightly marked safety zones, and keep authoritative movement collision separate from the splat.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- TriggerBox
- TriggerSphere
- KillVolume
- DamageVolume
- MovingPlatform
- MeshActor
- cameraComponent
- worldWidget
- characterMovement

### missing

- 40-player movement and arena interest management.
- Server-validated momentum, sprint/jump/crouch, sliding, player pushes and tag/contact inputs.
- Select minigames, preserve session elimination across rounds, resolve timeouts/qualifiers and end on last survivor.
- Red Light movement detection while watched; Tag role transfer and timeout losses; Bomb Tag pass/fuse holder death; race finish cutoffs and Floor Is Lava survivors; hill/hat possession comparison; team-colored Tile Drive coverage and losing-team elimination; Stepping Stones unsafe-route choices.
- Collapsing/disappearing Floor Is Lava and Stepping Stones surfaces with authoritative collision changes.
- Proximity voice and eliminated/spectator communication policy.

## capabilities missing

- authoritative-network-validation
- configurable-content-tables
- inventory-ownership
- large-session-streaming
- objective-scoring
- round-phase-orchestration
- teams-roles-loadouts
- voice-chat-policies

**id:** crab-game

## aliases

- crabgame
- dani crab game
- crab games
- squid game with friends
- juego del cangrejo

**category:** friendslop

**platform:** Steam, free multiplayer elimination game

## popularity

**evidence:** 75,967 all-time peak concurrent Steam players, 30 June 2024; rank 13 of this selection by Steam peak

**source:** https://steamdb.info/app/1782210/charts/

**as of:** 2026-10

## routing

### genres

- party
- survival
- platformer

### keywords

- minigames
- elimination
- red light green light
- tag
- bomb tag
- floor is lava
- last survivor
- proximity voice

