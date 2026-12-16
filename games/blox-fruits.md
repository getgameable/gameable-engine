# Blox Fruits

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Quest across islands, defeat enemies and bosses, and develop sword, martial-art or fruit powers.

**core loop:** Accept an NPC quest, defeat a group with basic attacks and skills, turn in for XP/cash, improve stats or mastery and sail onward.

**template:** brawler

**template status:** exists

**Base template:** action

**Start instruction:** Start from the action template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** action

**template fit notes:** The existing action template supplies third-person melee hero, enemies and navigation; add quests, persistent RPG stats/mastery, ranged/fruit skills, islands/boats and PvP.

## rules

**objective:** Progress through islands and seas, build a combat loadout and defeat harder bosses; optional PvP competes for prestige rather than a single campaign finish.

**lose conditions:** Health depletion causes death and respawn; it interrupts a quest/combat attempt. Exact current cash/bounty loss rules are unknown.

**scoring:** Character level/XP, money, weapon/fruit mastery, stat allocation and PvP bounty/honor progression.

**round structure:** Persistent action RPG with repeatable quests and boss encounters, optional PvP and sea travel; not timed rounds.

### key mechanics

- Fight NPC enemies/bosses to earn quest rewards and levels; allocate earned stat points among Melee, Defense, Sword, Gun and Blox Fruit.
- Each character level awards 3 stat points; weapon/fruit mastery increases from using it to finish enemies and unlocks additional moves.
- Use melee, swords, guns or equipped fruit abilities; abilities have distinct inputs and cooldowns.
- Sail between islands and follow level-gated progression into later seas.
- Official current listing reports level cap 3000; the indexed Stats wiki still says 2800, so 3000 takes precedence here.
- World fruits spawn hourly and despawn after 20 minutes; the official description says the dealer restocks every 4 hours.

## players

**min:** 1

**max:** 12

**mode:** mmo

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse camera/click basic attack; hotbar selects weapon/fruit; Z/X/C/V/F commonly select skills. Exact full live movement binds unknown.

**gamepad:** Native full bindings unknown. Adaptation: sticks move/look, trigger attack, shoulder plus face buttons for skills, focused quest/stat menus.

**touch:** Virtual joystick/camera drag, jump/dash buttons, hotbar and on-screen skill/cooldown buttons; tap NPC quests and stat upgrades.

**movement:** Walk/run/jump/dash with ability-specific travel and boat sailing.

**ai:** Quest enemies aggro and attack; bosses use stronger telegraphed patterns; NPC vendors and quest givers remain at interaction points.

**world:** Open ocean linking level-banded islands with towns, quest NPCs, enemy zones and boss arenas.

## ui hud

- Health and energy bars
- Level/XP and cash; bounty/honor
- Active quest objective, kill count and reward
- Weapon/fruit hotbar, mastery and skill unlock/cooldowns
- Stats allocation menu
- Inventory, fruit dealer and shop
- Quest/dialogue screens
- Compass/travel indicators and settings

## ui style

**layout:** The classic desktop HUD groups Menu, money/fragments, level/XP, green Health and blue Energy along the lower-left; a tracked quest box sits above that cluster. Numbered weapons occupy bottom-center, while mastery and a vertically stacked list of named, keybound skills occupy lower-right; mobile shifts bars and adds large action buttons.

**typography:** Bold compact sans serif, large white/colored outlined numerals, mixed-case labels and uppercase action emphasis; Google Font: Roboto Condensed.

**palette:**

- #FFFFFF outlined HUD labels (approximate)
- #303030 translucent panels and bar tracks (approximate)
- #43CF62 Health fill (approximate)
- #35A8EB Energy fill (approximate)
- #F4D04A level/XP and menu emphasis (approximate)
- #BC68EC fragment/mastery accents (approximate)

**screens:**

