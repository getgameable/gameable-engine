# NBA Jam (1993)

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Over-the-top two-on-two basketball with turbo, huge dunks, permissive contact and hot-streak fire.

**core loop:** Sprint into space, pass to your partner, leap for a dunk or shoot a three, then shove, steal or block on defence.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** Candidate family supplies basketball scoring and teams; simplify to 2v2 and permissive contact, adding turbo, spectacular dunks and an on-fire streak state.

## rules

**objective:** Outscore the other two-player team across four quarters.

**lose conditions:** Lower score at the end loses; ties require overtime; original arcade credit/continue flow can stop play between purchased periods.

**scoring:** Inside-arc baskets/dunks = 2; outside-arc shots = 3. Consecutive unanswered makes trigger fire rather than an extra point multiplier.

**round structure:** Four short arcade quarters; cabinet timer settings vary, so do not assume a universal real-time duration.

### key mechanics

- Two athletes per side; CPU fills unoccupied seats and handles the unselected teammate in single-human team play.
- Turbo is a rechargeable resource used for speed and spectacular dunks; recover when not held.
- After three consecutive baskets without the opponent scoring, the scorer becomes on fire with improved shooting and unlimited turbo.
- Shoving is permitted; no ordinary personal fouls/free throws or standard full simulation rulebook.
- Goaltending remains a relevant restriction, with fire-mode exceptions; use original cabinet rules as the target.
- Player attributes and situational catch-up behaviour influence outcomes; do not copy hidden team-specific cheats.

## players

**min:** 1

**max:** 4

**mode:** pvp

**local or online:** local; arcade four-player cabinet

**camera:** side

## controls

**keyboard mouse:** Gizmo adaptation: WASD move, J pass/steal, K shoot/block, Shift turbo; no original PC mapping.

**gamepad:** Gizmo layout: stick move, A pass/steal, X shoot/block, RT turbo; combine turbo with defence for shove.

**touch:** Gizmo adaptation: joystick and three large contextual buttons for pass, shoot and turbo.

**movement:** Planar court movement, turbo sprints, exaggerated jumps and dunks.

**ai:** CPU teammate passes/shoots and defends; opponents pursue ball, block, shoot and exploit open lanes.

**world:** Compact full basketball court shown from a scrolling elevated sideline view, with two hoops and three-point arcs.

## ui hud

- Credit/join screen and team/player selection
- Team scores and quarter clock
- Player markers
- Turbo meters
- On-fire notification and flaming ball feedback
- Shot-clock/violation notices where applicable
- Halftime/quarter transition and continue prompt
- Final score and win record

## ui style

**layout:** Four player name/status blocks and their horizontal TURBO bars run across the top, matching the four possible seats. Team scores and the quarter/game clock occupy a compact display along the bottom-centre; coloured numbered markers follow controlled athletes while the court stays free of detailed play diagrams.

**typography:** Heavy compressed uppercase bitmap sports text, bevel/shadow on large result words and blocky timer digits; Google Font: Barlow Condensed (ExtraBold substitute, rasterize for arcade feel).

**palette:**

- #FFFFFF player names and score digits
- #FFFF00 turbo fill and highlight words
- #FF3A20 fire/low-turbo accents
- #3B69E8 alternate player markers
- #000000 status-strip backing and text outlines

**screens:**

- Title/attract: giant metallic sports title, demonstrations and credit/join prompts.
- Initials/team select: initials entry for record tracking, team logos and digitised player portraits/stat bars.
- Tip-off: team introduction and immediate centre-court jump ball.
- Quarter/halftime: large quarter score, player statistics and timed buy-in/continue prompt.
- Final: final score and player/team win-record feedback, then another-game/continue flow.
- Records/attract: saved initials records and demo loop; original arcade has no native pause or modern season-management menu.

**notes:** The four TURBO blocks, digitised action and loud spoken reactions make the HUD feel like a multiplayer arcade cabinet; colours are estimates. Replace NBA/team marks, player likenesses, title art, sprites and announcer recordings.

ui sources: https://www.arcade-museum.com/Videogame/nba-jam, https://www.arcade-history.com/game/1733/, https://racketboy.com/together-retro/together-retro-game-club-nba-jam

## juice

- Turbo: bar drains during faster movement and spectacular jumps, then visibly refills when released.
- Shot: ball leaves in an exaggerated high arc with a spoken attempt call; a made basket updates score with net sound.
- Dunk: player launches far above the rim, slams down with a huge impact and emphatic announcer shout.
- Shove: victim tumbles across the floor with a hard comic thud and dropped possession.
- Block: sharp slap, abrupt ball deflection and excited spoken response.
- On fire: consecutive scoring triggers a large spoken call; ball flames and fiery trails make the hot streak visible, turbo stays available.
- Quarter end: buzzer stops play and an oversized transition/stat panel replaces court action.
- Match win/loss: final buzzer, player reactions and final score lead into record/continue feedback.

**look feel:** Digitised athletes, impossible aerial dunks, exuberant announcer and hard impacts; immediate noisy arcade pace.

