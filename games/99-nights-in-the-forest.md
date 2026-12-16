# 99 Nights in the Forest

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Scavenge a forest, keep a communal fire alive and survive escalating nights while rescuing missing children.

**core loop:** Chop or scavenge resources, carry them to camp, fuel the fire or craft equipment, cook/eat and prepare for the next nighttime threat.

**template:** survival-craft

**template status:** exists

**Base template:** survival-craft

**Start instruction:** Start from the survival-craft template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** survival-craft

**template fit notes:** The candidate survival-craft supplies gathering, recipes, hunger and camp progression; add light-based safety, night raids, rescue carries and accelerated day accounting.

## rules

**objective:** Reach the day-99 milestone; rescuing four children is a major parallel goal and accelerates day progression. A run can continue beyond 99.

**lose conditions:** Health loss from enemies or starvation kills players; a run fails when no surviving teammate can recover the party. Bandages/medkits can revive teammates.

**scoring:** Days survived, rescued children, campfire level and resources during the run; Diamonds/classes and badges outside it.

**round structure:** Continuous alternating days/nights with worsening encounters and crafting progression; beds/rescues can advance the displayed day counter faster.

### key mechanics

- Start a standard run with 1–5 players; the listed 25-player Roblox server cap is the lobby, not the ordinary survival party.
- Fuel and upgrade the central campfire; higher fire levels expand accessible/revealed forest and safe space.
- Bring wood and scrap to camp for crafting equipment, beds, defenses and resource tools; cook raw meat by the fire.
- The Deer is an unkillable night threat; use light/camp safety and avoid treating it as a normal damageable boss.
- Four children are held in locked caves; defeat guards, take the key, open the cave and carry the child back to camp.
- Rescues and beds accelerate the day counter; exact current full multiplier formula is unknown.
- Team size at run start scales difficulty; do not assume difficulty falls immediately when a teammate leaves.

## players

**min:** 1

**max:** 5

**mode:** coop

**local or online:** online

**camera:** first-person

## controls

**keyboard mouse:** WASD move, mouse look, Space jump; click equipped axe/weapon; interact/pick up with contextual prompts, use sack/hotbar to carry resources. Exact native full binds unknown.

**gamepad:** Exact native full binds unknown. Adaptation: sticks move/look, triggers tool/aim, buttons jump/interact and inventory/sack, radial crafting.

**touch:** Joystick and swipe look; hotbar tool, tap/hold interact, attack, sack and crafting buttons; large night-threat warnings.

**movement:** Walk/run/jump, carry resources in a sack, tool attacks and ranged combat; first-person baseline with third-person views possible.

**ai:** Deer stalks/chases after dark; wolves/bears guard rescue caves; cultists raid camp; wildlife supplies food/materials.

**world:** Procedurally arranged forest around a fixed campfire, fogged outer rings, resource structures and four rescue caves.

## ui hud

- Health and hunger
- Day/night counter and current day
- Campfire fuel and level
- Tool/weapon hotbar, ammo and sack capacity
- Crafting bench recipes and resource requirements
- Map/compass and rescue board/markers
- Teammate death/revive status
- Lobby class selection, Diamonds and badges
- Death/revive and run results

## ui style

**layout:** The day number/day-night status is large at the top-center; hunger is a slim icon-led meter at middle-left, with health in the peripheral survival HUD. The numbered tool/sack hotbar sits bottom-center; campfire fuel/level labels hover over the fire, and contextual pickup, crafting and revive prompts appear near the target.

**typography:** Bold straightforward sans serif, white with dark outline for world labels and day announcements; compact mixed-case recipe text on dark panels; Google Font: Roboto Condensed.

**palette:**

- #FFFFFF counters and prompt text (approximate)
- #252922 crafting/inventory backing (approximate)
- #E3AD51 hunger/fire progress (approximate)
- #71B55B health and available recipes (approximate)
- #D54A43 danger and downed alerts (approximate)

**screens:**

