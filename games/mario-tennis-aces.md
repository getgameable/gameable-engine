# Mario Tennis Aces

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Tennis with an energy economy, precision power shots, time-slow defence and breakable rackets.

**core loop:** Read the opponent, move into position, select a shot type, charge when safe and decide whether to spend energy.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** paddle-ball

**template fit notes:** Candidate family supplies alternating returns, court boundaries and point resets; add tennis service/scoring, energy, racket durability and synchronised slow-time.

## rules

**objective:** Win the selected tennis match or exhaust the opponent’s rackets in rulesets permitting knockouts.

**lose conditions:** Lose a point for a second bounce, net or out return; losing all available rackets causes a KO under standard special-shot rules.

**scoring:** Tennis points love/15/30/40, deuce and advantage; games/set structure depends on selected short or extended rules.

**round structure:** Singles or doubles; match length and racket allowance are settings rather than a single universal format.

### key mechanics

- Topspin, slice, flat, lob and drop shots give different trajectories and recovery demands.
- Charging increases shot strength but restricts movement; cancel a charge to reposition.
- Rallies and well-timed trick shots fill energy; late trick shots may spend energy instead.
- Zone Shot aims a powerful return; Zone Speed spends energy to slow the action for defence.
- A mistimed block damages the racket; a Special Shot can break it in one hit. Simple mode removes energy/special mechanics.
- Serve diagonally into the service box; two consecutive faults concede a point. Change server each game.

## players

**min:** 1

**max:** 4

**mode:** pvp

**local or online:** local or online

**camera:** fixed

## controls

**keyboard mouse:** Gizmo adaptation: WASD move; J/K/L topspin/slice/flat; I lob; Space trick; E special; hold Shift defensive slow.

**gamepad:** Original: LS move, A topspin, B slice, Y flat, up+X lob, down+X drop; RS flick trick; R/ZR Zone Shot at a star or hold for Zone Speed; L/ZL Special Shot at full energy.

**touch:** Gizmo adaptation: joystick plus shot buttons, energy ability buttons and tap-to-aim special; slow-time synchronisation needs explicit rules.

**movement:** Court movement, lunges, jumps and timed racket swings.

**ai:** CPU tracks ball landing, chooses shot placement, charges safely and spends energy on defence or finishers.

**world:** Divided tennis court with net, service boxes and out lines; optional authored stage hazards.

## ui hud

- Character/court/rules selection
- Point, game and set scores
- Serve indicator
- Energy gauges
- Racket count and damage
- Charge/star landing markers
- Special-shot aiming reticle
- Point/KO announcements
- Tournament bracket, pause and results

## ui style

**layout:** Compact point/game/set boxes sit in the upper-left, while player portraits, curved colour-changing energy gauges and small racket-stock icons occupy the upper corners. Coloured ball trails and star-shaped landing/charge markers sit directly on court; aiming a Zone Shot temporarily brings a large reticle into the opponent half.

**typography:** Rounded heavy sans-serif with white outlines, bold numeric scores and large slanted announcement capitals; Google Font: Nunito Sans (ExtraBold substitute).

**palette:**

- #FFFFFF scores and announcement faces
- #183D82 dark-blue score-panel backing
- #FFD440 charged energy and star accents
- #E94640 low-energy gauge and shot accents
- #36C3EF blue energy/shot accents

**screens:**

- Title/mode menu: character tennis artwork with bright panel choices.
- Character/court/rules: portrait grid, large preview and simple/standard rule choices.
- Ready/serve: court introduction and small score panel before a serve.
- Pause: overlaid controls, restart/quit and options.
- Point/game/set: oversized result words, score update and character reactions.
- Match/KO results: winner pose, final scores and replay/rematch choices.
- Tournament/adventure: bracket progression or illustrated node map and dialogue panels.

**notes:** The energy gauge and racket stock make a tennis scoreboard read like a light fighting game; palette is approximate. Replace character art, courts, star symbols, special-shot cutaways, logo and music.

ui sources: https://www.nintendo.com/en-gb/games/oms/mario-tennis-aces/gameplay/?a=gameplay, https://gamefaqs.gamespot.com/switch/230455-mario-tennis-aces/faqs/76048/gameplay-and-controls, https://www.mariowiki.com/Category%3AMario_Tennis_Aces_screenshots

## juice

- Ordinary return: sharp racket pop, small flash and a ball trail whose colour distinguishes shot type.
- Max charge: racket flashes at full charge; release produces a stronger impact and faster-looking trail.
- Trick shot: exaggerated leap/slide, sparkling contact and a noticeable energy-gain cue when timed well.
- Zone aiming: time slows, camera frames the aiming action and reticle moves over the opposite court.
- Zone Speed: tinted/altered-time presentation and rush effect make the slowed rally legible while energy drains.
- Perfect block: bright impact and solid return sound; mistimed block visibly damages the racket.
- Racket break: racket shatters with a crack and prominent announcement, removing a stock or causing KO.
- Point/match: large point/game/set text, announcer and crowd response accompany celebratory or disappointed animations.

