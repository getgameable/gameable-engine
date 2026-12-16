# BOX PVP

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A compact elimination shooter where sixteen players fight with construction and edits until one survives.

**core loop:** Build cover, edit a shooting opening, land a shotgun shot, close the edit and reposition to challenge the next opponent.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** battle-royale

**template fit notes:** Battle-royale supplies solo elimination and last-survivor flow. Add tight-box spawning, editable builds and winner loadout carry-over; full-island looting is unnecessary.

## rules

**objective:** Be the last player alive.

**lose conditions:** Elimination ends participation in the round; reset for the next round. Exact storm and round timer unknown.

**scoring:** Eliminations and wins save; a round winner starts the following round with legendary loot.

**round structure:** 16-player solo elimination rounds; round count and time limit unknown.

### key mechanics

- Classic box-fight rules; place and edit construction to create cover and firing angles.
- 200-pump damage capability is advertised; exact weapon/version and health configuration unknown.
- Last survivor wins.
- Win a round to receive legendary starting loot next round.
- Save wins and eliminations.

## players

**min:** unknown

**max:** 16

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; left mouse fire, right mouse aim, R reload, 1–5 inventory; Q build, F edit, mouse select/place/confirm construction.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; RT fire, LT aim, reload/context button, shoulder buttons cycle inventory; separate build/edit mode.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; aim/fire/reload and inventory buttons plus build/edit palette. Poor fit for competitive rapid edits without input matching.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Confined box-fight arena whose sightlines are reshaped by player-built walls, floors and ramps.

## ui hud

- Verified systems: saved eliminations/wins and winner loot bonus.
- Proposed HUD: health/shield, crosshair, ammo/reload, weapon slots, materials, build/edit grid and ownership, alive count, eliminations, spectator selection, round winner and next-round loot notice.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Typical native Fortnite HUD: small reticle at center; green health and blue shield bars lower-left; ammo, five weapon slots, materials and build controls lower-right. Alive/round information and eliminations sit in the upper-right/peripheral scoreboard region, while build ownership, piece health and edit squares appear directly on the targeted wall; no custom panel coordinates are verified.

**typography:** Condensed heavy sans serif for round/status headings, plain white numerals and small keycaps with dark shadow; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF reticle/status text (approximate native HUD)
- #18273C translucent HUD backing (approximate)
- #64D34B health (approximate)
- #36B7EA shield/edit highlights (approximate)
- #ED5851 blocked/enemy ownership warnings (approximate)
- #F5CD4E win/loot emphasis (approximate)

**screens:**

- Ready: short native round countdown over the enclosed fight space.
- Fight/build: native weapon/material HUD and translucent targeted-piece health/ownership prompts.
- Edit: blue square edit grid on the wall with selected cutout cells and confirm/reset prompts.
- Eliminated/spectate: player viewpoint controls while survivors finish the round.
- Winner/next round: last-standing result, saved wins/eliminations and winner loot bonus where enabled; exact bonus artwork unverified.
- Scoreboard/pause: row-based stats and Fortnite system/settings panels, rather than a persistent economy shop.

**notes:** Targeted wall ownership/edit feedback and immediate shotgun readability are the distinguishing presentation, with little space for decorative HUD. Native colors/layout are a plausible baseline; do not copy Hive branding, Fortnite UI assets, weapon models, skins, arena or sound recordings.

ui sources: https://www.fortnite.com/@hive/2515-6266-7600?lang=en-US, https://www.teamhive.org/

## juice

- Place wall: translucent blueprint snaps into a solid piece with a building sound and material-count change.
- Edit confirm: highlighted grid cells resolve instantly into an opening with a crisp edit cue; the visible silhouette changes before the next shot.
- Blocked placement: the ghost piece becomes red/unavailable, communicating collision or ownership without a full-screen error.
- Shotgun hit: muzzle flash and a heavy report coincide with floating damage digits; this island advertises 200-pump capability.
- Shield break: blue shard/flash and crack sound distinguish depleted shield from ordinary shield damage.
- Structure break: cracking geometry and debris expose the opponent with a loud destruction cue.
- Eliminate: native elimination text/sound and avatar dissolution update saved eliminations and remaining-player state.
- Win: last survivor receives a round result, saved win and documented winner bonus if enabled; exact reward sting unverified.

