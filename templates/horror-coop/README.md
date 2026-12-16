# Night Ledger

A first-person salvage horror template with two AI teammates. Recover valuables
from a dark sorting facility, open the archive with its breaker, hide from a
listening threat, and sell what you bring back to the entry bay.

```sh
npm install
npm run dev
```

Click to begin. WASD walks, mouse looks, Shift sprints and makes noise, E uses
doors/levers/lockers, F toggles the light, G drops a carried item with noise.
Enter deploys; X extracts within three metres of the entry bay. Enter after
extraction begins the next day. R starts a fresh contract after a win or loss.

## What is here

| File                           | Purpose                                                            |
| ------------------------------ | ------------------------------------------------------------------ |
| index.html                     | FPS host page and brand tokens                                     |
| src/main.ts, src/xr.ts         | Packaged host call and headset support; choices in src/instance.ts |
| src/game.ts                    | Controls and game loop                                             |
| src/level.json                 | Receiving, sorting and archive rooms joined by doors               |
| src/content.ts                 | Items, day quotas, puzzle graph and monster stats                  |
| src/cast.json, src/assets.json | User character roles and manifest asset ids                        |
| src/cargo.ts, src/actors.ts    | Bags, attributes and small actor compositions                      |
| src/mode.ts, src/crew.ts       | Phases, quota settlement, threat and teammates                     |
| src/flashlight.ts              | Guest camera SpotLight and battery rules                           |
| src/hud.ts, src/pageHud.ts     | HUD bridge and fear vignette                                       |
| tests/                         | Real guest-loop and routing tests                                  |
| scripts/build-guest.mjs        | TypeScript to WebAssembly component                                |

## The one rule

Return before departure. The timer expires into extraction, and being outside
the bay loses the contract. Returned player and surviving nearby teammate cargo
is sold once. The cumulative quotas are 80, 180 and 300; the last day decides
win or loss. The facility's salvage is finite across all three days.

Weight over ten halves movement speed. The flashlight drains two battery units
per second and switches off at zero. Darkness raises fear; light reduces it.
Fear deepens the vignette without dealing damage. Sprint and dropped salvage
make ten-metre hearing stimuli. The Listener patrols, pursues visible characters
and kills on contact. A locker breaks chase and freezes the player's movement.
Teammates follow and collect loot they pass, and can be permanently lost for
the run. Keep close when returning: their bags sell only near the bay.

## Change something

Edit rows in src/content.ts, placements in src/level.json and manifest ids in
src/cast.json. Replace assets through src/assets.json; guest code uses ids only.
The flashlight uses the engine camera-attached SpotLight. Sprint tuning lives
in the player row of night.sprint; exhaustion locks sprint until fully recovered.

## The two sandbox modes

`npm run dev` runs the TypeScript guest directly. `npm run build` compiles the
same game to a QuickJS WebAssembly component; `npm run preview` serves it.
`npm run build:direct` builds a direct-mode production page. The FPS host's XR
views and optional pointer lock/audio remain available.

## Tests and limits

The tests drive the actual guest through `gameable/test`; no browser,
renderer or Jolt is required. Physics results are scripted at the guest boundary.
Run them with `npm test`.

One local seat with two bots, no voice or live room synchronization. Ghost
investigation, procedural hotels, physical hauling and video recording require
further game work. No persistent progression: restart clears the run. Do not
save or restore ordinary engine snapshots for placed gameplay; future saves
must use a versioned game-data record applied through normal spawning logic.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
