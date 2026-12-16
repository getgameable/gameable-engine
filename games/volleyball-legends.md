# Volleyball Legends

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Play arcade 6v6 volleyball with timed receives, sets, aerial spikes, blocks and dives.

**core loop:** Read the ball, move into position, bump to a teammate, set a hitter or jump to spike/block, then reset for the next rally.

**template:** ball-sport

**template status:** exists

**Base template:** ball-sport

**Start instruction:** Start from the ball-sport template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** ball-sport

**template fit notes:** The candidate ball-sport supplies teams, ball, scoring and resets; add volleyball contact windows, aerial spike/block, serves, dives and character Styles.

## rules

**objective:** Ground the ball on the opponent court and win the match by points; exact current point target and deuce policy unknown.

**lose conditions:** Concede a rally when the ball lands on your court or your return is ruled out/faulted; exact enforcement of net/double-contact/four-hit faults unknown.

**scoring:** Two-team rally score; match results and Yen/progression. Do not import real-world 25-point set rules without verification.

**round structure:** Serve, rally, award point and reset; public pickup 6v6 with separate ranked matches. Current target score and set structure unknown.

### key mechanics

- Two teams have up to 6 players each on opposite sides of a net.
- On your service turn, click/RT to begin and again to choose power; jump-spike serve or let the ball drop into a bump serve.
- Left click/RT bumps on the ground and spikes in midair; Q/LT sets on the ground and blocks in midair.
- Ctrl/X dives to attempt a distant save.
- Use receive–set–attack teamwork; direction and timing at contact determine a useful return or spike.
- Styles/abilities modify play and progression, but exact current stat and ability values are unknown.

## players

**min:** 2

**max:** 12

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump; click bump/air spike, Q set/air block, Ctrl dive; click twice during serve to start/select power.

**gamepad:** Official: RT bump/air spike, LT set/air block, X dive; sticks move/look, jump button; RT begins serve then selects power.

**touch:** Virtual joystick and camera drag; context-sensitive bump/spike, set/block, jump, dive and serve-power buttons.

**movement:** Run/jump/dive with timed ball contacts and directional aerial attacks.

**ai:** No required AI; all 12 court roles are people. A practice ball feeder is optional.

**world:** Rectangular indoor volleyball court divided by a net, with serving areas, bounds and waiting/team-selection space.

## ui hud

- Two-team score and current server/serve prompt
- Ball tracking/landing cue and contact feedback
- Serve power meter
- Ability state/cooldowns and equipped Style
- Team/queue and ranked selection
- Yen and Style/ability progression menus
- Point award, reset and match results

## ui style

**layout:** A large two-team score strip anchors the top-center; serve status/countdown sits close to it and an aiming/ball indicator stays near the center of action. Serving opens a conspicuous power meter, while ability/key prompts sit along the lower edge and lobby Play, Styles, Abilities and currency controls occupy the sides; exact placement changes with input mode.

**typography:** Bold compact sans serif, uppercase sports/status headings, large score digits and dark-outlined white prompts; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF score digits and control text (approximate)
- #242B36 panel and meter backing (approximate)
- #F09B42 one team/active emphasis (approximate)
- #458BE0 opposing team emphasis (approximate)
- #5DCD62 low-power meter zone (approximate)
- #AA62DE high-power meter zone (approximate)

**screens:**

- Lobby/play: court/queue choices, ranked selection and training entry over an anime gym/social lobby.
- Serve: server instruction and a strength meter progressing from green low power to purple high power.
- Rally: top team score with small contact/ability indicators, leaving room to track the ball.
- Point/reset: a point announcement over the court followed by player/ball reset for the next serve.
- Match result/ranked: winner and performance/rank progression over a post-match panel.
- Styles/abilities: rarity-colored roll cards, equipped-style details, spin controls and pity/progression information.
- Profile/settings/spectate: career/profile cards, friends spectating and control options; no ordinary death/game-over screen.

**notes:** The scoreboard and green-to-purple serve meter give the anime ball impacts a readable sports framework. Team colors are approximate and court themes vary; do not copy Haikyuu likenesses, uniforms, signature ability names, score effects, UI art or music.

ui sources: https://trellofinder.com/games/volleyball-legends, https://volleyball-legends.fandom.com/wiki/Updates

## juice

- Start serve: the ball toss and power-selection meter create an explicit anticipation beat with a short sports cue.
- Serve strike: a crisp contact sound sends the ball along a strong readable trajectory; a powerful strike has a more emphatic trail/effect.
- Bump/set: a quick forearm/hand animation, contact tick and new ball arc identify a successful touch.
- Spike: the airborne swing lands with a hard smack, bright impact and fast ball streak; visual force exceeds a routine receive.
- Block: raised hands interrupt the ball with a distinct contact burst and immediate direction change.
- Dive: the player stretches/slides across the floor with movement/contact sounds, making a late save bodily visible.
- Point scored: the top score updates, a point/score effect plays and the rally pauses before repositioning; purchased score effects can change the spectacle.
- Ability use: a named/style-specific burst alters ball or player presentation while the ability indicator becomes unavailable.
- Win: a larger team victory presentation and reward/rank update cap the match; exact fanfare varies by mode.

