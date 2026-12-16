# TILTED ZONE WARS (AM)

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A solo endgame practice shooter in a dense town with randomized round loadouts and last-survivor victory.

**core loop:** Assess the random kit, take a rooftop or room, build cover and rotate through combat toward the safe area.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** battle-royale

**template fit notes:** Battle-royale gives safe-area survival and spectator flow; skip the long loot phase, distribute random kits and spawn directly in town.

## rules

**objective:** Be the final player standing.

**lose conditions:** Being eliminated removes you for the round; storm damage and zone timing are unknown in public descriptions.

**scoring:** Round wins; elimination-point formula and persistence unknown.

**round structure:** Repeated solo zone-wars rounds for up to 16; duration unknown.

### key mechanics

- Give each player a random loadout each round.
- Keep player name tags enabled.
- Two players may spawn in the same building.
- Use construction/editing and endgame rotations characteristic of zone wars; exact storm path/radii unknown.
- Last player standing wins.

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

**world:** Dense town blocks with interiors and roof-height differences, overlaid with player construction and a zone boundary.

## ui hud

- Verified display: player name tags.
- Proposed HUD: health/shield, ammo, inventory, materials, edit controls, safe-zone boundary/map and next movement timer, alive count, round result and spectate controls.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** The familiar Fortnite combat layout keeps health/shield lower-left and ammo, loadout, materials/build controls lower-right, with reticle centered and storm/minimap/alive information toward upper-right. Name tags are explicitly enabled above players, an important additional layer over building roofs and edited structures; precise island-specific status widgets are not documented.

**typography:** Bold condensed sans serif for status headings, white shadowed counters, small keycaps and clear overhead player names; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF player tags, reticle and counters (approximate)
- #1A2941 HUD/score backing (approximate)
- #64D44A health (approximate)
- #36B9EF shield (approximate)
- #A95ADE storm/timer warning (approximate)
- #F4D34F round-win emphasis (approximate)

**screens:**

- Round start: spawn with randomized loot in/around the urban buildings under a brief ready/countdown state.
- Combat: standard weapon/build HUD plus enabled player name tags, storm position and remaining-player status.
- Storm warning: native safe-zone/movement notice and timer, with the live purple boundary in the world.
- Eliminated: native death/spectator transition while the solo last-survivor round continues.
- Round result: winner and elimination/placement information, then the next quick reset; exact custom result design unverified.
- Scoreboard/pause: native score rows, map and Fortnite settings/leave overlay; no central collecting shop established.

**notes:** Enabled name tags and moving-storm pressure overlay rooftop/urban fighting; these distinguish it from an anonymous box arena. Native UI is the inferred baseline; avoid PrettyBoy branding, exact Tilted landmarks, Fortnite assets, skins and recorded audio.

ui sources: https://www.fortnite.com/@prettyboy/3729-0643-9775, https://dotesports.com/fortnite/news/top-10-fortnite-zone-wars-maps

## juice

- Ready/spawn: a short countdown and equip cues precede immediate encounters with the randomized loadout.
- Tag enemy: overhead name tags keep player identity visible during peeks; shots add native damage numbers and contact ticks.
- Shield crack: a sharp crack and blue fragments signal the transition to health damage.
- Build/edit: blueprint placement, edit-grid confirmation and piece destruction sounds rapidly announce cover changes.
- Storm closes: the purple wall moves through the city and storm text/timer updates; its ambience warns before contact.
- Storm damage: purple edge tint and recurring damage ticks push movement, while the health bar drains.
- Eliminate: native kill confirmation and dissolution remove an opponent and reduce the alive count.
- Last survivor: native round victory/status feedback pauses the fight before a reset; an island-specific fanfare is unverified.

**look feel:** Immediate urban encounters, rooftop peeks and nostalgic location identity; specific landmark layout should be replaced.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 16 solo players; random loadout each round, last survivor wins, eliminated seats spectate with respawnDelay=-1; derive reset flow. Duration and elimination-point formula unknown.
- **name:** GameState; **role:** Alive seats, winner, current safe-zone state and round loadout seed; persistence unknown.
- **name:** PlayerState; **role:** Current round wins, assigned loadout and always-visible name tag; no assumed persistent stats.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.
- **name:** Spectator; **role:** Observe after elimination until the next round.

