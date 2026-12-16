# Baldur's Gate 3

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A choice-driven party RPG combines exploration and dialogue with dice-resolved tactical turn-based combat.

**core loop:** Inspect a scene, speak or make a skill check, position party members, then spend a character's turn resources on movement and actions.

**template:** party-tactics

**template status:** exists

**Base template:** strategy

**Start instruction:** Start from the strategy template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** new:party-tactical-rpg

**template fit notes:** The strategy template supplies the top-down camera, click selection, click-to-move on the nav grid with a path and movement-budget preview, attack orders and an optional initiative turn mode; exploration and dialogue come from build_with. third-person contributes exploration but not the click control and camera that define the genre.

## rules

**objective:** Resolve quests and the main campaign through combat, dialogue and exploration choices.

**lose conditions:** A defeated party usually requires loading a save; zero-HP characters may be downed and can die unless stabilized or revived. Difficulty changes failure persistence.

**scoring:** XP grants levels up to 12; gold buys items. Quest outcomes and relationships matter more than a competitive score.

**round structure:** Three-act campaign; real-time exploration switches to initiative-ordered turns during combat; encounters end when threats are resolved or escaped.

### key mechanics

- Control a party of up to four; allocate characters among human players in co-op.
- A normal turn provides movement, one action and one bonus action, with reactions on triggers; abilities can modify these budgets.
- Attack and skill outcomes use dice and modifiers; d20 attack rolls challenge armor class.
- Terrain, height, surfaces and explosive objects enable tactical combinations.
- Spells consume slots and class resources; rests recover eligible resources.
- Dialogue checks and branching decisions can avoid fights or change later quests.

## players

**min:** 1

**max:** 4

**mode:** coop

**local or online:** online and local split-screen (up to 2 local)

**camera:** isometric

## controls

**keyboard mouse:** Suggested rebuild mapping (not a verified native preset): Click move/interact/target, hotbar choose actions/spells, mouse/keys pan and rotate camera, I inventory, M map, Space end turn/advance dialogue by context.

**gamepad:** Left stick direct movement, right stick camera, contextual interaction, radial action menus, target selection and dedicated end-turn confirmation.

**touch:** Proposed tap-to-move/select with large action menus, drag camera, target preview and explicit confirm/end-turn; turn-based pacing is favorable but menus are dense.

**movement:** Point-and-click exploration or direct controller movement; distance-budgeted movement, jumping and repositioning in combat.

**ai:** Enemies choose reachable targets, spells and tactical positions on their turns; NPCs follow dialogue/quest states; companions can follow outside combat.

**world:** Connected authored exploration regions with settlements, wilderness, interiors, vertical combat spaces, secrets and interactable scenery.

## ui hud

- Party portraits, HP and conditions
- Initiative order and current turn
- Action/bonus action/reaction and movement budgets
- Spell slots, cooldowns and hotbar/radial menu
- Target hit chance, range and movement preview
- Combat log and dice results
- Dialogue choices and skill-check roll screen
- Inventory/equipment and character sheet
- Journal, map and quest markers
- Camp/rest and party management
- Character creation/level-up
- Co-op lobby, saves, settings and game-over/load flow

## ui style

**layout:** On keyboard/mouse, linked party portraits run down the left; the circular minimap and small utility buttons occupy top-right. A dense gold-edged hotbar spans bottom-centre around the active portrait, health and action resources; combat adds initiative portraits across the top, movement paths/hit chances in the world, an End Turn button lower-right and an expandable combat log at right.

**typography:** Classical serif headings with small readable book-like body text and restrained gold borders; Google Font: EB Garamond.

**palette:**

- #E7DDC7 parchment-white text
- #B99A59 antique-gold frames and active selections
- #211F24 dark tooltip and hotbar surfaces
- #A43936 health and enemy emphasis
- #4C9C87 available action/resource accents

**screens:**

- Title: animated fantasy vista with gold serif menu list.
- Character creation/level-up: large character model beside dark framed choices, tabs, ability icons and confirmation controls.
- Exploration/combat: bottom hotbar; initiative strip and movement budget become prominent when turns begin.
- Dialogue/check: cinematic faces and numbered choices; checks isolate a large rotating d20, target number and selectable bonuses on a dark vignette.
- Inventory/trade: multiple column grids with equipment silhouettes, item rarity colors, gold totals and nested tooltips.
- Journal/map/camp: tabbed book-like panels and annotated map; rest uses framed confirmation and camp scenes.
- Pause/save/load: dark ornate panels with save thumbnails; party defeat brings a prominent reload/game-over panel.