**look feel:** Bright anime sports presentation, readable ball arcs, strong spike impacts and quick cooperative rally rhythm.

**session length:** Unknown verified match duration; repeated brief rallies until the selected mode's score target.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Two teams of up to 6; serve -> rally -> point -> reset -> match result. Keep score target, deuce/set structure and exact fault enforcement unspecified/configurable; do not assume 25 points.
- **name:** GameState; **role:** Match lifecycle and winners; custom rally state replicates two-team score, serving side/player and rally phase.
- **name:** PlayerState; **role:** Team and identity, match statistics; custom profile owns Yen, Style/ability loadout and progression.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; click/RT bumps on ground or spikes in air, Q/LT sets or blocks, Ctrl/X dives; two click/RT serve inputs begin and choose power.

### actors

- **name:** PlayerStart; **role:** Court/team and waiting-area spawn markers for 12 players.
- **name:** BlockingVolume; **role:** Precise court floor/net collision primitives; custom ball adjudication decides net faults.
- **name:** TriggerBox; **role:** Serving/team-selection zones and coarse court bounds signals; custom solver handles exact ball landing.
- **name:** MeshActor; **role:** Court, net and ball visuals; ball collision/flight is custom because fixed box collision is insufficient.
- **name:** TargetPoint; **role:** Serve positions and rally-reset ball destination.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Run/jump collision coordinated with custom dive/contact windows. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow view.
- **name:** audioComponent; **on:** Custom ball actor; **role:** Receive, spike, block and landing sounds.
- **name:** particleEffect; **on:** Custom ball actor; **role:** Original impact trail/contact effects.
- **name:** worldWidget; **on:** Custom ball actor; **role:** Landing/contact feedback anchored to the ball.

### custom

- **what:** Authoritative volleyball flight, contact direction, timing-dependent impulse, net interaction and ground/out contacts.; **capability:** ball-projectile-physics
- **what:** Rally points on opponent-ground landing or out/fault; configurable score target, deuce/set policy and net/double-contact/four-hit enforcement remain unverified.; **capability:** objective-scoring
- **what:** Two-stage serve power, jump-spike or drop-to-bump serve; timed grounded bump/set, aerial spike/block and Ctrl/X dive save.; **capability:** timing-input-minigames
- **what:** Assign two teams, up to 6 each, serve turns and pickup versus ranked queues.; **capability:** teams-roles-loadouts
- **what:** Style/ability effects and cooldowns affect contacts without inventing current stat values.; **capability:** combat-abilities
- **what:** Yen, Style/ability unlocks and ranked progression persistent across matches.; **capability:** progression-upgrades
- **what:** Validate 12-player contact windows and serve turns with prediction/interpolation and synchronized rally resets.; **capability:** authoritative-network-validation

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Two-team score and current server/serve prompt; Ball tracking/landing cue and contact feedback; Serve power meter; Ability state/cooldowns and equipped Style; Team/queue and ranked selection; Yen and Style/ability progression menus; Point award, reset and match results. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places two sides of PlayerStarts, serving/reset TargetPoints, team/serve TriggerBoxes, precise floor/net BlockingVolumes and court meshes; custom ball actor owns authoritative movement. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 12-player realtime ball and character synchronization with authoritative contacts, prediction/interpolation and shared rally resets.

**ip note:** Avoid Volleyball Legends/Haikyuu branding, character likenesses, anime uniforms, signature ability names, music and UI.

## gsplat fit

**score:** 5

**why:** A captured gym or beach court naturally supplies the setting and scale; only the ball, net collision and players need dynamic interaction.

**adaptation:** Capture a regulation-shaped court, add precise boundary planes and net collision, original athletes and a high-visibility dynamic ball with shadow/landing cue.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- PlayerStart
- BlockingVolume
- TriggerBox
- MeshActor
- TargetPoint
- characterMovement
- cameraArm
- audioComponent
- particleEffect
- worldWidget

### missing

- Authoritative volleyball flight, contact direction, timing-dependent impulse, net interaction and ground/out contacts.
- Rally points on opponent-ground landing or out/fault; configurable score target, deuce/set policy and net/double-contact/four-hit enforcement remain unverified.
- Two-stage serve power, jump-spike or drop-to-bump serve; timed grounded bump/set, aerial spike/block and Ctrl/X dive save.
- Assign two teams, up to 6 each, serve turns and pickup versus ranked queues.
- Style/ability effects and cooldowns affect contacts without inventing current stat values.
- Yen, Style/ability unlocks and ranked progression persistent across matches.
- Validate 12-player contact windows and serve turns with prediction/interpolation and synchronized rally resets.

## capabilities missing

- authoritative-network-validation
- ball-projectile-physics
- combat-abilities
- objective-scoring
- progression-upgrades
- round-phase-orchestration
- timing-input-minigames

**id:** volleyball-legends

## aliases

- volleyball legends
- haikyuu legends
- volley legends
- roblox volleyball
- volei legends
- voleibol roblox

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 43,514 concurrent players (rank 28); 4,043,551,320 lifetime visits (rank 50) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- sports
- team
- volleyball

### keywords

- 6v6
- serve
- bump
- set
- spike
- block
- dive
- court
- rally

