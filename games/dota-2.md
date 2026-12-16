# Dota 2

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Five heroes per side farm resources and fight through defended lanes to destroy the enemy's central base structure.

**core loop:** Last-hit creeps, gain a level or item, check the minimap, then pressure a lane, help an ally or contest a team fight.

**template:** unsupported

**template status:** none

**Base template:** none

**Start instruction:** No template supports this; build from the closest card and file a miss report. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** new:moba

**template fit notes:** No listed family owns player-controlled heroes plus lane economy, towers, creep waves and team-base victory. top-down is only a shooter script; tower-defense lacks the symmetric hero PvP and farming structure. A new MOBA family is justified.

## rules

**objective:** Destroy the enemy Ancient while protecting your own.

**lose conditions:** The team's Ancient is destroyed; hero death temporarily removes that hero and delays their return.

**scoring:** Gold buys equipment; XP unlocks levels and abilities. Kills are a resource advantage, not the victory condition.

**round structure:** One continuous 5v5 match after hero selection; no fixed regulation clock; each new match resets hero progression.

### key mechanics

- Choose one hero and specialize through abilities and items; teammates divide farm and support duties.
- Three lanes connect bases; automated creep waves fight beneath defensive towers.
- Last hits secure gold; denying friendly units can reduce enemy gains.
- Neutral jungle camps offer alternate farm; fog of war hides unobserved enemies.
- Spend mana and respect cooldowns; death creates a respawn delay, with buyback offering a costly early return.
- Destroy lane defenses to open routes into the base; wards and team positioning control information.

## players

**min:** 10

**max:** 10

**mode:** pvp

**local or online:** online

**camera:** isometric

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): Right click move/attack, QWER abilities, hotkeys for inventory items, A attack order, S stop, mouse/keys pan camera, click minimap and shop.

**gamepad:** Proposed adaptation: left stick hero movement, right stick cursor/target selection, face buttons abilities and radial inventory; native bindings unknown.

**touch:** Possible with movement stick, tap target, four ability buttons, item wheel and large minimap; dense targeting and inventory make phones difficult.

**movement:** Point-and-click navigation with pathfinding; mobility spells and teleports change positioning.

**ai:** Lane creeps follow lanes and acquire targets; towers prioritize attackers; neutral monsters defend camps; practice bots can control heroes.

**world:** Mirrored opposing bases, three lanes, river crossings, jungle camps, ramps, trees and vision-blocking terrain.

## ui hud

- Hero HP/mana and level
- Ability icons, ranks and cooldowns
- Inventory and active item cooldowns
- Gold, shop and courier controls
- Minimap with allied vision
- Team kills, match clock and hero portraits
- Respawn timers and buyback status
- Last hits/denies and scoreboard
- Target unit panel and status effects
- Hero draft screen
- Combat messages and pings
- Lobby, settings and post-match statistics

## ui style

**layout:** Square minimap sits bottom-left; a compact dark control console across bottom-centre contains hero portrait, level, health/mana, abilities and inventory. Gold, quick-buy and courier controls occupy bottom-right; five hero portraits per team flank kills and time at the top, while overhead bars and temporary combat messages sit in the world.

**typography:** Fantasy serif headings paired with small readable sans-serif numbers and tooltips; white text, gold highlights and dark shadows; Google Font: Cinzel.

**palette:**

- #D9D9D9 labels and numbers
- #191D20 console and tooltip surfaces
- #C9A45C gold and highlighted borders
- #64B54A health bars
- #427CD1 mana bars
- #D7473F enemy/danger accents

**screens:**

- Dashboard: dark full-screen navigation, large hero art, party panel and Play button.
- Draft: hero portrait grid, team pick slots, countdown and role/ability information.
- Pre-match: heroes appear at fountain with timer; ability upgrade plus signs highlight available choices.
- Shop/inventory: right-side item browser with category grids, recipes and costs; tooltips float beside hovered icons.
- Pause/scoreboard: match pause message overlays play; scoreboard presents team rows, kills/deaths/assists and economy details.
- Death: portrait desaturates, respawn number counts down and buyback becomes prominent.
- Victory/results: camera features the destroyed Ancient with large faction victory text; postgame tabs show scores, builds and graphs.

