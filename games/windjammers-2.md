# Windjammers 2

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A one-on-one disc duel blending Pong-like goal defence, curved throws and fighting-game timing.

**core loop:** Cover a goal zone, catch or deflect the incoming disc, then immediately aim a bank, curve, lob or special at open space.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** paddle-ball

**template fit notes:** Candidate family directly supplies return trajectories, goal zones and point resets; replace paddles with mobile catch/throw characters and add lob, dash, specials and stage scoring.

## rules

**objective:** Win two sets by outscoring the opponent.

**lose conditions:** Concede a goal or let the disc land untouched on your court; lose the match after losing two sets.

**scoring:** Default sets target 15 points. Yellow goal zones score 3, red zones 5; a grounded miss scores 2 or 4 depending on arena. Casino uses a changing disc value; show selected stage values.

**round structure:** First to two sets; default set timer 90 seconds, continuing through scores. A timeout tie awards a set to both; a tied deciding state uses sudden death, first score wins.

### key mechanics

- Players remain on their own half and defend a goal spanning the back edge.
- Catch then throw immediately for speed; angled throws ricochet from sidewalls.
- Lobs force the defender to cover a landing marker; standing under a lob can set up a charged return.
- Dash for distant catches; jump and smash, slapshot before catching or dropshot short to vary rhythm.
- Build and spend power for special trajectories; timed defensive reversals counter specials.
- Stages alter goal zones and obstacles; show point values before serving.

## players

**min:** 1

**max:** 2

**mode:** pvp

**local or online:** local or online; solo arcade versus CPU

**camera:** top-down

## controls

**keyboard mouse:** Gizmo adaptation: WASD move, J throw/dash, K lob, L jump, E special; aim direction during throw.

**gamepad:** Gizmo layout: stick movement/throw angle, face buttons throw/dash, lob, jump and special; exact original mapping unverified.

**touch:** Gizmo adaptation: movement stick and large throw/dash/lob/special buttons; fixed camera makes court coverage readable.

**movement:** Fast planar movement with dash and jump; disc travels on a constrained court plane with lob height.

**ai:** CPU predicts trajectories, covers high-value zones and mixes lob, curve and special shots.

**world:** Symmetric rectangular split court, sidewall banks and coloured goal segments; some courts add obstacles.

## ui hud

- Character/stage selection and point-zone preview
- Set points, sets won and timer
- Special/power gauges
- Disc landing marker for lob
- Serve/goal announcements
- Arcade progression or online lobby/rank
- Training settings
- Set/match results and rematch

## ui style

**layout:** A shared black electronic scoreboard hangs at top-centre: large yellow-green segmented point totals flank smaller white TIME digits, with thin set-win indicators above. Cropped player portraits and blue/red P1/COM identity tabs occupy the extreme upper corners; cyan power gauges with white borders span the lower-left and lower-right edges, and lobs add a circular floor landing marker.

**typography:** Yellow-green LED-style segmented scores and white pixel timer digits contrast with heavy italic comic-sports menu capitals and dark outlines; Google Font: Barlow Condensed (ExtraBold Italic substitute for headings; segment-drawn numerals are closer for the scoreboard).

**palette:**

- #D8F02A electronic scoreboard point digits
- #FFFFFF timer digits and power-gauge borders
- #27B9E3 lower power-gauge fill
- #2454DD player-one identity tab
- #EF293F opponent identity tab
- #080808 electronic score-panel backing

**screens:**

- Title/main: large illustrated title and bright angular mode menu.
- Character/stage select: hand-drawn portrait roster, player stat indications and court previews showing point zones.
- Arcade map: branching opponent/location choices between bouts.
- Serve/ready: centre announcement over the full court.
- Pause/tutorial/practice: static control diagrams; later updates add tutorial and practice menus rather than the sparse launch inventory.
- Set/match result: large winner lettering, expressive victory/defeat poses and rematch/continue choices.
- Ending/online: illustrated arcade ending or ranked/casual lobby, player list and leaderboards.

**notes:** The UI treats a full overhead court like a comic sports broadcast, with loud type and visible lower power bars; colours are approximate. Replace characters, disc-special trajectories/art, stage illustrations, logo and soundtrack assets.

ui sources: https://www.gamespot.com/reviews/windjammers-2-review-spin-to-win/1900-6417815/, https://www.mobygames.com/game/178219/windjammers-2/screenshots/, https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1114290/ss_af5aff212dda4c1d32557b325b25a55ed227a43b.1920x1080.jpg

## juice

- Catch: disc stops against hands with a sharp clap and brief contact flash.
- Instant return: well-timed release sends the disc back with a brighter streak and more forceful impact cue.
- Wall bounce: crisp ping and abrupt deflection retain the disc visibility.
- Lob: disc arcs high while a floor target marks its landing; landing uncaught produces a clear point announcement.
- Charge: player gathers energy with glowing/animated emphasis and rising sound before a powered throw.
- Super: oversized character emphasis, burst of colour and a thick luminous disc trail interrupt the ordinary exchange.
- Goal: large point-value/goal callout, crowd cheer and scorer/loser reactions briefly halt the rally.
- Set/match win: big winner text and fanfare lead to pose, score and next-opponent/rematch screen.

