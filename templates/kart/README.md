# Mint Circuit

## What

An original ground kart race against five AI drivers: three laps around a
mint-edged circuit, charged drift boosts, boost pads and position-weighted gadgets.
The race host's published-character picker drives your own cast member.

## When to use

Start here for solo kart racing with a vehicle chase camera. Customize the
circuit and tables before adding courses or a cup. This is a ground vehicle
starting point; transformations, boats and aircraft need other movement pieces.

## Install

```sh
npm create gameable my-kart -- --template kart
cd my-kart
npm install
npm run dev
```

The workspace dependencies, Vite configuration and guest builder keep the race
base's shape. Development uses the direct guest; `npm run build` builds wasm.

## Minimal example

Select a published character (or pass `?look=`), then press **Play Mint Circuit**.
W/S accelerates/reverses, A/D steers, Control brakes, Space handbrakes/drifts,
and E uses the one held item. A fresh W press during the last 0.35 seconds of
the three-second countdown grants a start boost. Holding W early gives none.

Hold Space while turning at speed on supported wheels. Charge for 0.6, 1.4 or
2.4 seconds; release for 0.6, 1.2 or 2 seconds of thrust. Mint pads also boost.
The dark infield lowers grip and off-road terrain slows the kart. Pink boxes
respawn after six seconds and do not replace a held item. Surge boosts, Bolt
fires straight ahead and Slick drops a temporary low-grip patch behind you.

Cross each gate in its forward direction. The position list updates live;
finishing requires all four gates in order for each of three laps. After every
kart finishes, or the 180-second race limit expires, results show finish places
and unfinished drivers. Finishers park clear of the gates; a bot whose bounded
stuck recovery aborts is rescued at its last gate and resumes the racing line. Press R to reset the grid and start another countdown.

## API

| File                                                               | Change it for                                                           |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| `src/game.ts`                                                      | Definition and system order.                                            |
| `src/content.ts`                                                   | Class speed, acceleration, handling, weight; drift tiers; item weights. |
| `src/level.json`                                                   | Physical floor, lap gates, racing line, infield volume and boxes.       |
| `src/cast.json`, `src/assets.json`                                 | Cast names, manifest ids and published sources.                         |
| `src/grid.ts`, `src/mode.ts`                                       | Starting grid, AI skill variation and framework hooks.                  |
| `src/driving.ts`, `src/items.ts`                                   | Drift, boost, wrong-way and item policy.                                |
| `src/hud.ts`, `src/pageHud.ts`                                     | Guest model and host presentation.                                      |
| `src/main.ts`, `src/instance.ts`, `src/scenery.ts`, `src/seats.ts` | runHost choices and track art.                                          |

See `GUIDE.md` and the engine-pieces table in `AGENTS.md` before extending it.

## Gotchas

Solo only. AI uses the same vehicle forces as the player; there is no bespoke
position integrator or client prediction. Driver visuals use the engine's procedural seated pose, fitted to the cast
member's own skeleton with kart seat, hand grips and foot rests.
Published characters need network access. A standings list replaces a minimap.
No coins, cups, battle mode, tricks, transformations or persistence are included.
Restart uses normal GameMode/grid logic and never restores engine snapshots.

Headless rule tests inject body/vehicle readback to test the guest boundary.
The separate headless Jolt integration test verifies autonomous AI laps with
real vehicle forces. Browser WebGPU/wasm visual verification is still required
before publishing a game built from the kit.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
