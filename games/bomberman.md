# Bomberman

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Trap rivals with timed cross-shaped explosions while keeping an escape route through a destructible maze.

**core loop:** Break soft blocks, collect bomb upgrades, time a trap or chain reaction, escape the blast and outlast opponents.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** new:bomb-arena

**template fit notes:** Proposed family: arena-party supplies elimination and round flow, but timed cardinal blast rays, bomb occupancy, chain reactions and destructible cell/item state are the reusable core missing from that broader family. Maze-chase lacks bomb combat.

## rules

**objective:** Super Bomberman (1993) Battle: be the last survivor of each round and reach the selected match win count.

**lose conditions:** Any unprotected blast, including your own, eliminates you for that round. No respawn within the round; a draw awards no winner. Exact original timeout/tie-resolution timing is unknown here.

**scoring:** Battle uses round wins rather than enemy-kill points; match win target is selected before play. Arcade campaign scoring is outside this battle specification.

**round structure:** 1993 SNES Battle Mode: 1–4 humans/CPU slots, up to four active combatants; choose opponents, win target and one of 12 arenas. Reset arena and player state for each battle. Exact original timer settings and sudden-death schedule unknown; do not import later-edition defaults.

### key mechanics

- Arcade provenance is the 1991 Irem game; the following competitive rules are Super Bomberman’s 1993 home battle mode, not a claim that the arcade release has the same roster or match flow.
- Move in four directions through grid corridors; place a bomb at your feet, then leave before its fuse expires. Placed bombs block passage unless an applicable power-up changes that.
- A blast extends in four cardinal rays: hard walls stop it; a soft block is destroyed and stops that ray. A bomb struck by a blast detonates early, creating a chain reaction; exact fuse/blast durations unknown.
- Soft blocks can conceal upgrades. Bomb items add one simultaneous bomb, capped at 10; fire items extend blast reach; skates increase speed. Each battle arena has its own layout and item availability.
- Where available, Kick sends a bomb along a free corridor; Punch sends it over walls. Bomb Pass permits walking through bombs and conflicts with Kick. Do not grant these abilities to every starting player.
- Clear space gives escape routes but also exposes you to longer cross-blasts; trap opponents with bomb occupancy and overlapping detonation times.

## players

**min:** 1

**max:** 4

**mode:** pvp

**local or online:** local simultaneous humans and/or CPU in SNES battle rules; original 3–4 human setup uses Super Multitap

**camera:** top-down

## controls

**keyboard mouse:** Arrows/WASD move; Space bomb; separate punch/stop-kicked-bomb buttons when equipped

**gamepad:** D-pad move; A bomb, Y punch, X stop own kicked bomb when equipped; B remote detonation if applicable item is present

**touch:** Four-way pad plus bomb button; contextual punch/stop controls for applicable items

**movement:** four-way movement constrained to grid corridors

**ai:** CPU opponents seek upgrades and traps, predict timed blast danger and reserve escape paths; exact original CPU policy unknown.

**world:** Single-screen grid arena with permanent pillars, destructible soft blocks, starting pockets, bombs and exposed pickups.

## ui hud

- Player/CPU/off slot selection
- Arena selection
- Match win-target selection
- Remaining round time
- Player identities and survivors
- Round-win tally
- Round winner/draw
- Match winner/results

## ui style

**layout:** For Super Bomberman (SNES, 1993) Battle Mode, a narrow top status band keeps the large remaining-time digits above the tiled arena with player-colour identification at the edges. The arena fills nearly the whole screen; wins are most clearly presented between rounds in a four-player trophy scoreboard rather than floating health bars.

**typography:** Rounded chunky SNES bitmap capitals, bold outlined digits and colourful menu headings; Google Font: Press Start 2P (pixel substitute).

**palette:**

- #FFFFFF timer and menu text
- #202040 dark status/panel backing
- #FFD840 win trophies and selection accents
- #F04040 red player identification
- #4088FF blue player identification

**screens:**

- Title/main menu: large illustrated title with Normal/Battle choices.
- Battle setup: four player slots switch human/CPU/off, with round-win target settings.
- Arena select: named themed stage previews and a bright selection frame.
- Round start: players appear at corners and a ready/start overlay briefly covers the tiles.
- Round result: winner/draw message, then a four-player trophy tally.
- Match result: crowned champion presentation and replay/setup choices; pause freezes play with a simple pause indication.

**notes:** This follows the catalog rules target, not the 1991 arcade interface; colour values are estimates. Keep colourful player coding and trophy rhythm, but replace helmeted characters, title, stage art, item sprites and music.

ui sources: https://www.mobygames.com/game/6749/super-bomberman/screenshots/, https://en.wikipedia.org/wiki/Super_Bomberman

## juice

- Place bomb: squat bomb appears with a placement blip and cycles swelling/flashing fuse frames.
- Explosion: bright cross-shaped flame rapidly fills grid lanes with a sharp booming effect.
- Soft-block destruction: blocks crumble or burn away after the blast, sometimes exposing a power-up.
- Power-up: icon vanishes on touch with a short bright pickup cue.
- Player eliminated: character flashes/spins through a brief death animation and disappears.
- Hurry up: large warning message and urgent music accompany indestructible blocks falling around the arena edge.
- Round win: surviving character celebrates, winner jingle plays and a gold trophy is added to the scoreboard.
- Draw: no trophy is awarded; central draw announcement replaces the winner celebration.

**look feel:** Small readable arenas, pulsing bombs and sudden cross-blasts turn deliberate positioning into frantic escapes.