**notes:** Portrait chains, gold filigree, dense tooltips and the theatrical d20 distinguish it; controllers replace the hotbar with radial action menus. Create original fantasy lore, portrait/spell art, dice ornament, dialogue and music without copying D&D or Baldur's Gate IP.

ui sources: https://baldursgate3.game/news/patch-2-now-live_89, https://bg3.wiki/wiki/Dice_rolls, https://store.steampowered.com/app/1086940/

## juice

- Target action: a path and destination marker show movement expenditure, while a percent near the target previews hit chance; hover produces subtle ticks.
- Dice check: a large d20 tumbles with rattling/clacking, settles, then modifiers add into the total before a success/failure flourish.
- Attack: weapon arc or spell flash, impact sound and target reaction accompany floating damage or miss text.
- Critical: stronger audiovisual emphasis and critical text punctuate the hit; nearby environmental effects may trigger additional reactions.
- Condition: an icon appears beside portrait/overhead status with short explanatory text; persistent effects retain world particles.
- Turn change: initiative highlight advances with a UI cue; action icons and End Turn state update.
- Level up: gold light and a chime draw attention to the portrait-level-up control and unlock menu.
- Downed/defeat: body falls, portrait shows downed/death state; total party defeat interrupts with a load-game panel and subdued audio.

**look feel:** Detailed fantasy environments, cinematic conversations and reactive elemental encounters; patient tactical decisions alternate with narrative discovery.

**session length:** Estimated 5-30 minutes per encounter and 60-180 minutes per play session; campaign spans many sessions.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Three-act campaign; exploration versus initiative combat phases; up to four party members shared among human players; party defeat loads a save subject to difficulty persistence; no kill-score win.
- **name:** GameState; **role:** Encounter phase, initiative/current turn, resolved threats and party status.
- **name:** PlayerState; **role:** Human seat and party-control assignment; custom character sheets own XP, gold, slots and relationships.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Party selection, click/tap movement/path preview, action/bonus/reaction targeting and dialogue decisions.
- **name:** CharacterActor; **derive:** defineActor; **role:** Party members and NPC character bundles; custom rules provide downed/dead/active states.
- **name:** AIController; **derive:** defineAIController; **role:** Possess non-player party members and enemies; navigate using custom turn-budget and tactical action choices.

### actors

- **name:** PlayerStart; **role:** Up to four party starting positions.
- **name:** Interactable; **role:** Derived NPC dialogue, loot and rest points; onInteract opens custom encounter/campaign flow.
- **name:** Door; **role:** Authored kinematic dungeon doors; quest/lock eligibility supplied by custom rules.
- **name:** TriggerBox; **role:** Encounter, quest and surface-region overlap markers.
- **name:** Projectile; **role:** Spell/throw flight visuals and swept movement; custom dice resolver determines legal combat outcomes instead of unconditional hit damage.
- **name:** MeshActor; **role:** Terrain/height cover and derived explosive props with custom health/reactions.
- **name:** NavigationBounds; **role:** Walkable tactical area; authored agentRadius and maxClimb constrain paths.
- **name:** NavigationModifier; **role:** areaClass=null excludes blocked terrain and closed routes.
- **name:** CameraActor; **role:** Tactical starting view and authored dialogue shots.
- **name:** TargetPoint; **role:** Party, dialogue staging and encounter destinations.

### components

- **name:** characterMovement; **on:** Player CharacterActor and walking NPC/enemy CharacterActors; **role:** Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** worldWidget; **on:** CharacterActor; **role:** HP, initiative and condition indicators.
- **name:** particleEffect; **on:** Custom spell and surface actors; **role:** Spell/status and elemental-surface visuals.
- **name:** audioComponent; **on:** CharacterActor and dialogue actors; **role:** Attack, spell and dialogue cues.

### custom

