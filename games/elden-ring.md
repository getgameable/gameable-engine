# Elden Ring

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A demanding open-world action RPG rewards exploration, measured stamina-based combat and learning lethal enemy patterns.

**core loop:** Explore toward a landmark, engage a small enemy group, dodge and punish openings, collect runes and decide whether to press on or rest.

**template:** brawler

**template status:** exists

**Base template:** action

**Start instruction:** Start from the action template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** action

**template fit notes:** Existing action supplies third-person melee hero versus enemies. Add stamina/lock-on, hit windows, boss phases, flask limits, checkpoint resets, build progression and death-resource recovery.

## rules

**objective:** Defeat major bosses and complete a chosen ending while improving an exploration/combat build.

**lose conditions:** At zero health respawn at a grace/checkpoint and drop carried runes; dying again before retrieving them loses the dropped runes permanently.

**scoring:** Runes buy items and attribute levels; equipment upgrades improve the build. Boss defeats and exploration unlock progression rather than match points.

**round structure:** Persistent campaign with repeatable enemy encounters and boss attempts; resting resets most ordinary enemies and replenishes resources.

### key mechanics

- Attacks, dodges and blocks interact with a stamina budget; watch enemy windups and recovery windows.
- Use melee, ranged attacks, spells, weapon skills and consumables according to the build.
- Sites of grace provide recovery, fast travel and attribute spending.
- Healing flask charges are limited between replenishments; spells/skills may consume focus points.
- Explore on foot or spectral mount; difficult enclosed dungeons contrast with open terrain.
- Optional summons and online allies assist fights; online invasions introduce opposing players under mode-specific rules.

## players

**min:** 1

**max:** 4

**mode:** solo

**local or online:** local solo; online optional co-op/invasion

**camera:** third-person-follow

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): WASD move, mouse camera, clicks light/guard actions, Shift modifiers for heavy/skill, Space dodge/sprint, F jump, E interact; Q lock-on, item and spell cycling.

**gamepad:** Sticks move/look, right-stick click lock-on, shoulders/triggers light/heavy/guard/skill, face buttons dodge/sprint/jump/use, directional inputs items/spells.

**touch:** Poor fit without redesign: camera, lock-on, dodge timing and several attack types compete for thumbs; adaptation needs lock-on and fewer contextual actions.

**movement:** Walk/run/sprint, dodge roll, jump, crouch and mounted travel; committed combat animations.

**ai:** Enemies patrol or guard, detect the player and use attack patterns; bosses chain telegraphed moves with punishable recovery and phase changes.

**world:** Large connected fantasy landscape with ruins, castles, caves, narrow dungeon routes, shortcuts and boss arenas.

## ui hud

- HP, focus and stamina bars
- Equipped items, weapons, spells and flask charges
- Rune counter and retrieval marker
- Status buildup and effect icons
- Compass, map and grace markers
- Target lock and boss health bar
- Interaction/pickup prompts
- Inventory, equipment, stats and upgrade menus
- Grace/rest/level-up menu
- Death and checkpoint respawn flow
- Optional summon/invasion notices
- Title/load/settings and ending presentation

## ui style

**layout:** Three thin red/blue/green bars stack top-left above status icons, with a delicate compass top-centre. Cross-shaped equipment slots and item count sit bottom-left, runes bottom-right, and bosses receive a long dark-red health bar across the lower screen; auto HUD hides most elements outside relevant actions or combat.

**typography:** Restrained classical serif with spaced uppercase event banners, small cream item labels and faint dark shadow; Google Font: Cormorant Garamond.

**palette:**

- #D9D3BF cream labels and menu text
- #B99E61 muted-gold rules and selection
- #241F1A translucent menu backing
- #963F3A HP and boss bars
- #447A9B focus bar
- #668749 stamina bar

**screens:**

- Title: dark field with luminous emblem and a simple serif menu.
- Character creation/load: dark framed panels, large character model or save portrait and closely aligned stat rows.
- Inventory/equipment/stats: parchment-brown translucent columns, small square item art, numeric comparisons and description panes.
- Map: illustrated parchment terrain with circular grace icons, pins and gold guidance; no gameplay minimap.
- Site of grace: left-aligned rest/level-up list over a dimmed world, with selected item in a gold strip.
- Pickup/discovery: slim centre-lower item card or large spaced location text across the scene.
- Death/boss victory: enormous serif message across a dark horizontal haze over continuing world animation.
- Pause/system/ending: framed system lists do not provide a general gameplay pause; endings use cinematics and credits.

**notes:** Thin faded bars, illustrated map and slow oversized serif messages create the identity; reserve these messages for major events. Invent symbols, banner wording, item art, bosses, lore and music rather than copying FromSoftware assets.

