# gameable/input

## What

The input `EngineModule`. It collects keyboard, mouse (pointer-lock deltas
included), touch and gamepad into the packed `input-state` block of
`frame-input`, and resolves named actions like `fire` and `move`.

Touch goes into the same block (`src/touch.ts`), so a game binds once: the
first finger is the pointer (`mouse`, left button held), a tap and a click are
both `Tap`, two fingers are the wheel (pinch) and a turn, the thumb sticks a
gamepad in the last slot (`TOUCH_PAD_INDEX`; `lx ly rx ry`, the pinch, the
turn). The gestures are pseudo-keys: `Tap`, `DoubleTap`, `Hold`, `Drag`,
`Pinch`, `StickLeft`, `StickRight`.

The state is exactly the WIT record (`keysDown` / `keysPressed` /
`keysReleased` as `Uint32Array(8)` bitsets, `mods`, `mouse`, `gamepads`,
`focused`), so it crosses the wasm boundary without a translation layer. The
key table (`gameable/sdk/keycodes`, shared with the guest) is **frozen
forever**: recordings and compiled guests encode the indexes, so codes are only
appended. 0..127 are the keyboard, 128.. the appends (the touch gestures first),
248.. the mouse buttons (`Mouse0`..`Mouse4`), so `'LMB'` reads like `'Space'`.

## When to use

Always. Every template registers it. Game code in the guest reads it through
`sdk`'s `input` facade; host-side code reads the service. `createInputCapture`
alone gives the packed state without the engine (a harness, a recorder).

## Install

```sh
npm install gameable
```

Workspace installs already include this package.

## Minimal example

This example configures host `InputService.actions`. Guests declare
`defineGame({ actions })` and read `ctx.input.action('fire')` or
`ctx.input.axis2('move')`; see [Read player input](../../docs/recipes/read-player-input.md).

```ts
import { input } from 'gameable/input';

const module = input({
  pointerLock: true,
  // Thumb sticks on a touch screen: the walk left, the camera right, drawn on the page.
  touch: { sticks: 'both' },
  overlay: true,
  actions: {
    fire: ['LMB', 'GamepadRT', 'Hold'],
    jump: ['Space', 'GamepadA', 'DoubleTap'],
    // The touch pad is a gamepad, so the left thumb drives this too.
    move: { axis2: ['A', 'D', 'S', 'W'], gamepadAxes: [0, 1] },
  },
});

// The engine calls init, then beginFrame once per rendered frame, fixedUpdate
// once per simulation step, and endFrame after rendering.
const { actions, state } = module.init(ctx);

// Resolve the handles once, at startup, never by name in a frame body.
const JUMP = actions.handle('jump');
const MOVE = actions.handle('move');

module.beginFrame();
module.fixedUpdate(1 / 60);

if (actions.pressed(JUMP)) console.log('jump');
const [x, y] = actions.axis2(MOVE);
console.log(x, y, state.mouse.dx, state.mouse.dy);

module.endFrame();
```

## API

- `input(options?): InputModule` — the `EngineModule` factory (`id` `'input'`,
  `order` `-100`; `init` returns the service, `engine.get('input')`).
  `options`: `target`, `actions`, `pointerLock`, `preventDefault`, `gamepads`,
  `gamepadSlots`, `focused`, `onLockDenied`, `touch` (the sticks and the
  thresholds, or `false`), `overlay` (draw the sticks).
- `InputService` — `{ state, actions, requestPointerLock, exitPointerLock,
lockDenied, consume, suspend, resume, suspended }`. `suspend` drops what is
  held, releases pointer lock and lets the DOM events pass by (the browser's
  context menu opens) until `resume`: an editor over the game does this.
- `createTouchLayer(sink, pad, touch, options?)` — the gesture layer the
  capture drives. `state.touch` is its `TouchState`: `fingers`, the pointer
  finger's `x y dx dy`, `tapX tapY`, `pinch` (a scale), `turn` (radians),
  `left` and `right` (`{ active, x, y, originX, originY, touchX, touchY }`).
  `TOUCH_KEYS`, `TOUCH_PAD_INDEX`, `TOUCH_PAD_AXIS_PINCH`, `TOUCH_PAD_AXIS_TURN`.
