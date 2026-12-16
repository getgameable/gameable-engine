# Dig Dug

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Dig escape tunnels, inflate underground monsters and lure groups beneath falling rocks.

**core loop:** Carve a route, stun a pursuer, choose a pump kill or rock trap, and collect the vegetable after two rock drops.

**template:** arcade-board

**template status:** exists

**Base template:** arcade-board

**Start instruction:** Start from the arcade-board template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** maze-chase

**template fit notes:** Candidate family, not built: passage navigation and pursuing enemies fit maze-chase. Unlike the fixed Pac-Man maze, this needs player-carved topology, ghost traversal, sustained pump/stun states and rock traps; those additions provide a distinct tunneling subtype.

## rules

**objective:** Clear each round by removing every monster; the last may escape instead of being killed.

**lose conditions:** Contact with an unstunned monster, Fygar fire or a falling rock costs a life; no lives left ends the credit. Lives/extra-life thresholds are operator-configurable.

**scoring:** Pump kills by dirt layer top→bottom: Pooka 200/300/400/500; Fygar vertically the same, horizontally 400/600/800/1000. One rock crushing 1–8 monsters awards total 1000/2500/4000/6000/8000/10000/12000/15000. New tunnel: 10 per dirt section (manual: 5/8 inch). Vegetables: rounds 1/2/3 = 400/600/800; 4–5/6–7/8–9/10–11/12–13/14–15/16–17/18+ = 1000/2000/3000/4000/5000/6000/7000/8000.

**round structure:** 1982 arcade: single-screen rounds with preset caves, rocks and monster placements; diggable soil between caves. Advance after all enemies burst, are crushed or the final survivor escapes via the top-left surface. Flowers indicate round number; exact per-round enemy speeds and layouts unknown here.

### key mechanics

- Move/dig only up, down, left or right; digging creates permanent passages for the current round. Clearing all dirt is not required.
- Face a monster and press/hold Pump to attach the hose and inflate until it bursts. One or two presses stun temporarily, letting you pass through it; interrupted inflation wears off. Exact pump-stage frame counts unknown.
- Pooka pursues through passages. Fygar also breathes fire horizontally, including through thin dirt; attack it from the side for twice the pump points but greater fire risk.
- Both types can become invulnerable ghosts, traveling through soil diagonally, then becoming vulnerable monsters again on entering a tunnel.
- Excavate beneath a rock and move aside to release it down the vertical passage; it crushes player and monsters alike. Use a trailing group for the multi-kill award; exact wobble/fall timings unknown.
- After two rocks drop in a round, a bonus vegetable appears in the center. The final monster attempts escape; catch it before the top-left exit to earn its kill points.

## players

**min:** 1

**max:** 2

**mode:** solo

**local or online:** local; two players alternate separate runs

**camera:** side

## controls

**keyboard mouse:** Arrows/WASD move and dig; Space pump (hold to inflate)

**gamepad:** D-pad move/dig; south button pump (hold)

**touch:** Four-way pad plus holdable pump button

**movement:** four-way tunneling in a vertical cross-section; no jumping or free depth movement

**ai:** Pooka/Fygar tunnel pursuit, temporary diagonal ghost traversal, horizontal Fygar fire, last-enemy escape; exact original decision timers unknown.

**world:** Fixed vertical cross-section of earth with four scoring depth layers, surface, caves, player-dug tunnels and suspended rocks.

## ui hud

- 1UP/2UP scores
- High score
- Reserve lives
- Round flowers
- Kill and rock point popups
- Bonus vegetable
- Attract/instructions and credit/start screen
- Game over, continue countdown and high-score initials

## ui style

**layout:** White scores with coloured 1UP/HIGH SCORE/2UP labels sit above the thin sky band. Round flowers grow at the surface upper-right; reserve digger icons sit below the soil left, while a small ROUND readout/bonus history occupies the lower margin and kill awards appear underground.

