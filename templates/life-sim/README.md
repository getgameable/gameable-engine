# Little moments

## What

A third-person life simulation in a small village: seven days, three moments a
day, two actions per moment, four neighbours and choices that shape a week.
The hero and neighbours come from `src/cast.json` and manifest character ids.

## When to use

Start here for cozy town life, moods, needs, routines, relationships and character
choices. The camera, navigation, conversation choices, activities, HUD, local
save and end-of-week summary are ready. Add content to make the village yours.

## Install

From the engine repository run `npm ci --ignore-scripts=false` once, then:

```sh
cd templates/life-sim
npm run dev
```

## Minimal example

Press Play. Walk with WASD or the touch sticks. E or tap interacts with a nearby
person or place. Pick a conversation reply with 1–3 or its button. Work earns
four coins, food fills hunger, the bench restores mood/energy and sleep advances
to the next moment. Moving stands up. The final evening ends the week; R or the
ending button starts a new one.

The one rule: **edit data before adding systems**. Set `days` and
`actionsPerMoment` in `src/game.ts`, place activities in `src/level.json` and edit
the tables in `src/content.ts` and the neighbour JSON files.

## API

| File                                                | Purpose                                          |
| --------------------------------------------------- | ------------------------------------------------ |
| `src/game.ts`                                       | Definition, movement rules and calendar settings |
| `src/cast.json`, `src/assets.json`                  | User character slots and manifest assets         |
| `src/level.json`                                    | Village placements and activity ids              |
| `src/content.ts`, `src/dialogue.ts`, neighbour JSON | All authored content tables                      |
| `src/calendar.ts`, `src/state.ts`                   | GameMode hooks and PlayerState components        |
| `src/choices.ts`, `src/conversation.ts`             | Resolve activities and replies                   |
| `src/hud.ts`, `src/systems/life.ts`                 | Retained UI and input                            |
| `src/main.ts`, `src/pageLife.ts`, `src/save.ts`     | runHost configuration, seated pose and storage   |
| `tests/`                                            | Real guest-loop and routing coverage             |

`AGENTS.md` explains the engine pieces. `GUIDE.md` tells a game builder what to
customise. All script actions use public `gameable` exports.

## Gotchas

Sleeping skips one moment. Talking costs its action when a reply is selected.
The last action immediately advances, so a last-action sit releases the seat.
Energy zero forces sleep. Relationships can become rival, stranger, acquaintance
or friend; there is an end-of-run summary instead of a death condition.

A single browser localStorage slot contains `saveVersion: 2` JSON game data
under `gameable.life-sim.saveVersion.2`. The game publishes it on choice/phase
changes. It includes day/moment, remaining actions, needs, traits, relationships,
coins, seeded dialogue history, positions and placed activities. On Play, a fresh
guest applies it through GameMode phases, SDK attributes/inventory and normal
actor spawning, including host effects. Engine snapshots are never used. Corrupt,
incompatible or inaccessible storage starts fresh. Clearing storage loses it.
Bump the save version when changing incompatible content. This is solo and has no
house building, aging or cloud sync. Placeholder rigs share one file; replace
cast asset ids with user characters. Seating uses the engine pose if supported.

The base direct/wasm sandbox, room plumbing and headset/tabletop view remain.
Multiplayer needs deliberate adaptation. Production uses `npm run build`;
`npm run build:direct` builds a direct sandbox for debugging.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
