# Apex Legends

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Three-person hero squads combine guns, mobility and abilities to survive a closing battle-royale ring.

**core loop:** Loot ammunition and shields, ping a route or enemy, rotate with the squad, use an ability and recover after a short firefight.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** battle-royale

**template fit notes:** Candidate battle-royale is the closest rules family. Add three-player hero squads, abilities, shields, pinging, slide/climb traversal and versioned respawn rules.

## rules

**objective:** Keep your squad alive until every opposing squad is eliminated.

**lose conditions:** A knocked player needs recovery; the squad loses when nobody can remain in play or return. Ring damage also depletes health.

**scoring:** Placement and eliminations inform results; Ranked point values are season-dependent and unknown here.

**round structure:** Core baseline is 20 teams of three, 60 players; successive ring closures lead to one winning squad.

### key mechanics

- Each Legend has distinct passive, tactical and ultimate functions; coordinate complementary roles.
- Loot matching ammo, attachments and healing; shields and health are separate resources.
- Ping enemies, loot and destinations without voice.
- Sprint, slide and use ziplines or launch mobility to rotate.
- EA's retrieved Core guide assigns squad drop POIs and permits timed respawns near surviving teammates until ring round 4; do not silently substitute older banner-only rules.
- Stay together and within the closing ring; inventory choices trade fighting supplies against recovery.

## players

**min:** 3

**max:** 60

**mode:** pvp

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse aim, click fire/aim, R reload, E interact, Space jump/climb, Ctrl crouch/slide, Shift sprint, Q tactical, Z ultimate, middle mouse ping, Tab inventory.

**gamepad:** Sticks move/look; triggers aim/fire, shoulders tactical/ping, face buttons jump/crouch/use; ultimate via combined input and healing wheel.

**touch:** Proposed twin-stick control with large ability, slide, ping, fire and heal buttons; crowded HUD and rapid aim make this demanding.

**movement:** Fast sprinting, sliding, climbing, ziplines and hero-specific mobility.

**ai:** Human squads in the selected competitive mode; practice variants use bots. Wildlife and interactive map features depend on map.

**world:** Large multi-POI arena with buildings, exposed crossings, vertical perches and mobility routes, constrained by the ring.

## ui hud

- HP, shields and selected healing item
- Weapon, ammo and attachments
- Tactical cooldown and ultimate charge
- Squad portraits, shields and knock/respawn timers
- Minimap/full map with ring and POIs
- Compass and pings
- Teams/players remaining and kill feed
- Inventory/loot box
- Damage and incoming-fire feedback
- Legend select and squad lobby
- Ranked/mode selection
- Death recap, spectate and champion/results screens

## ui style

**layout:** Minimap and ring countdown sit top-left, compass top-centre and remaining squads/kill feed top-right. Squad cards stack on the left above the large lower-left player health/shield card; tactical and ultimate controls sit along the bottom centre, with two weapon/ammo cards bottom-right and pings/damage numbers near their targets.

**typography:** Condensed angular sans serif with bold uppercase headings, large numeric ammo and dark outlined damage numbers; Google Font: Rajdhani.

**palette:**

- #FFFFFF primary HUD text
- #202730 dark slanted panels
- #D94D49 danger and menu accents
- #66BBE8 blue shield tier
- #AE76DC purple shield tier
- #E6BD57 gold/headshot emphasis

**screens:**

- Lobby: selected squad and Legends on a seasonal scene with tabbed navigation and ready control.
- Legend select: roster grid and large hero preview, followed by squad banner cards and champion introduction.
- Inventory/death box: geometric panels split weapons, attachments and consumables; rarity colors organize loot.
- Pause/map: dark options overlay; full map displays ring circles, squad pings and destinations.
- Knocked/death: knockdown shield display and bleed-out state; death recap, teammate spectate and banner-recovery information follow.
- Champion/results: bold champion banner and posed squad; results show damage, kills and placement on separate cards.

**notes:** Slanted squad cards, segmented shields and spoken contextual pings make the HUD identifiable; shield/damage conventions vary with updates and accessibility settings. Invent Legends, icons, banner artwork, voices and branding.