**typography:** Small square arcade bitmap, uppercase labels and monospaced digits, hard edges without shadow; Google Font: Press Start 2P (substitute).

**palette:**

- #FFFFFF score digits and floating point awards
- #FF0000 score headers and flower accents
- #FFFF00 ready/round accents
- #00FFFF round/start lettering
- #000000 tunnel and HUD backing

**screens:**

- Title/attract: large multicoloured title and enemy/pump/rock scoring demonstration.
- Round ready: round number and ready text introduce the soil cross-section.
- Round clear: enemies gone, a brief tune, then a fresh dirt pattern and another surface flower.
- Game over: centred GAME OVER and retained score.
- High-score entry: ranked initials and scores on black; continue availability varies by arcade revision, and native pause is absent.

**notes:** The surface flowers and bottom reserve figures frame a subterranean playfield whose music follows movement; colours are approximate. Replace the suited digger, named monsters, vegetable sprites, logo and music rather than tracing them.

ui sources: https://arcarc.xmission.com/Arcade%20by%20Title/Digdug/digdug.htm, https://en.wikipedia.org/wiki/Dig_Dug, https://www.reddit.com/r/Arcade1Up/comments/y5ic9q

## juice

- Walk/dig: dirt erases into a black tunnel while the jaunty movement melody plays; stopping movement stops that melody.
- Pump: hose extends and the enemy inflates in discrete swollen stages to pumping sounds.
- Burst: inflated enemy pops, vanishes and leaves point numerals with a sharp comic cue.
- Rock loosened: unsupported rock wobbles before falling, telegraphing its danger.
- Rock crush: falling rock flattens enemies, followed by a larger award for multiple victims and a heavy impact cue.
- Vegetable: bonus appears near the centre after rock drops; collecting it produces points and a bright pickup sound.
- Death: player flattens/collapses and a descending failure phrase replaces movement music.
- Round end: final enemy defeat or escape pauses the action for the completion phrase and new round.

**look feel:** Bright soil bands, comic inflation and rock-crush tension; movement-linked music makes each pause conspicuous.

**session length:** unknown; survival depends on skill and operator settings, no fixed session timer

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Runs round start, death and clear; counts killed/escaped monsters, triggers vegetable after 2 rock drops and applies operator-configured lives and extra-life thresholds.
- **name:** GameState; **role:** Publishes phase, round, remaining monsters, rocks dropped, vegetable availability, last kill award, high score and credits.
- **name:** PlayerState; **role:** Keeps each alternating seat’s score, lives and next extra-life threshold.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Routes four-way movement/digging and directional pump hold/release to the digger and inflation system.
- **name:** CharacterActor; **derive:** defineActor; **role:** Presents digger, Pooka and Fygar bodies in one vertical plane, including inflation, stunned, ghost and death animations.
- **name:** AIController; **derive:** defineAIController; **role:** Drives tunnel pursuit, diagonal ghost traversal, horizontal Fygar fire and the final survivor’s top-left escape.

### actors

- **name:** PlayerStart; **role:** Marks the digger restart position for the current round.
- **name:** MeshActor; **role:** Draws soil cells, preset caves and rocks; mutable collision and rock support determine visibility and movement.
- **name:** Pickup; **role:** Represents the center vegetable reward, with its value selected by round.
- **name:** TriggerBox; **role:** Marks 4 scoring-depth regions and the surface escape used by the last surviving monster.
- **name:** TargetPoint; **role:** Marks preset cave, enemy, rock and central vegetable positions for round initialization.
- **name:** CameraActor; **role:** Frames the full soil field, 4 scoring layers and top-left surface escape in a fixed side view.

### components

