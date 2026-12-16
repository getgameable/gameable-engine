# Survival horror starter

A complete first-person escape loop derived from FPS: no weapon, ammo or shooting.
Explore a dark interior, collect three keys / notes, open the exit and cross its threshold.
One stalker patrols four points and hunts by a sight cone with occlusion and sprint noise.
It follows your last known position for six seconds. Touching it ends the run.

## Run and verify

```sh
npm install
npm run dev
npm test
npm run build
```

Click to begin through `startGame` / `onStart`; capture and playtest use the same contract.
Pointer lock is optional and capture skips it. Direct and compiled guests share the rules.

## Controls

| Action     | Keyboard / mouse | Gamepad     | Touch       |
| ---------- | ---------------- | ----------- | ----------- |
| Walk       | WASD             | Left stick  | Left thumb  |
| Look       | Mouse            | Right stick | Right thumb |
| Sprint     | Shift            | LB          | SPRINT      |
| Flashlight | F                | Y           | LIGHT       |
| Exit door  | E                | A           | USE         |

Stamina drains only while moving and sprinting. At exhaustion sprint stays locked until
full recovery, after a one-second delay. Release sprint and walk quietly to recover.
The flashlight drains one battery unit per second while on; battery pickups restore 40,
capped at 100. Empty batteries switch the beam off; press LIGHT after collecting a refill.

## Files and changes

- `src/game.ts`: walk/sprint speed, battery drain, action bindings and start/reset.
- `src/level.json`: room blocks, pickups, exit, NavigationBounds and patrol TargetPoints.
- `src/actors/Survivor.ts`: reusable SDK stamina component tuning.
- `src/actors/Stalker.ts`: premade CharacterActor, AIController and senses; last-known hunt.
- `src/actors/Supplies.ts`: premade Pickup with key / battery rewards.
- `src/actors/InteriorWall.ts`: premade mesh cubes scaled to fixed colliders; existing assets only.
- `src/systems/survival.ts`: first-person movement, flashlight and exit rules.
- `src/hud.ts`: battery/stamina meters, item count, prompts and controls.
- `src/main.ts`: runHost configuration.
- `src/instance.ts`: very dark ambient lighting and page choices.
- `src/hostAssets.ts`: manifest and packaged URLs.
- `src/xr.ts`: optional headset / room views.
- `src/assets.json`: manifest ids; replace `char.enemy` with the person's exported character
  exactly as in the FPS base. The first-person player remains an invisible capsule.
- `tests/game.test.ts`: real guest rules driven headlessly through input.

The huntTarget marker stores the last observed position; AI follows that marker without
cancelling and restarting its move each frame.

Keep navigation modifiers aligned with wall blocks when changing the interior. The exit
uses the premade HingedDoor interaction and lock/unlock API. Add content by composing
premade actors; do not recreate doors, navigation, perception or stamina in game systems.

Everything under `src/` except host page modules runs in the deterministic guest. Import
only `gameable` in game logic. Use string asset ids, SDK facing helpers and preallocated
scratch objects. Reset mutable module state in init. Never edit installed engine packages.

## Limits

Single player, authored block interior, one stalker; no locker hiding, procedural generation
or combat. The supplied character manifest is the same replaceable cast asset as FPS.
Custom host page required; generic player parity is not promised. No new binary assets.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices in `src/instance.ts` (a `GameInstance` subclass), and keep asset configuration
in `src/hostAssets.ts` and `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