ui sources: https://www.shacknews.com/article/110042/how-to-change-damage-numbers-in-apex-legends?amphtml=1, https://apexlegends.wiki.gg/wiki/Ping, https://store.steampowered.com/app/1172470/

## juice

- Ping: colored diamond attaches to the world/item, a matching marker appears on map/compass, and the Legend speaks a contextual callout with a ping tone.
- Shield hit: floating damage numerals and an electronic impact distinguish armor contact; headshots use gold emphasis.
- Shield break: a pronounced glass/electric crack and visual burst confirm armor loss before subsequent flesh hits.
- Knock/kill: downed body collapses, feed and knock/elimination text update, with a confirmation sound; a fully eliminated player leaves a loot box.
- Incoming damage: directional arrows and screen-edge flashes accompany shield/flesh impact sounds and depleted bars.
- Heal/recharge: circular progress and held-item animation build with a charging hiss; completion restores bar segments with a brighter sound.
- Ability ready: bottom ability icon fills, brightens and changes from cooldown to available; ultimate readiness can trigger a voice line.
- Victory: a large champion banner sweeps across view with a fanfare before the squad presentation.

**look feel:** Saturated science-fiction arenas and distinct hero silhouettes; rapid movement, informative pings and ability audio support fluid squad fights.

**session length:** Estimated 15-25 minutes for a full battle-royale match; shorter on elimination.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 20 teams of three, 60 players; Core POI assignment and timed teammate respawns until ring round 4; round closures and final-squad victory; custom return eligibility overrides stock death respawn.
- **name:** GameState; **role:** Current ring round/timing, squad survival and winning squad; seasonal Ranked point values remain unspecified.
- **name:** PlayerState; **role:** Team/seat, chosen hero, eliminations, placement and knocked/return eligibility via derived state.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Aim/fire, ability inputs, loot/recovery, ping placement and context movement actions.
- **name:** CharacterActor; **derive:** defineActor; **role:** Legend-style original hero character bundle; passive/tactical/ultimate behavior is custom.
- **name:** Spectator; **role:** Downed/eliminated squad view with custom information restrictions.

### actors

- **name:** PlayerStart; **role:** 60 seat markers grouped as 20 squads; custom mode assigns drop POIs.
- **name:** TargetPoint; **role:** Tagged drop POIs and mobility destinations.
- **name:** Pickup; **role:** Ammo, attachments and recovery item rewards; give item uses shared inventory, respawnSeconds=0.
- **name:** Interactable; **role:** Derived loot/recovery interactions with onInteract routed to custom rules.
- **name:** JumpPad; **role:** Launch entering characters with authored launch vector; further aerial steering is custom.
- **name:** Projectile; **role:** Hero projectiles/grenades with authored speed/damage/gravityScale.
- **name:** TriggerSphere; **role:** Loot and recovery proximity markers.
- **name:** BlockingVolume; **role:** Map collision and cover bounds.
- **name:** MeshActor; **role:** Original cover and zipline anchor meshes.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** spline; **on:** Custom zipline actor; **role:** Authored zipline path geometry; custom traversal attaches/moves the rider.
- **name:** cameraArm; **on:** CharacterActor (hero); **role:** Third-person phase/recovery camera spacing.
- **name:** cameraComponent; **on:** CharacterActor (hero); **role:** Combat aiming view.
- **name:** worldWidget; **on:** Custom ping actors and CharacterActor (squadmates); **role:** World recovery, loot and destination markers.
- **name:** particleEffect; **on:** Custom hero ability actors; **role:** Shield/ability feedback.
- **name:** audioComponent; **on:** Custom ping actors and CharacterActor (heroes); **role:** Combat, ability and team ping cues.

### custom

