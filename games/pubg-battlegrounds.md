# PUBG: BATTLEGROUNDS

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Up to a hundred survivors parachute onto a large map, scavenge equipment and fight to be the last surviving side.

**core loop:** Search buildings for gear, move toward safety, watch sightlines, engage or evade an opponent, and loot the aftermath.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** battle-royale

**template fit notes:** Candidate family supplies the intended elimination, loot and shrinking-zone structure, but is not built. Add plane/parachute entry, ballistics, squad knocks and vehicle traversal.

## rules

**objective:** Be the final surviving player or squad.

**lose conditions:** Health depleted by weapons, falls or damaging blue zone; in squads a knock can be revived until finished or the squad is eliminated. Recall rules vary by map and are outside this baseline.

**scoring:** Survival placement and kills feed results and progression; winning depends on survival rather than a kill target.

**round structure:** Up to 100 entrants, plane drop, loot phase and successive shrinking safe areas; one last-survivor outcome.

### key mechanics

- Choose a landing point along the plane route and steer a parachute.
- Weapons, matching ammunition, armor, healing and attachments are collected from the world.
- Leaving the safe area inflicts damage; successive zone contractions force encounters.
- Cars and other vehicles trade speed for noise and exposure.
- Supply drops attract competition for high-value gear; solo, duo and four-player squads share the survival structure.

## players

**min:** 1

**max:** 100

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse aim, left click fire, right click aim/scope, R reload, F interact, Tab inventory, M map, Space jump/vault, Shift sprint, C crouch, Z prone.

**gamepad:** Sticks move/look, triggers aim/fire, face buttons interact/reload/jump, shoulder inventory/weapon selection; vehicle controls when seated.

**touch:** Twin-stick movement/aim with fire, scope, posture, inventory and contextual vehicle controls; requires simplified loot and aim assistance.

**movement:** Run, crouch, prone, vault, swim, parachute and drive; first-person playlists also exist.

**ai:** Bots can occupy normal-match slots; they navigate, loot and shoot. Do not require bots for a fully human adaptation.

**world:** Large rural and urban map with settlements, open fields, roads, elevation, interiors and a moving safe-circle constraint.

## ui hud

- Health, boost, armor and helmet status
- Weapon/ammo, fire mode and inventory
- Compass and aim reticle
- Minimap and full map with circle route
- Zone countdown and damage warnings
- Alive count and kill feed
- Squad health, knock state and markers
- Interaction and loot panel
- Vehicle speed/fuel/health when driving
- Spectator/death view
- Mode/lobby/loadout screens
- Placement, kills and match results

## ui style

**layout:** A thin compass spans top-centre; alive count and kill feed sit upper-right, above a square bottom-right minimap and zone information. Health/boost, weapon and ammo cluster bottom-centre, squad rows sit lower-left, and tiny crosshair/interaction prompts occupy the centre only when needed.

**typography:** Narrow utilitarian sans serif, uppercase status headings, large condensed ammo and placement numerals with a slight dark shadow; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF HUD labels and ammo
- #24282B translucent inventory panels
- #E8C34B zone warnings and result emphasis
- #CB3939 low health and kill emphasis
- #64C5DD squad/marker accents

**screens:**

- Lobby: character lineup on a scene backdrop with mode selector, party slots and large start control.
- Deployment: match countdown and aircraft/map route; parachute view adds altitude/speed indicators.
- Inventory/map: dark inventory columns surround equipment slots and character silhouette; full island map shows colored circles and squad pins.
- Pause/settings: compact dark list and tabbed option panels over the live view.
- Knocked/death: camera drops with the body, bleed-out state precedes death/spectate/report options.
- Victory/results: large yellow victory heading, placement, kills and rewards over a darkened match view; defeat emphasizes rank.

**notes:** Fine white military-style readouts leave most of the landscape exposed; the map circle and large end placement provide the main graphic emphasis. Use original victory wording, maps, item art, branding and sounds.

ui sources: https://support.pubg.com/hc/en-us/articles/115004198834-How-to-play-PUBG, https://esportsinsider.com/pubg-best-settings, https://store.steampowered.com/app/578080/

## juice

