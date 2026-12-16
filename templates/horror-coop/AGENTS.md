# Night Ledger: agent guide

## What this is

A first-person salvage contract, copied from the FPS host page. One human and
two AI companions enter an original sorting facility, avoid the Listener and
return salvage to the entry bay over three days. Quotas are cumulative: 80,
180, then 300. Only the last day's quota decides the contract; death or missing
the extraction bay at timeout loses immediately.

## The one rule

Compose engine pieces. Change this game's source, never engine packages. Keep
guest rules deterministic and browser work in the host.

## Engine pieces

| Piece                           | What it does here                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GameMode / GameState            | Expedition derives the mode for briefing, timed expedition, extraction and three rounds; hooks settle quota. |
| PlayerController / PlayerState  | Framework logs in and possesses the local seat, with respawn disabled. Future rooms replace bot roles here.  |
| AIController / NavigationBounds | Possess the Listener and companions; moveTo follows the navigation grid.                                     |
| senses / reportNoise            | Threat sight, sprint and dropped-item hearing with a ten-metre radius.                                       |
| inventoryComponent              | Cargo actor and Salvager bags own item stacks. No parallel inventory ledger.                                 |
| abilities / defineEffect        | Battery, fear and moveSpeed attributes; excess weight applies a speed multiplier.                            |
| defineDataTable                 | Values, weights, quotas, monster stats and the switch-to-door mission edge.                                  |
| Pickup                          | Salvage derives its collection, cooldown and visual lifecycle; a custom reward writes an actor bag.          |
| Door / SlidingDoor / Lever      | Entry door and signal-locked archive. Mission table selects the required switch.                             |
| Interactable                    | Locker derives interaction to toggle concealment and break chase.                                            |
| characterBody                   | Cast-backed companion and threat pawns; FPS player retains its base capsule.                                 |
| SpotLight (cameraAttached)      | Guest-owned camera flashlight follows battery and F toggle.                                                  |
| stamina / staminaOf             | Player Cargo actor owns sprint energy, delayed recovery and exhaustion lock.                                 |
| WorldText / MeshActor           | Room signs, partitions and collision.                                                                        |

New actors are narrow compositions: Cargo attaches a bag and attributes to the
raw FPS player; Salvager adds those components to a cast character; Listener
adds perception callbacks; Salvage connects Pickup rewards to actor bags;
Locker toggles concealment. The premade TargetPoint stores the last heard
location. The
Expedition mode adds quota settlement without replacing the phase machine.

`src/flashlight.ts` keeps the guest camera light and battery rules together.

## Files and changes

| File                         | Change here                                       |
| ---------------------------- | ------------------------------------------------- |
| src/game.ts                  | Input, movement, start/restart and system order   |
| src/content.ts               | Items, quotas, threat tuning and puzzle edge      |
| src/level.json               | Rooms, switches, doors, loot and patrol targets   |
| src/cast.json                | Teammate and monster manifest character ids       |
| src/cargo.ts / src/actors.ts | Bags, attributes and custom actor hooks           |
| src/crew.ts / src/mode.ts    | AI decisions and phase settlement                 |
| src/flashlight.ts            | Guest camera light and battery                    |
| src/hud.ts / src/pageHud.ts  | Guest data and host overlay/fear vignette         |
| src/main.ts                  | Packaged runHost call; choices in src/instance.ts |

## Limits and checks

Solo-first, not networked co-op. No voice, revival, hauling physics, hotel
generator, evidence instruments, private ghost identity or camera recording.
The cast defaults to the base's sample asset, never a specific named character.
Runs reset on restart and are not saved between visits. Never restore gameplay
through engine snapshots. Add versioned game-data records if persistence is
introduced later. The host start contract accepts player, capture and playtest;
only player start requests pointer lock.

Run `npm test` for the headless tests and `npm run build` to compile the guest and the page.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
