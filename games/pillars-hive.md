# PILLARS

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A last-survivor party battle on isolated pillars with a fresh random item every six seconds.

**core loop:** Balance on a small perch, receive an item, aim it at another player or use it to survive, then reposition for the next drop.

**template:** party-arena

**template status:** exists

**Base template:** party-arena

**Start instruction:** Start from the party-arena template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** arena-party

**template fit notes:** Arena-party supplies elimination rounds and survivor results; add timed random inventory grants and persistent wins.

## rules

**objective:** Be the final surviving player.

**lose conditions:** Elimination removes a player from the current round; last survivor wins. Exact fall boundary and damage values unknown.

**scoring:** Wins and eliminations persist; precise tie handling unknown.

**round structure:** Fast repeating free-for-all rounds; fixed duration unknown.

### key mechanics

- 12-player free-for-all.
- Grant a random item every 6 seconds.
- End the round when only one player remains.
- Persist both elimination and win totals; item distribution and duplicate rules unknown.

## players

**min:** unknown

**max:** 12

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Separated tall pillars around open gaps; exact pillar dimensions and placement unknown.

## ui hud

- Verified systems: saved wins and eliminations.
- Proposed HUD: alive count, health, held item/ammo, 6-second next-drop countdown, round winner, saved-stat leaderboard, spectate/next-round screen.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Typical Fortnite combat framing: white crosshair at center, health/shield lower-left, equipped item/ammo and rarity-colored slots lower-right, with alive/round information toward the upper-right. Keep the tall pillar silhouettes unobstructed; saved wins/eliminations belong in a compact scoreboard, while the precise position and presence of a custom next-item countdown are unverified.

**typography:** Condensed heavy sans serif for status headings, clean white numeric HUD labels with dark shadow; native Fortnite-inspired approximation; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF reticle/counters (approximate native HUD)
- #1D2940 translucent score panels (approximate)
- #63D64E health fill (approximate)
- #40B9EF shield fill (approximate)
- #F4D64D win/item emphasis (approximate)

**screens:**

- Island entry/instructions: short rule display and ready countdown over the pillar arena, using native Creative-style text; exact custom card unverified.
- Active round: compact combat HUD with changing held items, alive state and saved-stat access.
- Eliminated/spectate: native spectator controls while remaining players fight on their pillars.
- Round winner: last-survivor result and updated saved wins/eliminations, followed by a fast reset; exact banner artwork unverified.
- Scoreboard: saved wins/eliminations in rows rather than a collectible inventory.
- Pause: Fortnite menu/settings over the networked round; no verified custom shop or high-score-name-entry screen.

**notes:** The identifying feedback is the six-second random-item rhythm and sudden aerial reversals. Custom HUD geometry/audio are sparsely documented, so native framing and hex values are approximations; do not copy Hive branding, Fortnite assets, skins, UI art or sounds.

ui sources: https://www.teamhive.org/, https://www.youtube.com/watch?v=pUFt2ZIy9CY, https://www.youtube.com/watch?v=Te_tCEHN3GY

## juice

- Item grant: a random item enters/changes the loadout every six seconds; typical native feedback is a slot/icon update and pickup/equip cue, with no verified custom fanfare.
- Equip surprise: the held model visibly changes and its native ready sound immediately communicates what the player can do.
- Ranged hit: native floating damage numbers and impact ticks confirm contact across the gap.
- Knockback/explosion: blast particles, loud weapon audio and bodily displacement turn one hit into a possible fall.
- Take damage: shield/health fall with native directional flash and shield impact cues.
- Fall/eliminate: the avatar drops out of the elevated arena and native elimination feedback hands over to spectating.
- Last survivor: the round resolves, the winner/stat display updates and a result cue precedes the fast reset; bespoke sound unverified.

**look feel:** Exposed vertical arena, comic item surprises, short tense bursts followed by sudden reversals; original soundtrack unknown.

**session length:** 25.1 minutes observed average session time in the retrieved Fortnite.GG island-page snapshot; round/completion duration unknown. This is a changing analytics metric, not a prescribed game timer.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 12-player free-for-all; repeating elimination rounds, respawnDelay=-1 during a round, last survivor wins; derive ready/play/result/reset flow and possess spectator on elimination. Minimum players, tie handling and round duration remain unknown.
- **name:** GameState; **role:** Alive seats, round phase, winner and next 6-second item-grant deadline.
- **name:** PlayerState; **role:** Current eliminations, wins and held-item state; load/save totals through custom persistence.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.
- **name:** Spectator; **role:** Eliminated seats observe until the next round; cannot compete or receive active-player grants.

### actors

- **name:** PlayerStart; **role:** One spawn per separated pillar; support up to 12 seats; exact positions unknown.
- **name:** MeshActor; **role:** Tall isolated pillars and original arena scenery; exact dimensions unknown.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** KillVolume; **role:** Eliminate a falling player via the round death hook, without respawning mid-round; boundary height/halfExtents remain unknown.
- **name:** Projectile; **role:** Swept damaging throwable/item shots with owner attribution; speed, damage, gravityScale, bounces and lifeSpan come from the authored item catalog, not guessed Fortnite values.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** audioComponent; **on:** GameMode; **role:** Original item-grant, hit and round-result cues.

### custom

- **what:** Random item catalog, distribution and duplicate policy for grants every 6 seconds; odds and item set unknown.; **capability:** configurable-content-tables
- **what:** Held-item ownership and item-specific use, survival and knockback effects; GameMode runs the 6-second grant timer.; **capability:** item-interaction-states
- **what:** Save and restore account wins and elimination totals.; **capability:** persistent-state

**hud:** matchSummary(): current eliminations and round winner; extra widgets: alive count, health, held item/ammo, next-drop countdown (6 seconds), saved wins/eliminations and spectate/next round.

**level:** src/level.json places pillar MeshActors with BlockingVolume collision, up to 12 PlayerStarts and the KillVolume; items/Projectile actors spawn at runtime. Fall height and pillar layout are unresolved source details. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 12 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use PILLARS only as a reference/search label. Do not ship its title, creator branding (hive), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 3

**why:** Captured scenery supports striking height, but isolated playable pillars need exact collision and dynamic items.

**adaptation:** Capture a quarry or sea stacks; overlay simple collision platforms and use original throwable gadgets with a visible fall boundary.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- MeshActor
- BlockingVolume
- KillVolume
- Projectile
- characterMovement
- cameraArm
- cameraComponent
- audioComponent

### missing

- Random item catalog, distribution and duplicate policy for grants every 6 seconds; odds and item set unknown.
- Held-item ownership and item-specific use, survival and knockback effects; GameMode runs the 6-second grant timer.
- Save and restore account wins and elimination totals.

## capabilities missing

- configurable-content-tables
- item-interaction-states
- persistent-state
- progression-upgrades
- round-phase-orchestration

**id:** pillars-hive

## aliases

- pillars
- hive pillars
- random item pillars
- last one standing on pillars
- 7786-0958-2481

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 22,283 players right now in retrieved island-page snapshot; 44,613 all-time peak on 2026-06-26. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/7786-0958-2481

**as of:** 2026-10

## routing

### genres

- party
- survival
- pvp

### keywords

- pillars
- random items
- six seconds
- knock off
- last standing