- Team choice: large Pirates/Marines choices with colored illustrated panels before island play.
- Quest dialogue: NPC conversation and accept/decline, then a persistent objective/kill-count/reward box.
- Stats: centered dark allocation list with numeric attributes and plus buttons.
- Inventory/shop/dealer: dark item grids, rarity-colored labels, preview/details and buy/equip controls.
- Skill HUD: mastery level and unlock requirements alongside moves; unavailable skills remain visually subdued.
- Death/respawn: short death and return to a spawn point; no universal round scoreboard in normal progression.
- Level/quest complete: reward messages stack over the world; settings include damage-counter and camera-shake toggles.

**notes:** The paired green/blue bars and right-hand mastery/skill list distinguish its action-RPG HUD. Treat this as the familiar/classic arrangement; use original factions, powers and assets rather than One Piece-derived names, fruit art or Blox Fruits branding.

ui sources: https://trellofinder.com/games/blox-fruits, https://blox-fruitswiki.com/wiki/energy/, https://bloxfruitswiki.org/wiki/settings/

## juice

- Basic hit: sharp contact flashes, impact sounds and target health loss make each repeated strike readable.
- Power attack: colored elemental trails, area bursts and move-specific sounds expand well beyond the avatar; heavier moves can shake the camera.
- Damage chain: a visible damage counter aggregates dealt damage when enabled, letting repeated hits read as one growing total.
- Use skill: Energy drops and the corresponding skill enters cooldown; an insufficient-energy message blocks unaffordable moves.
- Enemy defeated: the opponent collapses/disappears and reward messages report money/XP; mastery can increase for the equipped style.
- Level up: a bright aura/burst and prominent level-up notification interrupt grinding, with a celebratory cue.
- Quest complete: objective completion produces stacked reward text and progression gains rather than a separate full-screen results table.
- Player death: health empties, the avatar dies and returns at spawn; the interruption is short relative to long-term leveling.

**look feel:** Bright anime-adventure islands, flashy powers, repeated small combat victories and long-term character growth.

**session length:** Unknown typical measured session; quests/bosses form short loops within long persistent progression.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent action RPG: quests, bosses, optional PvP and death/respawn, no timed match victory. Interrupt the active quest/combat attempt on death; unknown cash/bounty penalties stay configurable.
- **name:** GameState; **role:** Shared world lifecycle and elapsed time; custom schedule tracks fruit spawns and dealer rotation.
- **name:** PlayerState; **role:** Identity and session kills/deaths; custom profile stores level/XP, money, mastery, stat allocations and bounty/honor.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route movement, attacks, ability inputs/cooldowns, quest interactions, stat allocation and boat entry/exit.
- **name:** AIController; **derive:** defineAIController; **role:** Possess enemies/bosses for navigation and custom encounter attack decisions via runBehaviorTree.
- **name:** CharacterActor; **derive:** defineActor; **role:** Island enemies, bosses and quest NPC bundles; attacks and progression belong to custom systems.

### actors

- **name:** PlayerStart; **role:** Island spawn markers.
- **name:** Interactable; **role:** Quest givers, dealer, travel/boat and boss interactions through derived onInteract.
- **name:** Spawner; **role:** Registered enemy/boss classes at tagged island TargetPoints; custom encounter rules choose waves.
- **name:** TargetPoint; **role:** Enemy, boss and dock destinations.
- **name:** NavigationBounds; **role:** Walkable island combat areas.
- **name:** Projectile; **role:** Swept gun/fruit projectiles with owner attribution; damage/speed/asset set by ability data.
- **name:** Pickup; **role:** World fruit interactions with custom equip/inventory handling; respawnSeconds does not implement the global schedule.
- **name:** MeshActor; **role:** Island terrain/buildings and dock collision.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Ground movement and character collision. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person combat view.
- **name:** particleEffect; **on:** Projectile and CharacterActor (ability and impact effects); **role:** Original fruit/weapon attack effects.
- **name:** audioComponent; **on:** definition.player body; **role:** Attack, mastery and quest feedback.
- **name:** worldWidget; **on:** Enemy CharacterActor; **role:** Health, level and boss status.

