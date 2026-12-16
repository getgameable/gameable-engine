# Creature-collecting RPG

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Explore a tile-based world, befriend original creatures and train a small party for turn-based battles.

**core loop:** Walk a route, encounter a wild creature or trainer, choose moves or items, then heal, improve the party and unlock the next area.

**template:** adventure

**template status:** exists

**Base template:** third-person

**Start instruction:** Start from the third-person template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** adventure

**template fit notes:** Start from adventure → third-person, the ROUTING.md exploration/dialogue/interactable scaffold. Author a top-down tilted follow camera, grid overworld and custom turn-based battle state machine; the scaffold does not supply creature collection or battles.

## rules

**objective:** Build a varied creature collection and complete an original regional trainer challenge.

**lose conditions:** A party with no conscious creatures loses the battle and returns to a healing point; configure any currency penalty.

**scoring:** Collection discoveries, trainer victories, creature experience and regional milestones rather than a continuous arcade score.

**round structure:** Persistent overworld exploration interrupted by discrete turn-based encounters; a battle ends on victory, defeat, successful capture or escape.

### key mechanics

- Move one tile per step; terrain and NPCs block occupied cells.
- Tall-grass steps can start seeded wild encounters; trainers initiate authored challenges.
- Choose one move, item, switch or escape attempt per turn; resolve action order and effects deterministically.
- Moves spend configured resources and change HP or status; zero HP makes a creature unable to act.
- Capture eligible wild creatures with items; trainer-owned creatures cannot be captured.
- Experience, evolution requirements, party capacity and affinity interactions are original configurable data.
- Signs, dialogue and healing stations guide exploration; save collection and quest progress.

## players

**min:** 1

**max:** 1

**mode:** solo

**local or online:** local single-player

**camera:** top-down tilted fixed-angle follow

## controls

**keyboard mouse:** Arrows/WASD face and step, hold to keep walking, Shift run, E/Enter interact or confirm, Escape cancel/menu; select battle commands with keys or pointer.

**gamepad:** D-pad/left stick face and step, hold to continue, shoulder run, south confirm/interact, east cancel, menu opens party/items.

**touch:** Four-direction pad with held stepping, run toggle, contextual interact and large battle command buttons; tap party and item menus.

**movement:** Grid-based, one tile per step; quick taps turn in place, held directions continue stepping, running shortens step duration; walls and occupied NPC tiles cause a bump.

**ai:** NPC trainers stand or patrol reserved grid tiles; trainer sight and dialogue start battles. Battle opponents select legal moves, items or switches from authored tactics.

**world:** Connected tile-authored towns, routes, tall-grass patches, caves and interiors with healing stations, signs, trainers and progression gates.

## ui hud

- Party portraits, HP, status and level
- Interaction and route/location labels
- Battle command menu: moves, items, party and escape
- Active creature HP, resource counts and turn feedback
- Capture result and collection entry
- Party/inventory and creature detail screens
- Dialogue, signs, healing confirmation and shop
- Map, regional milestones, save/load and settings

## ui style

**layout:** Keep exploration readable with a compact party strip and contextual prompt; battle view places opponent status above and player status beside a bottom command panel. Collection and party use focused cards.

**typography:** Use the Gameable Plus Jakarta Sans hierarchy with clear move labels and tabular HP/resource numbers.

**palette:**

- Gameable dark canvas for menus
- Gameable mint accent for focus and confirm
- Gameable pink for errors and depleted HP warnings

**screens:**

- Title and save selection
- Overworld and dialogue
- Battle command and target selection
- Capture result and creature details
- Party, inventory and collection
- Healing, defeat return and settings

**notes:** Follow STYLE.md tokens, pills and 16px cards. Use original creature silhouettes, names, icons and interface art.

ui sources: docs/recipes/move-on-a-grid.md, STYLE.md

## juice

- Blocked step: brief bump animation and soft cue without sliding into the wall.
- Encounter: grass rustle and short transition into the battle scene.
- Move: original effect, impact cue and readable HP change.
- Capture: timed original container animation followed by success or escape feedback.
- Level up: stat changes and a short original reward cue; defeat returns clearly to healing.

**look feel:** A welcoming original creature world with readable routes, distinct habitats and brief tactical encounters; no borrowed characters, sounds or branding.

**session length:** Target 10–30 minutes per route or trainer milestone; collection progress persists across sessions.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent exploration session; custom state machine switches overworld, encounter transition, battle turns, resolution and healing return.
- **name:** GameState; **role:** Current route, encounter phase, active party and battle turn; custom creature state holds collection and progression.
- **name:** PlayerState; **role:** Trainer identity, milestones and collection ownership.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess the hero; route grid direction/run requests, interaction and battle/menu commands; suspend overworld movement during battles.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original hero and NPC trainers; creatures have independently authored battle representations.
- **name:** AIController; **derive:** defineAIController; **role:** Choose NPC trainer patrol destinations and custom legal battle actions; standing trainers need no movement requests.