- Loot: contextual item label highlights the object; pickup removes it and changes inventory/ammo with a small handling sound.
- Shoot: hard gun crack, muzzle flash, recoil and cartridge animation; distant shots have a different spatial report.
- Hit: blood puff and body reaction show contact; standard presentation avoids arcade damage-number stacks.
- Take damage: red directional hit feedback, blood and health loss accompany a sharp impact; low health makes the bar conspicuous.
- Knock/kill: victim drops to crawling or ragdolls; a centre-lower text notice and kill-feed entry identify the outcome.
- Zone closing: warning text and timer appear, the blue wall hums and outside-zone damage pulses health loss.
- Heal: a circular/countdown interaction display progresses with a use animation and item sound, then health/boost changes.
- Match end: combat gives way to a large placement/victory overlay and result audio.

**look feel:** Realistic terrain, sparse ambience and loud distant gunfire; vulnerable travel punctuated by high-stakes firefights.

**session length:** Estimated 20-35 minutes if surviving late; early elimination can end a session immediately.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 100 entrants in solo, duo or squads of four; plane/drop/loot/survival/results phases; no normal death respawn or recall in this baseline; last surviving player or squad wins.
- **name:** GameState; **role:** Alive entrants/squads, placement, current safe area, next contraction and winner.
- **name:** PlayerState; **role:** Squad/seat, kills, survival placement and alive/knocked/eliminated status via derived state.
- **name:** PlayerController; **derive:** definePlayerController; **role:** On-foot aiming/looting and context transitions to parachute or vehicle control. Ground driving uses possess(ctx, controller, car) + bindVehicleInput.
- **name:** CharacterActor; **derive:** defineActor; **role:** Survivor character and animations, with custom fall damage, armor and knock states.
- **name:** Spectator; **role:** Eliminated-player observation under squad visibility restrictions.

### actors

- **name:** PlayerStart; **role:** Entrant spawn markers for up to 100 seats; custom drop manager relocates entrants to the plane.
- **name:** Pickup; **role:** World weapon/ammo/armor/heal/attachment rewards with respawnSeconds=0 and custom inventory item give.
- **name:** Interactable; **role:** Derived loot container and vehicle entry interactions; onInteract validates context.
- **name:** Spawner; **role:** Supply-drop actorClass at TargetPoint tags, autoStart=false; custom phase scheduler starts selected waves.
- **name:** TargetPoint; **role:** Tagged plane-route, supply-drop and vehicle start markers.
- **name:** Projectile; **role:** Swept bullets/grenades with weapon-specific speed, damage, gravityScale and bounce props.
- **name:** TriggerSphere; **role:** Proximity markers for supply crates and revive eligibility; not a shrinking safe-zone implementation.
- **name:** BlockingVolume; **role:** Fixed terrain/structure collision proxies.
- **name:** MeshActor; **role:** Original buildings, loot containers and static cover, collision=block where authored.
- **name:** CameraActor; **role:** Plane/drop overview camera.
- **name:** AmbientSound; **role:** Outdoor ambience.
- **name:** WheeledVehicle; **role:** Use for four-wheel ground driving; possess with PlayerController and bindVehicleInput. Boats, aircraft, mounts and other special traversal remain custom.

### components

- **name:** characterMovement; **on:** Player CharacterActor; **role:** Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person camera spacing.
- **name:** cameraComponent; **on:** definition.player body; **role:** Aim/follow view.
- **name:** audioComponent; **on:** Custom vehicle actors and CharacterActor (combatants); **role:** Weapon reports, vehicle noise and recovery cues.
- **name:** vehicleMovement; **on:** WheeledVehicle; **role:** Built-in root; choose arcade, grippy or drift handling presets rather than bespoke ground-car integration.
- **name:** cameraArm; **on:** WheeledVehicle; **role:** Built-in heading-following chase camera.

### custom