ui sources: https://en.bandainamcoent.eu/elden-ring/news/elden-ring-starter-guide-tips-know-playing-the-game, https://store.steampowered.com/app/1245620/

## juice

- Weapon hit: metallic/fleshy impact, sparks or blood and stagger convey weight; larger attacks can briefly emphasize contact through animation pacing.
- Guard/parry: bright sparks and a sharp clang confirm defense; a successful parry produces a much more emphatic stagger cue.
- Stance break/critical: enemy buckles to a loud break sound; a deliberate critical animation gives heavy impact and blood effects.
- Take damage: health drops with a trailing lost-health portion, hurt sound and stagger; buildup bars appear only for relevant ailments.
- Death: character collapses, sound recedes and large dark-red serif text fades across the centre before loading.
- Recover runes: dropped gold light is absorbed, rune total updates and a large recovery message appears with a resonant cue.
- Boss defeated: boss dissolves into light/particles, a huge gold victory message and reward panel arrive with a dramatic sound.
- Grace/discovery: warm gold particles spiral around the checkpoint and a large discovery banner fades in with a soft musical tone.

**look feel:** Somber monumental landscapes, sparse ambient music and forceful combat audio; careful exploration contrasts with repeated intense boss attempts.

**session length:** Estimated 2-15 minutes per boss attempt and 30-120 minutes per session; campaign is persistent.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent campaign boss/ending progression; health zero triggers checkpoint respawn and dropped-rune flow; rest resets most ordinary enemies, replenishes eligible resources; no kill-score match victory.
- **name:** GameState; **role:** Encounter/boss phase, campaign lifecycle and optional online participant state.
- **name:** PlayerState; **role:** Player death/boss statistics; custom build data owns runes, attributes, equipment and resources.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Attack/guard/dodge/sprint/jump, lock-on, spell/item cycling, grace interaction and mount transitions.
- **name:** CharacterActor; **derive:** defineActor; **role:** Player/enemy/boss character bundles with animation-driven attack/dodge timing.
- **name:** AIController; **derive:** defineAIController; **role:** Possess enemies/bosses; runBehaviorTree for guard/patrol, detection, telegraphed attack chains and custom boss phase decisions.

### actors

- **name:** PlayerStart; **role:** Initial player and eligible online arrival markers.
- **name:** NavigationBounds; **role:** Walkable exploration/dungeon/arena navigation bounds.
- **name:** NavigationModifier; **role:** areaClass=null excludes closed routes and arena obstructions.
- **name:** CheckpointVolume; **role:** Ordered within-region respawn markers only; custom grace selector handles arbitrary revisits/fast travel without relying on monotonic order.
- **name:** Pickup; **role:** Loot and consumable rewards; derived dropped-rune pickup delegates replace/retrieve logic to custom save system.
- **name:** Interactable; **role:** Derived grace, upgrade, summon and ending interaction hooks.
- **name:** Door; **role:** Kinematic shortcut/dungeon doors with custom progression permissions.
- **name:** TriggerBox; **role:** Boss entry, arena and encounter boundaries.
- **name:** TargetPoint; **role:** Enemy guard/patrol and boss movement destinations.
- **name:** Projectile; **role:** Arrows/spells with authored speed/gravityScale; custom build/ability rules determine damage and resource cost.
- **name:** DamageVolume; **role:** Fixed environmental damage zones with authored type/rate/interval.
- **name:** MeshActor; **role:** Original ruins, cover and grace landmark meshes with authored collision.
- **name:** AmbientSound; **role:** Sparse exploration and arena ambience.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** Custom mount actor or CharacterActor (player); **role:** Third-person camera spacing.
- **name:** cameraComponent; **on:** Custom mount actor or CharacterActor (player); **role:** Follow and lock-on view.
- **name:** senses; **on:** Enemy CharacterActor; **role:** Player-detection stimuli feeding behavior trees.
- **name:** particleEffect; **on:** Projectile (spells), CharacterActor (hits) and Interactable (grace); **role:** Magic, impact and grace effects.
- **name:** worldWidget; **on:** CharacterActor (bosses) and Pickup (rune retrieval); **role:** Boss HP and retrieval indicators.
- **name:** audioComponent; **on:** CharacterActor (combatants); **role:** Attack telegraphs, impacts and dodge feedback.

### custom