- Lobby/class select: class cards, Diamonds, party queues and upgrade/purchase information before entering a run.
- Run start/day transition: a centered day heading over the forest, then the compact day counter remains.
- Crafting: dark recipe list with item pictures, resource costs and craft buttons beside the bench.
- Map/rescue: world/map markers and rescue information, with fire growth expanding practical exploration.
- Downed/death: revive options and spectating; self-revive purchases can be offered in a centered pop-up.
- Day 99: story cutscene and reached-Day-99 elapsed-time announcement; survival can continue afterward.
- Pause/settings: Roblox/system or in-game options over the live cooperative session.

**notes:** White survival labels and a central day counter contrast with firelit darkness; the fire itself is the main world-space status panel. Do not copy the signature Deer, children, class art, title, map or sound recordings.

ui sources: https://99-nights-in-the-forest.fandom.com/wiki/Days, https://99-nights-in-the-forest.fandom.com/wiki/Hunger, https://www.pcgamer.com/gaming-industry/ive-been-playing-games-for-40-years-writing-about-them-for-20-and-im-here-to-say-parts-of-roblox-need-to-be-legislated-out-of-existence/

## juice

- Chop: repeated axe swings land with wood thuds and visible tree response; felling produces physical logs.
- Sack pickup: the item vanishes into carried storage and capacity updates with a short pickup/rustle cue.
- Feed fire: fuel visibly replenishes and the flames brighten; crackling anchors the safe area.
- Fire upgrade: the level/progress display advances and more terrain becomes available; exact upgrade sting is unverified.
- Eat: food consumption animates and restores the hunger meter with a bite/eating sound.
- Night begins: lighting falls, the day/night display changes and threatening ambient sounds replace the safer daylight rhythm.
- Enemy hit/damage: strike impacts and health loss accompany flinch/knockdown feedback; creature vocalizations identify danger.
- Teammate down: the fallen body/revive interaction becomes a cooperative objective; death opens revive/spectate choices.
- Day 99 reached: a cutscene and elapsed-time notice give a narrative payoff rather than ending all further play.

**look feel:** Dark woodland ambience, firelit refuge, distant animal cues and cooperative preparation punctuated by raids.

**session length:** Unknown typical measured duration; a complete day-99 run is substantially longer than one short round and varies with beds/rescues.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Start a standard 1–5 player run; snapshot starting party size for difficulty. Reach day 99 with optional continuation; four child rescues accelerate days. Fail only when no surviving teammate can recover the party; disable automatic death respawn.
- **name:** GameState; **role:** Run lifecycle and elapsed time; custom director shares day/night, displayed day, rescued count and campfire stage.
- **name:** PlayerState; **role:** Identity and run statistics; custom state owns health/hunger, carried resources, equipment and persistent Diamonds/classes/badges.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route move, gather, carry, fuel, craft, cook, combat, rescue and revive actions.
- **name:** AIController; **derive:** defineAIController; **role:** Possess guards and night threats; runBehaviorTree chooses pursuit, camp/light avoidance and guard states.
- **name:** CharacterActor; **derive:** defineActor; **role:** Guard and threat bundles/animations; custom logic makes the Deer invulnerable rather than using ordinary boss health.

### actors

- **name:** PlayerStart; **role:** Camp/lobby arrival markers; standard-run party seats are distinct from the 25-player lobby.
- **name:** Pickup; **role:** Wood, scrap, meat, cave keys and medical items; give item rewards only with custom shared inventory.
- **name:** Interactable; **role:** Campfire fueling/upgrades, crafting, cooking, beds and child rescue onInteract hooks.
- **name:** Spawner; **role:** Registered guard/enemy classes at tagged TargetPoints; custom director selects waves and starting-party difficulty.
- **name:** TargetPoint; **role:** Camp, cave, guard and threat destinations.
- **name:** Door; **role:** Locked caves use lockedBy key ids and consumeKey per authored cave data.
- **name:** NavigationBounds; **role:** Traversable forest/cave navigation bounds.
- **name:** HeightFog; **role:** Baseline atmosphere only; custom reveal logic owns campfire unlocks.
- **name:** ParticleEffect; **role:** Campfire preset=fire; effect does not implement fuel or safety.
- **name:** AmbientSound; **role:** Forest/night ambience.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Run/jump and collision. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** senses; **on:** Enemy CharacterActor; **role:** Threat perception; custom logic handles light and camp safety.
- **name:** worldWidget; **on:** Interactable (campfire) and definition.player body (downed player); **role:** Fire fuel/stage, rescue and revive prompts.
- **name:** audioComponent; **on:** Enemy CharacterActor; **role:** Threat-specific warning and pursuit cues.
- **name:** cameraComponent; **on:** definition.player body; **role:** First-person forest exploration and combat view.