**notes:** The bottom console frames a small animated portrait and colorful square icons, while the top stays narrow; cosmetic HUD skins can alter framing. Invent hero/item art, announcer lines, faction emblems and map rather than copying Valve assets.

ui sources: https://www.dota2.com/700/hud/?l=english, https://www.dota2.com/reborn/part1/?l=english, https://store.steampowered.com/app/570/

## juice

- Last hit: creep collapses and small gold numbers/coin feedback rise near the death, with a reward tick.
- Deny: a distinct deny marker appears over the friendly unit; the feedback is smaller than a hero kill.
- Level up: light and a musical cue surround the hero; level and upgrade affordances change in the control console.
- Cast: ability icon darkens under a sweeping cooldown/numeral while the spell supplies a distinct projectile, area effect and sound.
- Hero kill/streak: kill-feed message and announcer identify the event; multi-kills and streaks receive larger text and escalating announcements.
- Damage/death: overhead bars shrink, impacts flash and the hero falls; death activates a visible respawn countdown and hero voice response.
- Ping: an expanding map/world marker and short tone direct teammates without occupying the console.
- Ancient destruction: a large staged collapse and explosion lead into the victory announcement and postgame music.

**look feel:** Colorful fantasy silhouettes and clearly telegraphed spell sounds; deliberate lane economy builds into explosive coordinated fights.

**session length:** Estimated 30-60 minutes per standard match; no hard duration cap.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** One continuous 5v5 match, no time limit; reset hero progression per match; only destruction of the opposing Ancient ends the match; hero deaths schedule delayed return or validated buyback.
- **name:** GameState; **role:** Shared team structures, match time, Ancient state and winning seats; private vision is filtered separately.
- **name:** PlayerState; **role:** Team/seat, kills/deaths, hero level and match statistics; custom systems own XP, gold and loadout.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Click/tap move and attack orders, ability/item targeting and tactical camera commands; possess the selected hero.
- **name:** CharacterActor; **derive:** defineActor; **role:** Derived hero, creep and neutral character bundles; 10 selected heroes with authored animations.
- **name:** AIController; **derive:** defineAIController; **role:** Possess creeps/neutrals; runBehaviorTree for lane targets, camp behavior and navigation; custom logic decides tower aggro and combat.

### actors

- **name:** PlayerStart; **role:** Five hero starting seats in each base.
- **name:** TargetPoint; **role:** Tagged waypoints for three lanes, neutral camps and base destinations.
- **name:** Spawner; **role:** actorClass for lane creeps, points lane tags, waves from authored schedules; mode restarts waves, not a hand-written spawn engine.
- **name:** NavigationBounds; **role:** Navigation footprint over lanes, jungle and bases; cellSize/agentRadius tuned to unit clearances.
- **name:** NavigationModifier; **role:** areaClass=null removes buildings and impassable areas from navigation.
- **name:** Projectile; **role:** Ranged basic attacks with owner-attributed damage; custom ability resolution decides attack outcomes.
- **name:** TriggerSphere; **role:** Camp and shop proximity; radius authored per area.
- **name:** Interactable; **role:** Derived shop and objective interaction points; onInteract opens custom transaction UI.
- **name:** MeshActor; **role:** Two Ancient meshes, towers and lane scenery; custom structure health and destruction.
- **name:** CameraActor; **role:** Authored overhead tactical starting view.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** Neutral/creep CharacterActor; **role:** Local perception stimuli for AI; never substitutes for team fog of war.
- **name:** worldWidget; **on:** CharacterActor (heroes and creeps) and MeshActor (structures); **role:** World health/mana bars filtered by team visibility.
- **name:** particleEffect; **on:** Custom hero ability actors; **role:** Ability and status visuals driven by custom combat events.

### custom