**session length:** unknown; configurable match win target and round timer; exact 1993 timing settings not verified

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs setup, battle, draw, round result and match result; resets the selected arena after each round and ends at the chosen win target.
- **name:** GameState; **role:** Publishes phase, selected arena, slot configuration, win target, surviving seats, round clock and winner.
- **name:** PlayerState; **role:** Owns each seat’s round wins, alive flag, bomb capacity, blast range, speed and acquired equipment.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Routes four-way movement, bomb placement and equipped kick-stop/punch/detonation actions for each active human seat.
- **name:** CharacterActor; **derive:** defineActor; **role:** Presents up to 4 combatants with corridor alignment, equipment-dependent bomb passage and round-elimination animations.
- **name:** AIController; **derive:** defineAIController; **role:** Plans CPU routes, upgrades and bomb placement against predicted blast danger while preserving an escape route.

### actors

- **name:** PlayerStart; **role:** Marks the 4 starting pockets, assigned to active human or CPU seats.
- **name:** BlockingVolume; **role:** Blocks permanent pillars and stops cardinal blast propagation.
- **name:** MeshActor; **role:** Draws destructible soft blocks and bombs from grid occupancy and fuse state.
- **name:** Pickup; **role:** Reveals arena-specific upgrades from destroyed blocks and reports equipment changes without respawning collected items.
- **name:** ParticleEffect; **role:** Draws cross-blast cells after the bomb solver decides their extent and damage.
- **name:** CameraActor; **role:** Frames all starting pockets and blast corridors in the selected arena from overhead.

### components

- **name:** gridMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and grounded NPC/enemy walkers tile by tile with collision: 'Pawn'; reserve occupied/destination tiles and bump on blocked steps. See docs/recipes/move-on-a-grid.md. Custom rules gate bomb passage and align corridor turns; blast logic remains separate.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays bomb placement, fuse, chain-blast, upgrade, elimination and round-result cues.
- **name:** worldWidget; **on:** Player CharacterActor; **role:** Displays seat identity and elimination/winner markers above each combatant.

### custom

- **what:** Use gridMovement for corridor tile travel; customize bomb occupancy, passage permissions and cardinal blast-ray blocking.; **capability:** grid-wrapping-movement
- **what:** Orders bomb fuses, remote detonation and chain reactions on a shared simulation clock.; **capability:** item-interaction-states
- **what:** Maintains soft-block destruction, hidden upgrades and equipment-dependent bomb interactions.; **capability:** mutable-world-collision
- **what:** Predicts blast danger and computes safe CPU routes and bomb opportunities.; **capability:** navigation-job-ai
- **what:** Resolves authoritative blast eliminations, simultaneous-death draws and selected-target match progression.; **capability:** round-phase-orchestration

**hud:** Slot/arena/target selectors read GameState.slots/GameState.arena/GameState.winTarget; time reads GameState.roundTime; identities/survivors read PlayerState.identity/PlayerState.alive; win tallies read PlayerState.roundWins; round/draw/match results read GameState.phase/GameState.winner.

**level:** src/level.json places 1 overhead CameraActor and up to 4 PlayerStarts in one of 12 selected arenas; hard-wall BlockingVolume and soft-block MeshActor counts are arena-specific and unspecified; hidden Pickups, bombs and blast ParticleEffects appear at runtime. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none for local; online adaptation needs authoritative synchronized bomb placement, fuse clocks, chain reactions, pickups and eliminations; multiplayer rooms alone do not implement these rules

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Bomberman names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 4

**why:** Readable outdoor courtyards and animated opponents suit small tactical arenas if every corridor and blast stays visible.

**adaptation:** Use a scanned courtyard with original destructible crates and bomb props, integer-cell collision and a high overhead camera; author fresh arena layouts.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- BlockingVolume
- MeshActor
- Pickup
- ParticleEffect
- CameraActor
- audioComponent
- worldWidget
- gridMovement

### missing

- Implements corridor movement, bomb occupancy and cardinal blast-ray blocking.
- Orders bomb fuses, remote detonation and chain reactions on a shared simulation clock.
- Maintains soft-block destruction, hidden upgrades and equipment-dependent bomb interactions.
- Predicts blast danger and computes safe CPU routes and bomb opportunities.
- Resolves authoritative blast eliminations, simultaneous-death draws and selected-target match progression.

## capabilities missing

- agent-behavior
- authoritative-network-validation
- combat-abilities
- grid-wrapping-movement
- item-interaction-states
- mutable-world-collision
- navigation-job-ai
- round-phase-orchestration

**id:** bomberman

## aliases

- bomber man
- atomic punk
- dynablaster
- dyna blaster
- super bomberman
- bomberman battle
- bomb maze
- juego de bombas

**category:** arcade

**platform:** Arcade evidence: Irem 1991 Bomber Man / Atomic Punk (US) / Dynablaster (Europe), licensed from Hudson; rules target: Super Bomberman (SNES, 1993) Battle Mode

## popularity

**evidence:** Irem’s 1991 Atomic Punk sales flyer establishes an actual arcade release; no verified cabinet-sales or earnings total found. Included for bomb-arena coverage, not a ranked popularity claim; series/home sales are not arcade sales.

**source:** https://flyers.arcade-museum.com/videogames/show/1425

**as of:** 2026-10

## routing

### genres

- party
- arena
- strategy

### keywords

- bombs
- chain reaction
- cross blast
- destructible maze
- last survivor
- battle mode