**look feel:** Bold hand-drawn 1990s sports style, energetic music and explosive instant returns; short intense duels.

**session length:** Planning estimate: 3–8 minutes per match.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** First to two sets; default target 15 and 90-second set timer continues through scores. Yellow/red goals 3/5; ground misses 2/4 per stage; Casino disc value varies. Timeout tie awards both a set; tied deciding state uses first-score sudden death.
- **name:** GameState; **derive:** defineActor; **role:** Publish stage goal/ground/Casino values before serve, set points/wins, timer, power and sudden-death phase.
- **name:** PlayerState; **derive:** defineActor; **role:** Court side, points, sets won, power meter and catch/charge/dash state.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move on own half, instant catch/aimed return, curve/bank, lob, dash, jump/smash, slapshot, dropshot and timed special/reversal.
- **name:** AIController; **derive:** defineAIController; **role:** Possess solo-arcade opponent; custom tactical logic chooses coverage and return placement.
- **name:** CharacterActor; **derive:** defineActor; **role:** Two athletes constrained to their own halves with dash/jump/catch/throw and smash animations.

### actors

- **name:** PlayerStart; **role:** Two opposing half-court starts.
- **name:** TriggerBox; **role:** Stage-coloured goal segments and ground-miss regions; custom code resolves scored value.
- **name:** BlockingVolume; **role:** Half-court player bounds, sidewalls and stage obstacles.
- **name:** MeshActor; **role:** Court and goal panels tinted for point values.
- **name:** CameraActor; **role:** Fixed overhead court view; activateOnStart true.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom disc actor; **role:** Visible disc uses custom constrained plane plus lob height.
- **name:** worldWidget; **on:** Custom disc actor; **role:** Lob landing marker.
- **name:** particleEffect; **on:** CharacterActor athlete; **role:** Charged throw and special/reversal feedback.

### custom

- **what:** Constrained disc bank/curve/catch/throw flight, quick-return speed, lob landing, charged return, smash/slapshot/dropshot and special trajectories; **capability:** ball-projectile-physics
- **what:** Dash/catch windows, timed defensive reversals and power build/spend; **capability:** combat-abilities
- **what:** Stage-specific 3/5 goal, 2/4 ground and changing Casino values; double set award on timeout tie and deciding sudden death; **capability:** objective-scoring
- **what:** Rollback-capable input/state for disc contact and reversal timing; **capability:** authoritative-network-validation
- **what:** CPU trajectory prediction, high-value goal defence and lob/curve/special mix; **capability:** tactical-team-ai

**hud:** matchSummary() for match outcome and player score; extra widgets: Character/stage selection and point-zone preview; Set points, sets won and timer; Special/power gauges; Disc landing marker for lob; Serve/goal announcements; Arcade progression or online lobby/rank; Training settings; Set/match results and rematch

**level:** src/level.json places two starts, half-court/sidewall collision, authored stage obstacles, tagged yellow/red goal and ground sensors and overhead camera; stage config supplies score values. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Two-player low-latency realtime input sync; rollback/prediction especially valuable for fast catches and reversals.

**ip note:** Avoid Windjammers/Dotemu characters, stage art, logos, special animations and soundtrack.

## gsplat fit

**score:** 4

**why:** A captured beach or gym court works in 3D, but top-down readability must replace distinctive drawn sprites.

**adaptation:** Use a high fixed camera over a captured beach court, original 3D athletes, luminous disc and clearly coloured goal panels.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- TriggerBox
- BlockingVolume
- MeshActor
- CameraActor
- mesh
- worldWidget
- particleEffect
- characterMovement

### missing

- Constrained disc bank/curve/catch/throw flight, quick-return speed, lob landing, charged return, smash/slapshot/dropshot and special trajectories
- Dash/catch windows, timed defensive reversals and power build/spend
- Stage-specific 3/5 goal, 2/4 ground and changing Casino values; double set award on timeout tie and deciding sudden death
- Rollback-capable input/state for disc contact and reversal timing
- CPU trajectory prediction, high-value goal defence and lob/curve/special mix

## capabilities missing

- authoritative-network-validation
- ball-projectile-physics
- configurable-content-tables
- objective-scoring
- timing-input-minigames

**id:** windjammers-2

## aliases

- windjammers
- wind jammers
- flying disc tennis
- frisbee pong
- disco voador

**category:** sports

**platform:** PC, Switch, PlayStation and Xbox

## popularity

**evidence:** SteamCharts all-time Steam peak 353 concurrent players, snapshot accessed October 2026 (page snapshot September 2026); Steam-peak rank 4 here. Cross-platform sales unknown; niche mechanics reference.

**source:** https://steamcharts.com/app/1114290

**as of:** 2026-10

## routing

### genres

- sports
- arcade
- duel

### keywords

- flying disc
- frisbee
- bank shot
- lob
- dash
- slapshot
- special meter