**look feel:** Bright animated athletes, exaggerated racket effects and fast tactical rallies with occasional slow-motion aiming.

**session length:** Planning estimate: 3–10 minutes for short matches; extended formats longer.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Singles or doubles with configured games/sets and racket allowance. Love/15/30/40, deuce/advantage; net/out/second bounce loses point. Alternate server per game; two serve faults lose point; racket exhaustion can KO in enabled modes.
- **name:** GameState; **derive:** defineActor; **role:** Publish server, points/games/sets, rally/serve phases, energy, rackets and Simple versus special rules.
- **name:** PlayerState; **derive:** defineActor; **role:** Team/seat, tennis point/game/set score, energy, remaining rackets and charge state.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Move, charge/cancel, choose topspin/slice/flat/lob/drop, timed trick/block, Zone Shot aim, Zone Speed and Special Shot.
- **name:** AIController; **derive:** defineAIController; **role:** Possess CPU tennis athletes, focus landing point and navigate to custom chosen return positions.
- **name:** CharacterActor; **derive:** defineActor; **role:** Two/four animated tennis athletes; custom charge restricts movement and supports recovery/trick lunges.

### actors

- **name:** PlayerStart; **role:** Two singles or four doubles starting poses.
- **name:** TriggerBox; **role:** Diagonal service boxes, baseline and sideline candidate regions for judge.
- **name:** BlockingVolume; **role:** Court limits and net obstacle bounds.
- **name:** MeshActor; **role:** Court/net and racket visuals.
- **name:** CameraActor; **role:** Court overview for readable singles/doubles.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** mesh; **on:** Custom tennis ball actor; **role:** Ball render follows spin/flight/contact simulation.
- **name:** particleEffect; **on:** CharacterActor athlete; **role:** Zone/Special charge and impact effects.
- **name:** worldWidget; **on:** CharacterActor athlete; **role:** Energy, racket damage and charge feedback.

### custom

- **what:** Shot-specific spin/flight, racket contact, bounce count and court/service-line judgments; **capability:** ball-projectile-physics
- **what:** Shot charging/cancel, trick timing and timed blocks; late tricks spend energy, missed blocks damage rackets and Special Shot may break one; **capability:** timing-input-minigames
- **what:** Energy gain/spend, Zone Shot, Zone Speed, Special Shot, configured racket KO and Simple-mode disabling; **capability:** combat-abilities
- **what:** Shared slow-action clock and authoritative contact/energy reconciliation; **capability:** authoritative-network-validation
- **what:** CPU landing prediction, recovery position, shot placement and energy decisions; **capability:** tactical-team-ai

**hud:** matchSummary() for match outcome and player score; extra widgets: Character/court/rules selection; Point, game and set scores; Serve indicator; Energy gauges; Racket count and damage; Charge/star landing markers; Special-shot aiming reticle; Point/KO announcements; Tournament bracket, pause and results

**level:** src/level.json places court/net collision, service/line triggers, two/four PlayerStarts and overhead CameraActor. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime ball and swing sync for 2–4; server owns line calls, energy and slow-time transitions.

**ip note:** Avoid Mario/Nintendo characters, special-shot animations, music, courts and UI art.

## gsplat fit

**score:** 4

**why:** Real courts and 3D athletes suit splats, while slow-time powers and spectacular trajectories require strong overlays.

**adaptation:** Capture a tennis club, retain court geometry, and use original athletes with generic power shots and visible energy effects.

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
- particleEffect
- worldWidget
- characterMovement

### missing

- Shot-specific spin/flight, racket contact, bounce count and court/service-line judgments
- Shot charging/cancel, trick timing and timed blocks; late tricks spend energy, missed blocks damage rackets and Special Shot may break one
- Energy gain/spend, Zone Shot, Zone Speed, Special Shot, configured racket KO and Simple-mode disabling
- Shared slow-action clock and authoritative contact/energy reconciliation
- CPU landing prediction, recovery position, shot placement and energy decisions

## capabilities missing

- authoritative-network-validation
- ball-projectile-physics
- item-interaction-states
- objective-scoring
- survival-hazard-systems
- timing-input-minigames

**id:** mario-tennis-aces

## aliases

- mario tennis
- tennis aces
- tenis mario
- tênis do mario
- tennis with power shots

**category:** sports

**platform:** Nintendo Switch

## popularity

**evidence:** 4.50 million copies by December 31, 2022; unit-sales rank 4 here.

**source:** https://en.wikipedia.org/wiki/Mario_Tennis_Aces

**as of:** 2022-12

## routing

### genres

- sports
- tennis
- party

### keywords

- rally
- energy
- zone shot
- racket break
- lob
- slice
- doubles