- **what:** Hero selection for two teams of five and control ownership of the chosen hero.; **capability:** teams-roles-loadouts
- **what:** Lane wave scheduling around premade Spawners, tower targeting, neutral camp resets and lane-defense progression.; **capability:** agent-behavior
- **what:** Hero spells, mana, cooldowns, status effects, item abilities and tower/Ancient damage.; **capability:** combat-abilities
- **what:** Last-hit gold, deny rewards/reductions, shop prices and buyback cost/eligibility.; **capability:** currency-transactions
- **what:** XP, hero levels and ability upgrades; deny rules reduce enemy gains; clear progression on new match.; **capability:** progression-upgrades
- **what:** Equipment, consumables, wards and courier delivery ownership.; **capability:** inventory-ownership
- **what:** Team fog of war, wards and server-filtered enemy/minimap visibility.; **capability:** private-player-state
- **what:** RTS camera pan/zoom, map navigation and screen-to-world command targeting.; **capability:** camera-control-modes

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Hero HP/mana and level; Ability icons, ranks and cooldowns; Inventory and active item cooldowns; Gold, shop and courier controls; Minimap with allied vision; Team kills, match clock and hero portraits; Respawn timers and buyback status; Last hits/denies and scoreboard; Target unit panel and status effects; Hero draft screen; Combat messages and pings; Lobby, settings and post-match statistics

**level:** src/level.json places two bases/Ancients, three lanes of tower MeshActors, 10 PlayerStarts, tagged TargetPoints, Spawners, neutral camp TriggerSpheres, shop Interactables, NavigationBounds/NavigationModifiers and overhead CameraActor. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 10-player realtime authoritative simulation for heroes, many creeps, vision, projectiles, inventory and cooldowns; reconnect support.

**ip note:** Avoid Dota/Valve names, hero designs, voice lines, item artwork and the specific map; create original heroes and objectives.

## gsplat fit

**score:** 3

**why:** A captured park can support lanes, but dense scenery fights isometric readability, fog-of-war presentation and editable vegetation.

**adaptation:** Use a scanned garden as a low-detail backdrop, overlay clean traversable lanes, mesh towers and high-contrast 3D heroes, and hide unseen units with a separate visibility system.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- TargetPoint
- Spawner
- NavigationBounds
- NavigationModifier
- Projectile
- TriggerSphere
- Interactable
- MeshActor
- CameraActor
- senses
- worldWidget
- particleEffect
- characterMovement

### missing

- Hero selection for two teams of five and control ownership of the chosen hero.
- Lane wave scheduling around premade Spawners, tower targeting, neutral camp resets and lane-defense progression.
- Hero spells, mana, cooldowns, status effects, item abilities and tower/Ancient damage.
- Last-hit gold, deny rewards/reductions, shop prices and buyback cost/eligibility.
- XP, hero levels and ability upgrades; deny rules reduce enemy gains; clear progression on new match.
- Equipment, consumables, wards and courier delivery ownership.
- Team fog of war, wards and server-filtered enemy/minimap visibility.
- RTS camera pan/zoom, map navigation and screen-to-world command targeting.

## capabilities missing

- agent-behavior
- authoritative-network-validation
- camera-control-modes
- combat-abilities
- currency-transactions
- inventory-ownership
- private-player-state
- production-scheduling
- progression-upgrades
- tactical-status-ui
- tactical-team-ai
- teams-roles-loadouts
- timing-input-minigames

**id:** dota-2

## aliases

- dota
- dota2
- defense of the ancients
- defence of the ancients
- moba like dota

**category:** steam

**platform:** Steam PC; card scope: standard 5v5 Ancient destruction

## popularity

**evidence:** 980,091 current players at 2026-10-26T17:02:31Z; last-30-days peak 1,096,364; September 2025 peak 953,869. All-time peak shown separately as 1,291,328.

**source:** https://steamcharts.com/app/570

**as of:** 2026-10

## routing

### genres

- moba
- strategy
- team-pvp

### keywords

- lanes
- ancient
- creeps
- last hit
- deny
- heroes
- jungle
- fog of war

