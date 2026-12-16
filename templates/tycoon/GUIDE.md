# The tycoon template: the guide for the agent

Read the engine kit guide first; this page says what this template carries. The README says how to run it.

## When a brief routes here

Solo persistent production: a workshop, garden, farm or small business built on fixed pads.
The demo is original Mintworks Workshop. Broader family cards need the extra mechanics listed in template.json.

## What it carries ready-made

Four pads and three catalog producers, coin-stack purchases, capped output stores, collection,
collector and guard purchases, output/cycle/price curves, rebirth and an AI rival.
The one rule is earn → buy → place on a pad → upgrade → earn faster.
A versioned JSON game-data record survives reload in this browser; offline payout is capped to one hour.
Fresh level loading creates pad actors and physics, then game logic applies saved placements, coins and
rebirth income. Corrupt or old records start fresh; engine snapshots are never used for saves.
There is no final victory or bankruptcy: a rebirth ends a run and starts the next with a permanent bonus.

## What a game customises

| File                                   | Change here                                                       |
| -------------------------------------- | ----------------------------------------------------------------- |
| `src/content.ts`                       | Starting coins, catalog, cycles, curves, capacity, rival schedule |
| `src/level.json`                       | Pad positions and default purchases, rival start and nav bounds   |
| `src/game.ts`                          | Movement, camera and system order                                 |
| `src/economy.ts`, `src/simulation.ts`  | Transactions and production/rival rules                           |
| `src/assets.json`                      | User character manifest entries, using the base host loader       |
| `src/pageHud.ts`, `index.html`         | Cards, store bars and action buttons                              |
| `src/gameSave.ts`, `src/saveRecord.ts` | Game-data record construction, validation and startup application |
| `src/persistence.ts`                   | Browser save key and saveVersion                                  |

Add catalog rows rather than prices in systems. Keep fixed pads until the brief explicitly asks for another
placement model. Producers stop storing at 200 units; collectors sweep on each completed cycle.
Offline payout uses the nominal income rate and pays directly to coins, without store caps or theft.
The coin stack holds at most 65,535 coins; excess offline income is discarded.

## In a headset and in a room

The base's over-shoulder and table views are retained. Change src/xr.ts for the view options.

## What is not here

Online raids, genetics, seasons, quests, customer checkout and free placement. Room plumbing is retained,
but the game is deliberately solo and has no multiplayer feature declaration.

## Starting play

The base page registers onStart and invokes startGame; production and purchasing wait for ctx.started.
Capture skips pointer lock. Audio remains optional. WASD walks, E buys/collects/upgrades at a pad,
U upgrades, C buys a collector, G buys a guard and B rebirths. The page offers the same actions as buttons.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