- **what:** Stamina-priced attacks/dodges/blocks, focus-priced spells/skills, animation-timed hit and invulnerability windows, consumables and limited healing flask charges.; **capability:** combat-abilities
- **what:** Target lock-on, target cycling and collision-aware on-foot/mounted view.; **capability:** camera-control-modes
- **what:** Build attributes, equipment requirements/upgrades and rune-priced leveling at grace.; **capability:** progression-upgrades
- **what:** Weapons, spells, consumables, equipped items and limited flask charge accounting.; **capability:** inventory-ownership
- **what:** Runes awarded/spent on items and attribute levels with atomic deductions.; **capability:** currency-transactions
- **what:** Grace selection/fast travel, boss/ending progress and world save; death drops carried runes, second death replaces the unretrieved drop permanently.; **capability:** persistent-state
- **what:** Rest/death resets most ordinary enemies, replenishes eligible flask/focus resources and restarts boss attempts without losing campaign progress.; **capability:** round-phase-orchestration
- **what:** Telegraphed enemy windup/recovery, boss move chains, health-triggered phase changes and summon combat behavior.; **capability:** agent-behavior
- **what:** Spectral-style original mount handling, summon/dismiss and possession transitions.; **capability:** vehicle-controllers
- **what:** Optional summon/co-op/invasion admission: at most three allies and four total including invaders, with mode-specific opposition rules.; **capability:** matchmaking-session-policy
- **what:** Optional online hit validation and synchronized boss phases/resources; solo path requires no online service.; **capability:** authoritative-network-validation

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: HP, focus and stamina bars; Equipped items, weapons, spells and flask charges; Rune counter and retrieval marker; Status buildup and effect icons; Compass, map and grace markers; Target lock and boss health bar; Interaction/pickup prompts; Inventory, equipment, stats and upgrade menus; Grace/rest/level-up menu; Death and checkpoint respawn flow; Optional summon/invasion notices; Title/load/settings and ending presentation

**level:** src/level.json places ruins/cover MeshActors, PlayerStarts, region CheckpointVolumes and grace Interactables, loot Pickups, Doors, boss TriggerBoxes, patrol TargetPoints, environmental DamageVolumes, navigation bounds/modifiers and AmbientSounds; dropped-rune pickup and optional summons spawn dynamically. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** None for solo adaptation; optional base-game online scope needs authoritative hit validation and synchronized bosses for up to four participants including invaders, with three allied participants at most.

**ip note:** Avoid Elden Ring/FromSoftware names, bosses, characters, lore, map, music and signature equipment art; use original dark-fantasy content.

## gsplat fit

**score:** 5

**why:** Captured ruins, cliffs and forests suit deliberate exploration and melee encounters; combat needs clean navigable ground and collision.

**adaptation:** Scan a ruin complex, add reliable collision, a rest checkpoint and separate mesh doors, then build original enemies with telegraphed attacks and a rune-retrieval loop.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- NavigationBounds
- NavigationModifier
- CheckpointVolume
- Pickup
- Interactable
- Door
- TriggerBox
- TargetPoint
- Projectile
- DamageVolume
- MeshActor
- AmbientSound
- cameraArm
- cameraComponent
- senses
- particleEffect
- worldWidget
- audioComponent
- characterMovement

### missing

- Stamina-priced attacks/dodges/blocks, focus-priced spells/skills, animation-timed hit and invulnerability windows, consumables and limited healing flask charges.
- Target lock-on, target cycling and collision-aware on-foot/mounted view.
- Build attributes, equipment requirements/upgrades and rune-priced leveling at grace.
- Weapons, spells, consumables, equipped items and limited flask charge accounting.
- Runes awarded/spent on items and attribute levels with atomic deductions.
- Grace selection/fast travel, boss/ending progress and world save; death drops carried runes, second death replaces the unretrieved drop permanently.
- Rest/death resets most ordinary enemies, replenishes eligible flask/focus resources and restarts boss attempts without losing campaign progress.
- Telegraphed enemy windup/recovery, boss move chains, health-triggered phase changes and summon combat behavior.
- Spectral-style original mount handling, summon/dismiss and possession transitions.
- Optional summon/co-op/invasion admission: at most three allies and four total including invaders, with mode-specific opposition rules.
- Optional online hit validation and synchronized boss phases/resources; solo path requires no online service.

## capabilities missing

- agent-behavior
- camera-control-modes
- combat-abilities
- inventory-ownership
- item-interaction-states
- matchmaking-session-policy
- persistent-state
- progression-upgrades
- round-phase-orchestration
- survival-hazard-systems
- vehicle-controllers

**id:** elden-ring

## aliases

- eldenring
- elder ring
- soulslike
- souls like elden ring
- open world souls

**category:** steam

**platform:** Steam PC; card scope: base-game solo action RPG, with standard co-op/invasion as secondary features, excluding arena modes

## popularity

**evidence:** 26,832 current players at 2026-10-26T15:02:44Z; last-30-days peak 44,609; January 2025 peak 83,919. Historical all-time peak 952,523 is not presented as a new 2025-2026 peak.

**source:** https://steamcharts.com/app/1245620

**as of:** 2026-10

## routing

### genres

- action-rpg
- soulslike
- open-world

### keywords

- stamina
- dodge
- lock on
- boss
- checkpoint
- rune recovery
- melee
- exploration