- **name:** gridMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and grounded NPC/enemy walkers tile by tile with collision: 'Pawn'; reserve occupied/destination tiles and bump on blocked steps. See docs/recipes/move-on-a-grid.md. Map the logical X/Z grid to the side-view digging cross-section; custom soil removal and ghost traversal handle mutable passages and temporary wall bypass.
- **name:** box; **on:** Rock MeshActor; **role:** Sweeps the falling rock vertically and reports all crushed monsters and any player contact.
- **name:** audioComponent; **on:** CameraActor; **role:** Plays movement-linked music, pump inflation, monster burst, rock fall/crush and vegetable collection cues.
- **name:** worldWidget; **on:** Rock MeshActor; **role:** Displays the cumulative rock multi-kill award at the crush position.

### custom

- **what:** Maintains diggable soil collision and permanent tunnels within the current round.; **capability:** mutable-world-collision
- **what:** Controls directional hose attachment, inflation, temporary stun, deflation and bursting.; **capability:** combat-abilities
- **what:** Resolves rock support loss, wobble, vertical falling and multi-monster crushing.; **capability:** mutable-world-collision
- **what:** Implements invulnerable diagonal ghost traversal, Fygar dirt-penetrating fire and final-survivor escape.; **capability:** agent-behavior
- **what:** Calculates depth/direction pump awards, rock multi-kill totals, digging points and round-indexed vegetables.; **capability:** objective-scoring

**hud:** Both scores/lives read PlayerState.score/PlayerState.lives; high score/credits read GameState.highScore/GameState.credits; flowers read GameState.round; kill/rock popups read GameState.lastAward; vegetable indicator reads GameState.vegetableAvailable; instructions/start/game-over/continue/initials screens read GameState.phase/GameState.continueTime.

**level:** src/level.json places 1 side CameraActor, 1 PlayerStart, 4 depth TriggerBoxes, 1 top-left escape TriggerBox and 1 center-vegetable TargetPoint; soil/cave/rock MeshActor and other spawn TargetPoint counts depend on round layouts and are unspecified. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** none for original local play; separate score/life/round state for alternating players

**ip note:** Reference name only. Ship newly created branding, characters, silhouettes, level layouts, art, music and sounds; do not copy Dig Dug names or assets. Preserve the described rules with independently designed content.

## gsplat fit

**score:** 3

**why:** Animated diggers and readable rock traps fit, but a captured surface cannot supply editable underground topology by itself.

**adaptation:** Use an original side-on quarry diorama with a scanned rock backdrop; a separate editable soil grid exposes tunnels and constrains all characters to one plane.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- MeshActor
- Pickup
- TriggerBox
- TargetPoint
- CameraActor
- box
- audioComponent
- worldWidget
- gridMovement

### missing

- Maintains diggable soil collision and permanent tunnels within the current round.
- Controls directional hose attachment, inflation, temporary stun, deflation and bursting.
- Resolves rock support loss, wobble, vertical falling and multi-monster crushing.
- Implements invulnerable diagonal ghost traversal, Fygar dirt-penetrating fire and final-survivor escape.
- Calculates depth/direction pump awards, rock multi-kill totals, digging points and round-indexed vegetables.

## capabilities missing

- agent-behavior
- combat-abilities
- grid-wrapping-movement
- item-interaction-states
- mutable-world-collision
- objective-scoring

**id:** dig-dug

## aliases

- digdug
- dig dug arcade
- dig dug namco
- pump monsters
- tunneling game
- juego de cavar

**category:** arcade

**platform:** Arcade cabinet; Namco 1982 original, Atari-licensed US arcade manual used for rules

## popularity

**evidence:** 22,228 US cabinets reported in the historical best-selling arcade list; regional hardware count, not worldwide sales. Added for player-dug tunnel and pump/rock mechanics.

**source:** https://en.wikipedia.org/wiki/Golden_age_of_arcade_video_games#List_of_best-selling_arcade_games

**as of:** 2026-10

## routing

### genres

- maze
- action

### keywords

- digging
- tunnels
- pump
- inflate
- falling rocks
- depth scoring
- pooka
- fygar