- **what:** Distinct passive/tactical/ultimate abilities, cooldowns, separate shields/health, knock and recovery actions.; **capability:** combat-abilities
- **what:** Fire/reload, matching ammunition and attachment-modified weapons.; **capability:** weapon-handling
- **what:** Sprint/slide/climb, zipline riding and controlled launch movement.; **capability:** specialized-traversal
- **what:** Loot/equipment slots and healing/armor resource consumption.; **capability:** inventory-ownership
- **what:** Team pings for enemies, loot and destinations, ring warnings and recovery markers.; **capability:** tactical-status-ui
- **what:** Shrinking ring geometry and damage outside it.; **capability:** survival-hazard-systems
- **what:** Core squad drop POI assignment and timed returns near surviving teammates until ring round 4; preserve this card scope rather than substituting banner-only rules.; **capability:** round-phase-orchestration
- **what:** Authoritative weapon/ability/loot/recovery validation for 60 players.; **capability:** authoritative-network-validation
- **what:** 60-player interest management and map streaming.; **capability:** large-session-streaming
- **what:** Squad-only ping delivery and restricted eliminated-player information.; **capability:** private-player-state

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: HP, shields and selected healing item; Weapon, ammo and attachments; Tactical cooldown and ultimate charge; Squad portraits, shields and knock/respawn timers; Minimap/full map with ring and POIs; Compass and pings; Teams/players remaining and kill feed; Inventory/loot box; Damage and incoming-fire feedback; Legend select and squad lobby; Ranked/mode selection; Death recap, spectate and champion/results screens

**level:** src/level.json places 60 PlayerStarts, POI and mobility TargetPoints, Pickup loot, Interactable containers, JumpPads, TriggerSphere recovery bounds, BlockingVolume/MeshActor cover and derived spline-based zipline actors; custom ring actor owns circular damage. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 60-player authoritative realtime combat with movement prediction, ability validation, squad pings, ring state and reconnects.

**ip note:** Avoid Apex/Respawn branding, named Legends, likenesses, skins, map designs and voice lines; invent a new roster and world.

## gsplat fit

**score:** 4

**why:** Real 3D cover and vertical routes work well, but futuristic landmarks, long mobility paths and hero readability need authored additions.

**adaptation:** Use a captured industrial park with clean mesh climbing surfaces, readable colored props and ziplines; start with fewer squads and preserve ability/ping teamwork.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- TargetPoint
- Pickup
- Interactable
- JumpPad
- Projectile
- TriggerSphere
- BlockingVolume
- MeshActor
- spline
- cameraArm
- cameraComponent
- worldWidget
- particleEffect
- audioComponent
- characterMovement

### missing

- Distinct passive/tactical/ultimate abilities, cooldowns, separate shields/health, knock and recovery actions.
- Fire/reload, matching ammunition and attachment-modified weapons.
- Sprint/slide/climb, zipline riding and controlled launch movement.
- Loot/equipment slots and healing/armor resource consumption.
- Team pings for enemies, loot and destinations, ring warnings and recovery markers.
- Shrinking ring geometry and damage outside it.
- Core squad drop POI assignment and timed returns near surviving teammates until ring round 4; preserve this card scope rather than substituting banner-only rules.
- Authoritative weapon/ability/loot/recovery validation for 60 players.
- 60-player interest management and map streaming.
- Squad-only ping delivery and restricted eliminated-player information.

## capabilities missing

- authoritative-network-validation
- combat-abilities
- inventory-ownership
- large-session-streaming
- round-phase-orchestration
- specialized-traversal
- survival-hazard-systems
- tactical-status-ui

**id:** apex-legends

## aliases

- apex
- apex legends
- apexlegends
- hero battle royale
- battle royale like apex

**category:** steam

**platform:** Steam PC; card scope: 60-player Core battle royale as described by EA's current help pages

## popularity

**evidence:** 77,236 current players at 2026-10-26T17:02:32Z; last-30-days peak 248,204; May 2025 peak 262,219. Steam only; all-time peak shown as 624,473.

**source:** https://steamcharts.com/app/1172470

**as of:** 2026-10

## routing

### genres

- battle-royale
- fps
- hero-shooter

### keywords

- legends
- three-person squads
- ring
- shield
- slide
- ping
- tactical
- ultimate