### actors

- **name:** PlayerStart; **role:** Town building spawn markers; allocation permits two players in one building rather than enforcing unique building occupancy.
- **name:** MeshActor; **role:** Original dense town interiors, rooftops and fixed town collision.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Projectile; **role:** Owner-attributed swept shots for projectile weapons; speed, damage, gravityScale, bounces and lifeSpan supplied by custom weapon data; hitscan handled separately.
- **name:** TargetPoint; **role:** Tagged building/spawn group markers; preserve the possibility of shared-building spawns.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** worldWidget; **on:** definition.player body; **role:** Keep player name tags enabled above each player.

### custom

- **what:** Moving safe-zone boundary, rotations and outside-zone damage; path, radii, tick damage and timing unknown.; **capability:** survival-hazard-systems
- **what:** Per-round random loadout tables and distributions; item set and odds unknown.; **capability:** configurable-content-tables
- **what:** Owned grid construction placement and edit validation for walls, floors and ramps.; **capability:** construction-placement
- **what:** Runtime collision updates for constructed/edited/destroyed structures; static BlockingVolume alone cannot provide this.; **capability:** mutable-world-collision
- **what:** Aiming, weapon selection, ammunition/reload, hitscan where needed and authored weapon effects; seasonal catalog and exact weapon parameters unknown.; **capability:** weapon-handling
- **what:** Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.; **capability:** combat-abilities
- **what:** Authoritative equipped-item ownership and random loadout grants.; **capability:** inventory-ownership
- **what:** Validate construction edits and loadout/combat requests for shared rounds.; **capability:** authoritative-network-validation
- **what:** Scale room replication/interest management to 16 advertised seats.; **capability:** large-session-streaming

**hud:** matchSummary(): round wins and winner; extra widgets: alive count, health/shield, randomized loadout/ammo, safe-zone warning and always-enabled player name tags.

**level:** src/level.json places town MeshActors/BlockingVolumes and building-tagged TargetPoints/PlayerStarts. Shots and construction spawn at runtime; custom zone geometry is not approximated by a fixed DamageVolume. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 16 players; server-authoritative movement, shots, damage, inventory and eliminations; replicate construction edits when enabled.

**ip note:** Use TILTED ZONE WARS (AM) only as a reference/search label. Do not ship its title, creator branding (prettyboy), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 3

**why:** A captured town supplies strong interiors and vertical sightlines, but editable builds and storm volumes remain authored systems.

**adaptation:** Capture an original street block, align collision for every playable room, add safe-zone volumes and independent construction cells.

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
- TargetPoint
- characterMovement
- cameraArm
- cameraComponent
- worldWidget

### missing

- Moving safe-zone boundary, rotations and outside-zone damage; path, radii, tick damage and timing unknown.
- Per-round random loadout tables and distributions; item set and odds unknown.
- Owned grid construction placement and edit validation for walls, floors and ramps.
- Runtime collision updates for constructed/edited/destroyed structures; static BlockingVolume alone cannot provide this.
- Aiming, weapon selection, ammunition/reload, hitscan where needed and authored weapon effects; seasonal catalog and exact weapon parameters unknown.
- Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.
- Authoritative equipped-item ownership and random loadout grants.
- Validate construction edits and loadout/combat requests for shared rounds.
- Scale room replication/interest management to 16 advertised seats.

## capabilities missing

- authoritative-network-validation
- combat-abilities
- configurable-content-tables
- construction-placement
- inventory-ownership
- survival-hazard-systems
- teams-roles-loadouts

**id:** tilted-zone-wars-am

## aliases

- tilted zone wars
- tilted towers zonewars
- am zone wars
- prettyboy zonewars
- 3729-0643-9775

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 9,302 players right now in retrieved island-page snapshot; 212,530 all-time peak on 2023-12-02. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/3729-0643-9775

**as of:** 2026-10

## routing

### genres

- shooter
- zonewars
- survival

### keywords

- tilted
- random loadout
- storm
- solo
- name tags