- **what:** Initiative order, turn ownership, movement budget, one action and one bonus action on a normal turn, triggered reaction prompts and ability-modified budgets; leave combat when threats resolve or escape succeeds.; **capability:** round-phase-orchestration
- **what:** d20 attacks versus armor class, modifiers, skill checks, spells/slots, class resources, downed/death/stabilize/revive and rest recovery.; **capability:** combat-abilities
- **what:** XP and class progression up to level 12 with authored unlock tables.; **capability:** progression-upgrades
- **what:** Party of up to four with explicit character ownership/allocation among co-op human players.; **capability:** teams-roles-loadouts
- **what:** Tactical path preview, height/occlusion-aware camera and dialogue framing.; **capability:** camera-control-modes
- **what:** Three-act branching quests/dialogue checks, relationships and choices that avoid combat or alter later outcomes.; **capability:** mission-puzzle-graphs
- **what:** Party inventory, equipment and consumable/spell resource ownership.; **capability:** inventory-ownership
- **what:** Gold rewards and item shop transactions.; **capability:** currency-transactions
- **what:** Elemental surfaces, terrain/height interactions and explosive-object tactical combinations with collision updates on destruction.; **capability:** mutable-world-collision
- **what:** Campaign/quest/party state, load-on-party-defeat flow and difficulty-specific save/failure persistence.; **capability:** persistent-state
- **what:** Co-op turn ownership, shared dice outcomes, inventory and dialogue decisions.; **capability:** authoritative-network-validation

**hud:** matchSummary() lifecycle/results fields plus game-specific widgets: Party portraits, HP and conditions; Initiative order and current turn; Action/bonus action/reaction and movement budgets; Spell slots, cooldowns and hotbar/radial menu; Target hit chance, range and movement preview; Combat log and dice results; Dialogue choices and skill-check roll screen; Inventory/equipment and character sheet; Journal, map and quest markers; Camp/rest and party management; Character creation/level-up; Co-op lobby, saves, settings and game-over/load flow

**level:** src/level.json places party PlayerStarts, original terrain/explosive MeshActors, NPC/Interactable dialogue and loot hooks, Doors, encounter/surface TriggerBoxes, navigation bounds/modifiers, staging TargetPoints and tactical/dialogue CameraActors. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Up to four-player co-op; low-rate authoritative turn commands during combat, realtime exploration positions, synchronized dialogue choices, party ownership and save/reconnect.

**ip note:** Avoid Baldur's Gate/Dungeons & Dragons names, characters, story, setting, spell text and art; use original lore and independently authored rules text.

## gsplat fit

**score:** 4

**why:** Captured ruins and interiors support atmospheric exploration; tactical camera occlusion and mutable surfaces require additional geometry and overlays.

**adaptation:** Scan a ruin courtyard, author walkable elevation and collision, add separate mesh interactables and surface decals, then build one original branching quest and turn-based encounter.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- Interactable
- Door
- TriggerBox
- Projectile
- MeshActor
- NavigationBounds
- NavigationModifier
- CameraActor
- TargetPoint
- worldWidget
- particleEffect
- audioComponent
- characterMovement

### missing

- Initiative order, turn ownership, movement budget, one action and one bonus action on a normal turn, triggered reaction prompts and ability-modified budgets; leave combat when threats resolve or escape succeeds.
- d20 attacks versus armor class, modifiers, skill checks, spells/slots, class resources, downed/death/stabilize/revive and rest recovery.
- XP and class progression up to level 12 with authored unlock tables.
- Party of up to four with explicit character ownership/allocation among co-op human players.
- Tactical path preview, height/occlusion-aware camera and dialogue framing.
- Three-act branching quests/dialogue checks, relationships and choices that avoid combat or alter later outcomes.
- Party inventory, equipment and consumable/spell resource ownership.
- Gold rewards and item shop transactions.
- Elemental surfaces, terrain/height interactions and explosive-object tactical combinations with collision updates on destruction.
- Campaign/quest/party state, load-on-party-defeat flow and difficulty-specific save/failure persistence.
- Co-op turn ownership, shared dice outcomes, inventory and dialogue decisions.

## capabilities missing

- camera-control-modes
- combat-abilities
- inventory-ownership
- mission-puzzle-graphs
- navigation-job-ai
- objective-scoring
- persistent-state
- progression-upgrades
- round-phase-orchestration
- teams-roles-loadouts
- timing-input-minigames

**id:** baldurs-gate-3

## aliases

- bg3
- baldurs gate
- baldur gate 3
- baldur's gate
- baldurs gate iii
- turn based rpg like bg3

**category:** steam

**platform:** Steam PC; unmodded campaign, solo or up to four-player cooperative party

## popularity

**evidence:** 25,508 current players at 2026-10-26T11:01:27Z; last-30-days peak 72,504; April 2025 peak 168,862. Historical all-time peak 875,343 is separate from the 2025-2026 evidence.

**source:** https://steamcharts.com/app/1086940

**as of:** 2026-10

## routing

### genres

- rpg
- turn-based-tactics
- coop

### keywords

- party of four
- dice
- dialogue
- initiative
- action economy
- spell slots
- branching quests