### custom

- **what:** Level cap 3000; award 3 stat points per level among Melee, Defense, Sword, Gun and Blox Fruit; mastery grows from finishing enemies with the equipped discipline and unlocks moves.; **capability:** progression-upgrades
- **what:** Repeatable quests, rewards, bosses and level-gated island/sea progression.; **capability:** mission-puzzle-graphs
- **what:** Melee/sword/fruit move sets, input-specific abilities, cooldowns and status resolution.; **capability:** combat-abilities
- **what:** Gun aiming, shot validation and weapon behavior beyond basic Projectile motion.; **capability:** weapon-handling
- **what:** Fruit/weapon inventory, equipment and fruit replacement/equip rules.; **capability:** inventory-ownership
- **what:** Boat handling, boarding/dismount and sea travel.; **capability:** vehicle-controllers
- **what:** World fruits spawn hourly, despawn after 1200 seconds and dealer restocks every 14400 seconds.; **capability:** world-calendar-scheduling
- **what:** PvP eligibility, faction selection and bounty/honor awards; unknown loss values remain configurable.; **capability:** teams-roles-loadouts
- **what:** Save RPG stats, allocated points, equipment, mastery, quest/sea unlocks and currency.; **capability:** persistent-state

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Health and energy bars; Level/XP and cash; bounty/honor; Active quest objective, kill count and reward; Weapon/fruit hotbar, mastery and skill unlock/cooldowns; Stats allocation menu; Inventory, fruit dealer and shop; Quest/dialogue screens; Compass/travel indicators and settings. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places island PlayerStarts, quest/dealer Interactables, enemy Spawners/TargetPoints, navigation bounds and island collision meshes; custom boats and hourly fruit spawning are runtime systems. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders.

**multiplayer needs:** 12-player realtime combat and ability validation, synchronized NPCs/boats; server-owned quests, XP, items and persistence.

**ip note:** Avoid Blox Fruits branding and One Piece-derived characters, fruit artwork, named moves, islands and music; create an original elemental adventure.

## gsplat fit

**score:** 4

**why:** Captured islands and ports suit exploration; highly mobile anime combat needs clear collision and effects over realistic backgrounds.

**adaptation:** Use original tropical harbor captures as connected combat zones, separate boats and enemies, bounded arenas and readable original ability VFX.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- Interactable
- Spawner
- TargetPoint
- NavigationBounds
- Projectile
- Pickup
- MeshActor
- characterMovement
- cameraArm
- particleEffect
- audioComponent
- worldWidget

### missing

- Level cap 3000; award 3 stat points per level among Melee, Defense, Sword, Gun and Blox Fruit; mastery grows from finishing enemies with the equipped discipline and unlocks moves.
- Repeatable quests, rewards, bosses and level-gated island/sea progression.
- Melee/sword/fruit move sets, input-specific abilities, cooldowns and status resolution.
- Gun aiming, shot validation and weapon behavior beyond basic Projectile motion.
- Fruit/weapon inventory, equipment and fruit replacement/equip rules.
- Boat handling, boarding/dismount and sea travel.
- World fruits spawn hourly, despawn after 1200 seconds and dealer restocks every 14400 seconds.
- PvP eligibility, faction selection and bounty/honor awards; unknown loss values remain configurable.
- Save RPG stats, allocated points, equipment, mastery, quest/sea unlocks and currency.

## capabilities missing

- combat-abilities
- inventory-ownership
- mission-puzzle-graphs
- objective-scoring
- persistent-state
- progression-upgrades
- teams-roles-loadouts
- vehicle-controllers

**id:** blox-fruits

## aliases

- blox fruit
- blox fruits
- bloxfruits
- block fruits
- blox fruits like one piece
- frutas blox

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 149,049 concurrent players (rank 7); 65,111,391,929 lifetime visits (rank 3) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- action
- rpg
- adventure

### keywords

- islands
- fruits
- powers
- bosses
- quests
- mastery
- swords
- boats