- `createStickOverlay(options?)` — the rings and knobs (`overlay: true`).
- `createInputCapture(target, options?)` — the DOM layer:
  `{ state, lockDenied, beginFrame, consume, endFrame, requestPointerLock,
exitPointerLock, suspend, resume, suspended, dispose }`: `beginFrame` folds the frame's DOM events,
  `consume` hands one fixed step the edges and deltas accumulated since the
  previous step, `endFrame` clears the published edges.
- `createActionMap(bindings, state?)` — returns
  `{ names, handle, down, pressed, released, axis2, bind }`. `handle(name)`
  mints the small integer the readers also accept. Bindings are `'KeyW'`,
  `'W'`, `'Space'`, `'LMB'`, `'GamepadA'`, `'GamepadRT'`, `'Tap'`, … An axis2
  action is
  `{ axis2: [negX, posX, negY, posY], gamepadAxes?, deadzone?, invertGamepadY? }`.
- `createInputState(slots?)`, `isDown`, `wasPressed`, `wasReleased`,
  `axis2(state, negX, posX, negY, posY, out?)`, `setBit`, `clearEdges`,
  `resetInputState` — the pure state layer.
- `keyIndex(nameOrCode)`, `keyIndex2` (the other half of `'Shift'`),
  `KEY_INDEX`, `KEY_NAMES`, `pointerKeyIndex`, `gamepadButtonIndex`,
  `GAMEPAD_BUTTON_INDEX`, `Mods`, `MouseButtons`.

## Gotchas

- Text fields, selects and contenteditable elements own their keyboard input:
  typing produces no gameplay keys, and focusing a field releases what is held.
- `pressed` and `released` belong to a **fixed step**, not to a rendered frame:
  published by `fixedUpdate` (`capture.consume()`), cleared by `endFrame`, so
  read them from a `fixedUpdate`, never from `update`. A frame with no fixed
  step loses no edge (they wait); a frame with several delivers each edge to
  the first step only, as a 60 Hz display would have. `mouse.dx` / `dy` /
  `wheel` accumulate the same way and are handed over whole, once.
- A press that starts and ends inside one frame still reports both edges, with
  `down` false: test `pressed` for a fire button.
- Host action-map `axis2` returns a **reused** tuple. Guest `ctx.input.axis2`
  returns a pooled `{ x, y }` object; read its numbers immediately.
- Pointer-lock deltas are non-zero only while the lock is held, and
  `requestPointerLock` succeeds only inside a user gesture (`pointerLock: true`
  requests it on `mousedown` for you).
- `wheel` is in lines, not pixels (a pixel-mode event is divided by 100).
- Blur clears everything held.
- Gamepads are polled once a `gamepadconnected` event has fired, which means
  after the player has pressed a button on the pad.
- The last gamepad slot is the touch pad's while touch is on (the default),
  connected only while a finger is down; three real pads fit in front of it.
- A finger's `pointerdown` is `preventDefault`ed and the target gets
  `touch-action: none`; a page that handles fingers itself (three's
  `OrbitControls`) passes `touch: false`.
- A tap is a one-step pulse (`pressed` and `released` together, never `down`);
  a hold, a drag, a pinch and a stick are levels.
- In the guest, `input.axis2('A', 'D', 'S', 'W')` folds the left stick in
  (`'right'` or `'none'` as a fifth argument), a finger drag turns the built-in
  look, and `input.touch` reads the sticks, the pinch and the turn.
- The key table is append-only: a code added in the middle silently
  reinterprets every recording ever made. The keyboard half lives in
  `gameable/sdk/keycodes` (see [ADR 0013](../../adr/0013-single-key-table.md));
  the appends and the pointer block are the host's own.
- The action readers take a name or a handle; `actions.handle('jump')` once,
  kept, makes a read an array index instead of a map lookup.
- `focused` seeds from `document.hasFocus()`; jsdom answers `false`, so a
  headless test that dispatches keys at the window passes `focused: true`.
- A refused pointer lock is reported, not thrown: `capture.lockDenied` goes
  true and `onLockDenied` fires. Show "click to play" then.
- `engine.get('input')` is typed with no cast; the capture and state layers
  stay engine-free for a harness or a recorder.