- **what:** Successive circular safe-area contractions, damage outside the current area and fall damage.; **capability:** survival-hazard-systems
- **what:** Ballistic gun handling, matching ammo, attachments, reloads and armor damage mitigation.; **capability:** weapon-handling
- **what:** Loot tables, inventory capacity, equipment transfer, healing items and death drops.; **capability:** inventory-ownership
- **what:** Squad knock, timed teammate revive, finishing and permanent squad elimination; no map-specific recall.; **capability:** combat-abilities
- **what:** Plane exit, steerable parachute descent and landing transitions.; **capability:** specialized-traversal
- **what:** WheeledVehicle supplies ground cars and chase camera; add entry/exit, noise/exposure policy and other vehicle types.; **capability:** vehicle-controllers
- **what:** Safe/unsafe circle map, contraction countdown, squad knock/revive indicators and placement results.; **capability:** tactical-status-ui
- **what:** Scene streaming and spatial interest management for up to 100 entrants.; **capability:** large-session-streaming
- **what:** Server-validated shots, loot, revives and vehicle state.; **capability:** authoritative-network-validation
- **what:** Restrict spectator targets and remote enemy information after elimination.; **capability:** private-player-state

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Health, boost, armor and helmet status; Weapon/ammo, fire mode and inventory; Compass and aim reticle; Minimap and full map with circle route; Zone countdown and damage warnings; Alive count and kill feed; Squad health, knock state and markers; Interaction and loot panel; Vehicle speed/fuel/health when driving; Spectator/death view; Mode/lobby/loadout screens; Placement, kills and match results

**level:** src/level.json places collision proxies and MeshActor cover, up to 100 PlayerStarts, loot Pickups/Interactables, tagged plane/drop/vehicle TargetPoints, controlled supply Spawners, proximity TriggerSpheres, AmbientSound and drop CameraActor; the damage outside the circle is custom, not a fixed DamageVolume. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Up to 100 players with authoritative damage, ballistics, vehicles, zone timers, inventory ownership and spatial interest management; existing realtime rooms alone are insufficient.

**ip note:** Avoid PUBG branding, signature maps, UI art and audio; use original setting, equipment assets and victory presentation.

## gsplat fit

**score:** 5

**why:** Photoreal captured villages and countryside fit its grounded cover-based combat; large-map streaming and accurate terrain collision are substantial work.

**adaptation:** Build a smaller scanned rural district with explicit collision, mesh loot and vehicles; shrink the playable circle over it and reduce entrant count for a first build.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- Spectator
- PlayerStart
- Pickup
- Interactable
- Spawner
- TargetPoint
- Projectile
- TriggerSphere
- BlockingVolume
- MeshActor
- CameraActor
- AmbientSound
- cameraArm
- cameraComponent
- audioComponent
- characterMovement

### missing

- Successive circular safe-area contractions, damage outside the current area and fall damage.
- Ballistic gun handling, matching ammo, attachments, reloads and armor damage mitigation.
- Loot tables, inventory capacity, equipment transfer, healing items and death drops.
- Squad knock, timed teammate revive, finishing and permanent squad elimination; no map-specific recall.
- Plane exit, steerable parachute descent and landing transitions.
- Cars/other vehicles with entry/exit, noise, exposure and chase camera integration.
- Safe/unsafe circle map, contraction countdown, squad knock/revive indicators and placement results.
- Scene streaming and spatial interest management for up to 100 entrants.
- Server-validated shots, loot, revives and vehicle state.
- Restrict spectator targets and remote enemy information after elimination.

## capabilities missing

- combat-abilities
- configurable-content-tables
- inventory-ownership
- large-session-streaming
- specialized-traversal
- survival-hazard-systems
- tactical-status-ui
- vehicle-controllers
- weapon-handling

**id:** pubg-battlegrounds

## aliases

- pubg
- playerunknown's battlegrounds
- player unknown battlegrounds
- battlegrounds
- battle royale like pubg

**category:** steam

**platform:** Steam PC; card scope: normal battle royale, solo/duo/four-person squad variants

## popularity

**evidence:** 299,951 current players at 2026-10-26T17:02:32Z; last-30-days peak 806,873; March 2025 peak 1,329,605. Historical all-time peak 3,236,027 is not a 2025-2026 record.

**source:** https://steamcharts.com/app/578080

**as of:** 2026-10

## routing

### genres

- battle-royale
- shooter
- survival

### keywords

- 100 players
- parachute
- loot
- blue zone
- last survivor
- squad
- vehicles