### custom

- **what:** Alternate days/nights, worsen encounters, accelerate displayed days for beds/rescues; full multiplier formula remains unspecified.; **capability:** world-calendar-scheduling
- **what:** Hunger/starvation, campfire fuel and level-dependent safe/revealed space; bandages/medkits revive teammates.; **capability:** survival-hazard-systems
- **what:** Unkillable night Deer responds to light/camp safety; damageable cave guards use separate behavior.; **capability:** agent-behavior
- **what:** Consume wood/scrap for tools, beds and defenses; cook raw meat by the fire.; **capability:** recipes-crafting
- **what:** Resource depletion/collection, equipment and carrying rescued children back to camp.; **capability:** inventory-ownership
- **what:** Four locked child caves: defeat guards, obtain key, open cave, carry child home and apply rescue credit.; **capability:** mission-puzzle-graphs
- **what:** Place forest resources/caves and unlock accessible content with fire upgrades.; **capability:** procedural-level-assembly
- **what:** Store Diamonds, classes and badges separately from run state.; **capability:** persistent-state

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Health and hunger; Day/night counter and current day; Campfire fuel and level; Tool/weapon hotbar, ammo and sack capacity; Crafting bench recipes and resource requirements; Map/compass and rescue board/markers; Teammate death/revive status; Lobby class selection, Diamonds and badges; Death/revive and run results. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places camp PlayerStarts, fuel/craft Interactables and fire ParticleEffect, cave Doors, rescue and guard TargetPoints, Spawners, navigation bounds, fog and ambience; custom forest assembly adds original resource/cave content. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders.

**multiplayer needs:** Realtime coop movement, AI and combat for standard 5-player runs; authoritative shared inventory, fuel and world time. Event 10-player parties are outside this card.

**ip note:** Avoid the title, signature Deer design, child identities, maps, classes and audio; use original forest threats and rescue characters.

## gsplat fit

**score:** 5

**why:** Captured woodland, camp clearings and ruined cabins naturally deliver the exploration and night-horror atmosphere.

**adaptation:** Use a forest splat as static terrain with resource trees, fire, fog gates, caves and defenses as separate interactable meshes; author navmesh and threat routes.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- Pickup
- Interactable
- Spawner
- TargetPoint
- Door
- NavigationBounds
- HeightFog
- ParticleEffect
- AmbientSound
- characterMovement
- senses
- worldWidget
- audioComponent
- cameraComponent

### missing

- Alternate days/nights, worsen encounters, accelerate displayed days for beds/rescues; full multiplier formula remains unspecified.
- Hunger/starvation, campfire fuel and level-dependent safe/revealed space; bandages/medkits revive teammates.
- Unkillable night Deer responds to light/camp safety; damageable cave guards use separate behavior.
- Consume wood/scrap for tools, beds and defenses; cook raw meat by the fire.
- Resource depletion/collection, equipment and carrying rescued children back to camp.
- Four locked child caves: defeat guards, obtain key, open cave, carry child home and apply rescue credit.
- Place forest resources/caves and unlock accessible content with fire upgrades.
- Store Diamonds, classes and badges separately from run state.

## capabilities missing

- agent-behavior
- inventory-ownership
- mission-puzzle-graphs
- mutable-world-collision
- persistent-state
- private-player-state
- procedural-level-assembly
- progression-upgrades
- recipes-crafting
- survival-hazard-systems
- world-calendar-scheduling

**id:** 99-nights-in-the-forest

## aliases

- 99 nights
- 99 nights in forest
- 99 nights in the woods
- 99 noites na floresta
- 99 noches en el bosque
- forest survival with deer

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 192,149 concurrent players (rank 6); 30,271,758,523 lifetime visits (rank 7) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- survival
- crafting
- horror
- coop

### keywords

- campfire
- 99 nights
- forest
- deer
- rescue children
- wood
- crafting
- night raids

