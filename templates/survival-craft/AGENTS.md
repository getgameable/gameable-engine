# Ember Clearing: agent guide

A solo survival crafting scaffold copied from third-person. Game code imports only
`gameable`; page choices stay in src/instance.ts. Keep the host, sandbox, asset and XR plumbing.

## The one rule

Gather by day, craft supplies, build a campfire and walls, and survive the configured
night count (five by default). Death removes half of each stack and rests the hero
until the next day. It does not reset the clearing.

## Engine pieces

| Piece                                                             | What it does here                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------- |
| GameMode phases, rounds; GameState, PlayerState, PlayerController | Day/dusk/night clock, seats and end of run                            |
| inventoryComponent                                                | All resources, tools, food and construction kits                      |
| abilities, defineEffect                                           | Health, hunger, warmth; periodic drain and starvation/freezing damage |
| defineDataTable                                                   | Items, recipes, harvest nodes, night waves and phase look             |
| Interactable, interactable                                        | Resource proximity and E interaction                                  |
| Spawner                                                           | Night-only finite creature waves                                      |
| AIController, moveTo, characterMovement                           | Creature pursuit and wall collision                                   |
| NavigationBounds, NavigationModifier                              | Walkable clearing and blocked wall footprints                         |
| DirectionalLight, HeightFog                                       | Phase light props and fog; page bridges light to host sun             |
| createThirdPersonController                                       | Base movement, character animation and follow camera                  |
| JSON game data + normal actor spawn                               | Portable night/phase, stats, bag, nodes, walls, fuel and creatures    |

New actors exist only for game rules: Camp combines bag/stats/fuel/death state;
Resource adds depletion and respawn to interaction; Bramble adds fire avoidance and
attacks to AI movement; CampWall supplies a placed blocking shape. SurvivalMode is
a derived GameMode, not a replacement clock.

## Files and changes

| File                             | Change here                                                 |
| -------------------------------- | ----------------------------------------------------------- |
| src/game.ts                      | Night target, phase durations, movement rules               |
| src/content.ts                   | Item stacks, recipes, node yields/timers, waves, phase look |
| src/level.json                   | Camp, resources, navigation, spawn and lighting placements  |
| src/actors/                      | New behaviour only; store mutable values in self.state      |
| src/crafting.ts, src/building.ts | Craft validation and two-metre wall sockets                 |
| src/hud.ts, src/page.ts          | Guest HUD model; host stat bars, sun, restart and saving    |
| src/assets.json                  | User hero under char.hero; base has no cast.json            |
| src/save.ts                      | Versioned JSON game-data record and validation              |
| tests/                           | Real guest ticks with mock host                             |

Hot loops reuse scratch objects. Allocate for construction, save records, input actions
and dirty HUD publication only. Reset module state in init; use ctx.rng for future
random content. Use SDK facing helpers. Assets cross the boundary only by id.

## Save and limits

The guest builds a version 1 JSON record in src/persistence.ts and publishes it in
the HUD model. The page keeps it every five seconds and on pagehide under
survival-craft:saveVersion:1. On Play, a fresh game applies validated game data:
normal actor construction recreates walls, physics, navigation and creatures; SDK
attributes/inventory and GameMode phase APIs rebuild the rest. Corrupt/old records
start fresh. No engine snapshot is saved or restored. Storage can be denied. New
run clears the slot and reloads. Effect pulse and AI path timers restart; the HUD
record can lag gameplay by one second. Saves are browser-local and versioned, with
no migration support; clear New run after changing content or rules.
The guest DirectionalLight is a placeholder in this engine: page.ts adjusts the
host-owned light from phase HUD data. HeightFog uses the normal vfx composer.
No capture, workers, farming, technology tree, networked co-op or infinite terrain.

## Starting play

The packaged host uses onStart/startGame. Capture avoids pointer lock. All survival
rules wait for ctx.started, and the derived mode gates its first round on it.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
