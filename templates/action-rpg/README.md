# Ember Court — action RPG template

A solo arena RPG with the user's cast, three-hit melee combos, mana skills,
potions, nine equipment slots, weighted loot, token purchases and item upgrades.
Every fifth wave is a boss; death ends the run and Again restarts at wave one.

```sh
npm install
npm run dev
```

Choose with arrows and Enter. WASD moves, Shift runs, Space jumps, J attacks,
K casts and H drinks. Between waves, buy/equip/upgrade in the shop and press
Enter to continue. Slot buttons select the active weapon, skill or potion.

## The one rule

Edit content in `src/content.ts` and movement tuning in `src/game.ts`. Every hit
uses one SDK effect and the base physics hit hook. See [GUIDE.md](GUIDE.md) for
rules and [AGENTS.md](AGENTS.md) for the engine pieces and file table.

## What is here

| Files                                         | Purpose                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------- |
| `index.html`, `src/main.ts`                   | Packaged host call; see src/instance.ts for loading, room, cast and XR |
| `src/cast.json`                               | User cast; missing packages fall back to the sample                    |
| `src/game.ts`, `src/level.json`               | Guest entry and placements                                             |
| `src/content.ts`, `src/equipment.ts`          | Data tables and SDK inventory                                          |
| `src/stats.ts`, `src/combat.ts`, `src/run.ts` | Effects, abilities and waves                                           |
| `src/persistence.ts`, `src/rpg-*.ts`          | Local progress, bridge, HUD and shop                                   |
| `tests/`                                      | Headless gameplay tests using the action harness                       |

## Change something

Replace cast packages through `src/cast.json`, keeping assets as manifest ids.
Tune rows for prices, loot and wave composition. Replace `src/room.ts` for an
original arena while retaining physics and host plumbing.

## Gotchas

Saves are local browser progress snapshots at saveVersion 1; incompatible versions
start fresh. The arena is endless, with no open-world quest or duel simulation.
The base's touch, optional audio, capture start and headset/phone views remain.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