**look feel:** Fast close-range peeks, construction audio tells and high-stakes shotgun bursts.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 16 solo players; elimination rounds with respawnDelay=-1, last survivor wins, then reset. Winner receives legendary starting loot next round. No assumed storm, timer or round count.
- **name:** GameState; **role:** Alive seats, current/previous round winner and pending next-round loot bonus.
- **name:** PlayerState; **role:** Round eliminations/wins plus loaded lifetime totals and current loadout.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.
- **name:** Spectator; **role:** Possess after elimination until next-round reset.

### actors

- **name:** PlayerStart; **role:** Box-arena starting seats for up to 16 players.
- **name:** MeshActor; **role:** Confined box-fight arena shell; runtime player structures use custom construction/collision.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Projectile; **role:** Owner-attributed swept shots for projectile weapons; speed, damage, gravityScale, bounces and lifeSpan supplied by custom weapon data; hitscan handled separately.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.

### custom

- **what:** Owned grid construction placement and edit validation for walls, floors and ramps.; **capability:** construction-placement
- **what:** Runtime collision updates for constructed/edited/destroyed structures; static BlockingVolume alone cannot provide this.; **capability:** mutable-world-collision
- **what:** Validate and replicate construction ownership/edits, shots and hits for 16 players.; **capability:** authoritative-network-validation
- **what:** Aiming, weapon selection, ammunition/reload, hitscan where needed and authored weapon effects; seasonal catalog and exact weapon parameters unknown.; **capability:** weapon-handling
- **what:** Damage/shield resolution including advertised 200-pump capability; exact shotgun/version and health configuration remain unknown.; **capability:** combat-abilities
- **what:** Save and restore wins and eliminations.; **capability:** persistent-state
- **what:** Assign legendary starting loadout to the previous round winner; exact weapon list unknown.; **capability:** teams-roles-loadouts
- **what:** Scale room replication/interest management beyond 12 seats to the advertised 16.; **capability:** large-session-streaming

**hud:** matchSummary(): eliminations, wins and winner; extra widgets: alive count, health/shield, held weapon/ammo, edit/build feedback and next-round legendary bonus.

**level:** src/level.json places arena MeshActors, BlockingVolume shell and up to 16 PlayerStarts. Player construction and Projectile shots spawn at runtime; no invented storm volume. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 16 players; server-authoritative movement, shots, damage, inventory and eliminations; replicate construction edits when enabled.

**ip note:** Use BOX PVP only as a reference/search label. Do not ship its title, creator branding (hive), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 2

**why:** The defining mechanic continuously reshapes cover; a captured scene cannot itself supply editable walls.

**adaptation:** Use a captured warehouse shell with a separate destructible grid inside; keep splat geometry outside buildable cells.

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
- Projectile
- characterMovement
- cameraArm
- cameraComponent

### missing

- Owned grid construction placement and edit validation for walls, floors and ramps.
- Runtime collision updates for constructed/edited/destroyed structures; static BlockingVolume alone cannot provide this.
- Validate and replicate construction ownership/edits, shots and hits for 16 players.
- Aiming, weapon selection, ammunition/reload, hitscan where needed and authored weapon effects; seasonal catalog and exact weapon parameters unknown.
- Damage/shield resolution including advertised 200-pump capability; exact shotgun/version and health configuration remain unknown.
- Save and restore wins and eliminations.
- Assign legendary starting loadout to the previous round winner; exact weapon list unknown.
- Scale room replication/interest management beyond 12 seats to the advertised 16.

## capabilities missing

- authoritative-network-validation
- combat-abilities
- construction-placement
- item-interaction-states
- mutable-world-collision
- objective-scoring
- persistent-state
- teams-roles-loadouts
- weapon-handling

**id:** box-pvp-hive

## aliases

- box pvp
- box fights
- boxfight
- hive box pvp
- boxfights fortnite
- 2515-6266-7600

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 9,216 players right now in retrieved island-page snapshot; 130,644 all-time peak on 2023-12-02. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/2515-6266-7600

**as of:** 2026-10

## routing

### genres

- shooter
- boxfight
- survival

### keywords

- box fights
- edit
- 200 pump
- last standing
- legendary loot

