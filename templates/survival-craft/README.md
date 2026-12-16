# Ember Clearing

## What

A solo forest camp survival template: gather → craft → build → survive the night →
repeat. Five nights by default. Death costs half of every item stack and wakes you
at camp next morning. The base third-person host, assets, sandbox and XR remain.

## When to use

Start a small survival crafting game with hunger, warmth, resource respawn, tools,
food, campfire fuel, walls and night creatures. No branded characters or layouts.

## Install

From an installed engine workspace, run `npm run dev -w @gameable/template-survival-craft`.
In a standalone scaffold, run `npm install`, then `npm run dev`.

## Minimal example

Click the clearing to Play. WASD moves, Shift runs, Space jumps, mouse turns.
E hits the nearest node. Trees give wood, rocks stone, bushes berries.
1 crafts a tool, 2 a meal (at a lit fire), 3 a fire kit, 4 a wall kit.
C builds the fire at camp, F adds wood fuel, Q eats a meal, B places a wall at the
nearest two-metre grid socket. R or New run clears the saved run and restarts.

## API

| File                                 | What to change                                                      |
| ------------------------------------ | ------------------------------------------------------------------- |
| src/game.ts                          | nights (default 5), daySeconds, duskSeconds, nightSeconds, movement |
| src/content.ts                       | Recipes, item stacks, node yields/hit points/respawn, waves         |
| src/level.json                       | Actor placement and navigation bounds                               |
| src/assets.json                      | User hero asset id char.hero (base has no cast.json)                |
| src/crafting.ts, src/building.ts     | Recipe validation and camp grid                                     |
| src/actors/                          | Camp stats/fuel, resource interaction, creature AI, phase hooks     |
| src/hud.ts, src/page.ts, src/save.ts | Inventory/crafting HUD, bars, host light and persistence            |
| tests/                               | Headless real guest loop tests                                      |

See GUIDE.md for agent changes and AGENTS.md for engine pieces and hard rules.

## Gotchas

LocalStorage uses survival-craft:saveVersion:1 for versioned JSON game data:
night/phase countdown, stats, inventory, walls, nodes, creatures and fire fuel.
On Play a fresh game applies it with normal actor spawn, SDK inventory/attributes
and GameMode phase APIs, recreating host physics and navigation. No engine snapshot
is saved or restored. Corrupt/old records start fresh. Effect pulse and AI path
timers restart; HUD data can lag by one second. Saves are browser-local with no
migration support; private storage failures leave the current run playable. Clear New run after editing
the game. Walls occupy fixed sockets four to eight metres from the camp; duplicate
and out-of-range placement is rejected. A lit fire protects a four-metre radius.
Meals need that station. Fuel burns in every phase after Play.

The default arena is the base's placeholder splat; resource primitives mark the
clearing. Replace env.arena for forest artwork. Touch movement and XR plumbing are
retained; craft/build keys currently require a keyboard. Creature capture, automated
workers, multiplayer, farming and open-world streaming are outside this demo.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