**session length:** Planning estimate: 5–12 minutes for a full game; cabinet settings and credit flow vary.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 2v2 across four cabinet-configured short quarters, overtime on ties. Inside-arc/dunks 2 and outside-arc 3. Credit/continue gates between purchased periods. Permissive shoves, no ordinary personal fouls/free throws; preserve cabinet goaltending restrictions and fire exceptions.
- **name:** GameState; **derive:** defineActor; **role:** Publish score, quarter/clock, credit/continue phase, possession and on-fire state; do not assume universal quarter length.
- **name:** PlayerState; **derive:** defineActor; **role:** Team, controlled athlete, points, turbo meter, unanswered basket streak, on-fire state and athlete attributes.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move selected athlete, pass/steal, shoot/block, turbo and turbo-defence shove; switch teammate possession/control as needed.
- **name:** AIController; **derive:** defineAIController; **role:** Possess unoccupied athletes and unselected teammate; custom team tactics select passing, defence and shots.
- **name:** CharacterActor; **derive:** defineActor; **role:** Four original athletes with exaggerated jump/dunk, shove, steal and block clips.

### actors

- **name:** PlayerStart; **role:** Four athlete starts and inbound restart poses.
- **name:** TargetPoint; **role:** Hoops, passing lanes and defensive anchors.
- **name:** TriggerBox; **role:** Hoop crossing, arc and boundary candidates for custom scoring/violations.
- **name:** BlockingVolume; **role:** Court barriers and backboard boxes.
- **name:** MeshActor; **role:** Original court, hoops and backboards.
- **name:** CameraActor; **role:** Scrolling elevated sideline view.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom basketball actor; **role:** Ball follows custom possession/flight/dunk state.
- **name:** particleEffect; **on:** Custom basketball actor; **role:** Fire effect while streak active.
- **name:** audioComponent; **on:** GameMode; **role:** Original generic announcer/impact/score cues.
- **name:** worldWidget; **on:** CharacterActor athlete; **role:** Player marker and turbo/fire cues.

### custom

- **what:** Arcade possession/pass/shot/dunk/rim solver with athlete attributes and configured situational catch-up behavior; omit hidden team cheats; **capability:** ball-projectile-physics
- **what:** Rechargeable turbo; three unanswered baskets gives scorer improved shooting and unlimited turbo, with streak reset on opponent scoring; **capability:** combat-abilities
- **what:** Shove/steal/block, goaltending and fire exceptions using original cabinet rule configuration; **capability:** objective-scoring
- **what:** CPU fills empty seats/unselected teammate; coordinate passing, shooting, defence and control switching; **capability:** tactical-team-ai
- **what:** Local four-player controller assignment and cabinet credit/continue flow at period transitions; **capability:** local-multiplayer-input

**hud:** matchSummary() for match outcome and player score; extra widgets: Credit/join screen and team/player selection; Team scores and quarter clock; Player markers; Turbo meters; On-fire notification and flaming ball feedback; Shot-clock/violation notices where applicable; Halftime/quarter transition and continue prompt; Final score and win record

**level:** src/level.json places four starts, hoop/arc sensors, tactical targets, court collision and scrolling sideline camera. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Original requires none beyond local input; Gizmo online version needs realtime four-player possession/contact sync.

**ip note:** Avoid NBA/team branding, real athlete likenesses, NBA Jam title, announcer recordings/catchphrase audio and digitised sprites.

## gsplat fit

**score:** 4

**why:** A captured street court suits human athletes; exaggerated dunk heights and fire effects need clear dynamic geometry.

**adaptation:** Use a captured outdoor court with original players, a scrolling side camera and generic streak effects.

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
- MeshActor
- CameraActor
- mesh
- particleEffect
- audioComponent
- worldWidget
- characterMovement

### missing

- Arcade possession/pass/shot/dunk/rim solver with athlete attributes and configured situational catch-up behavior; omit hidden team cheats
- Rechargeable turbo; three unanswered baskets gives scorer improved shooting and unlimited turbo, with streak reset on opponent scoring
- Shove/steal/block, goaltending and fire exceptions using original cabinet rule configuration
- CPU fills empty seats/unselected teammate; coordinate passing, shooting, defence and control switching
- Local four-player controller assignment and cabinet credit/continue flow at period transitions

## capabilities missing

- ball-projectile-physics
- combat-abilities
- item-interaction-states
- survival-hazard-systems
- tactical-team-ai
- teams-roles-loadouts

**id:** nba-jam-1993

## aliases

- nba jam
- nbajam
- boomshakalaka basketball
- 2 on 2 basketball
- basquete arcade

**category:** sports

**platform:** Arcade cabinet; later console ports; this card targets original arcade rules

## popularity

**evidence:** More than 20,000 arcade units sold by 2012 according to the cited historical account; separate arcade-cabinet metric, not consumer copies or unique players.

**source:** https://en.wikipedia.org/wiki/NBA_Jam_(1993_video_game)

**as of:** 2012

## routing

### genres

- sports
- basketball
- arcade

### keywords

- 2v2
- turbo
- on fire
- dunk
- shove
- three pointer
- arcade cabinet