### actors

- **name:** PlayerStart; **role:** Arrival and healing-return tiles.
- **name:** CharacterActor; **role:** NPC trainers use gridMovement with collision: 'Pawn', or stand still on box bodies with collision: 'Pawn'; occupied tiles block the hero.
- **name:** TriggerBox; **role:** Tall-grass encounter zones use body collision: 'Trigger'; custom seeded step-completion logic rolls encounters without retriggering during battle.
- **name:** Interactable; **role:** Signs, dialogue, healing stations and shops; derived onInteract dispatches the matching action.
- **name:** MeshActor; **role:** Original route and town scenery; separate body components provide wall collision.
- **name:** CameraActor; **role:** Tilted top-down overworld view and authored battle framing.

### components

- **name:** gridMovement; **on:** CharacterActor (hero and patrolling NPC trainers); **role:** One tile per step with collision: 'Pawn'; quick tap turns, hold walks, run shortens steps, blocked tiles bump and walkers reserve destinations. See docs/recipes/move-on-a-grid.md.
- **name:** box; **on:** CharacterActor (stationary NPC trainers); **role:** Standing collision: 'Pawn' bodies block occupied tiles without a walking component.
- **name:** abilities; **on:** Custom creature battle actors; **role:** Own HP attributes, move abilities, costs and effects; the custom turn state machine decides when legal moves activate.
- **name:** inventoryComponent; **on:** Hero CharacterActor; **role:** Store capture, healing and other items; custom battle rules validate and consume an item on its turn.

### custom

- **what:** Turn-based battle state machine: command selection, legal targets, action ordering, abilities activation, HP/status resolution, switching, capture, escape and defeat/healing return. Species and move rows come from defineDataTable; encounter tables, trainer parties and growth curves from dataAsset.; **capability:** round-phase-orchestration
- **what:** Seeded tall-grass encounters per completed step, trainer challenges and quest gates.; **capability:** mission-puzzle-graphs
- **what:** Creature collection, party ownership, capture eligibility and item consumption over inventoryComponent.; **capability:** inventory-ownership
- **what:** Experience, learning and evolution using defineDataTable/dataAsset content.; **capability:** progression-upgrades
- **what:** Save/load collection, party, inventory, regional milestones and healing checkpoint.; **capability:** persistent-state
- **what:** Trainer patrol decisions and legal battle move selection.; **capability:** agent-behavior

**hud:** Custom exploration, dialogue, collection and turn-based battle widgets show party HP, moves/resources, items, capture outcomes and milestones; matchSummary() is only the session summary.

**level:** src/level.json places route/healing PlayerStarts, NPC trainer CharacterActors, sign/healing Interactables and tall-grass TriggerBoxes. Walls use body collision: 'BlockAll'; spawnTileColliders builds tile walls aligned with gridMovement. Grass/transition sensor bodies use collision: 'Trigger'. Author the tilted top-down camera and separate battle staging area.

**multiplayer needs:** None for the baseline; trading or online battles would require separately specified ownership validation and synchronization.

**ip note:** Never ship Pokemon names, creatures, art or trademarks; use only original names, creature designs, world, music and branding.

## gsplat fit

**score:** 4

**why:** Captured towns and nature can form a tilted-camera diorama, while creatures, tall grass and tile collision remain separate authored actors.

**adaptation:** Align logical tiles and collision proxies to a captured garden or village; keep encounter grass, gates and all creatures separate from the static splat.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- AIController
- PlayerStart
- TriggerBox
- Interactable
- CameraActor
- MeshActor
- gridMovement
- box
- spawnTileColliders
- abilities
- inventoryComponent
- defineDataTable
- dataAsset

### missing

- Turn-based battle state machine, action ordering, switching, capture and escape rules.
- Seeded grass encounters, trainer challenges and regional progression.
- Creature experience/evolution, collection ownership and persistent save/load.

## capabilities missing

- agent-behavior
- inventory-ownership
- mission-puzzle-graphs
- persistent-state
- progression-upgrades
- round-phase-orchestration

**id:** creature-collector

## aliases

- pokemon
- pokemon-like
- monster tamer
- creature collector
- monster collecting rpg

**category:** steam

**platform:** PC RPG genre; original browser adaptation with keyboard/mouse, gamepad and touch

## popularity

**evidence:** Genre reference card rather than a specific release; no player-count or sales claim.

**source:** https://en.wikipedia.org/wiki/Monster-taming_game

**as of:** 2026-10

## routing

### genres

- rpg
- adventure
- collection
- turn-based

### keywords

- creatures
- monster taming
- collecting
- grid overworld
- tile stepping
- tall grass
- trainer battles
- capture
- party
- moves
- healing

