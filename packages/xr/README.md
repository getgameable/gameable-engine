# gameable/xr

## What

Headsets and phones' camera views, as one engine module any game switches on.
It shows **Enter VR** on a headset and **View in your room** on a phone whose
browser can (and nothing on a laptop), runs the session, lets the headset track
the head, maps the controllers onto the game's existing input (left stick =
W A S D, trigger = click and `Tap`, right stick = a turn in steps), places the
scene on a real floor or table on a phone (a tap puts it there, two fingers
resize and turn it), and shows a small test readout (frames a second, points,
eyes).

The scene never moves. The camera gets a parent, the rig, whose transform maps
real metres to the scene: life-size is a shift and a turn, the tabletop view is
the same rig scaled up so the scene looks small on a table. Four views a game
lists in its setup, the first the default:

- `lifeSize`: the content stands in front of you (a headset), or on the floor
  you tapped (a phone). A character, a visit.
- `tabletop`: the whole scene small on a table ahead. A selector, a room seen
  from above, an arena.
- `overShoulder`: you stand behind your hero's shoulder, on the hero's floor. A
  third-person game.
- `throughEyes`: you stand where your hero stands. A first-person game.

The two following views take `follow`: where the hero's feet are and which way
it faces each frame; the module does the rest by the comfort rules, built in:
no camera motion your head did not make except a gentle catch-up (the view
holds still while the hero stays within 0.35 m and 11 degrees; past that it
glides after it, or snaps in one step when the game asks), a narrowed view (a
soft-edged black tunnel, clear to 30 degrees each way and black from 42) while it moves, turns in 30-degree steps by default with a smooth
turn as an option, and the floor always at your real floor height (you see
from your own height above the hero's floor; nothing moves the view up or
down). The in-headset panel and the page's view button offer only the views
the game lists.

Why the WebGL path: a headset shows a WebXR session through the drawing context
the session was made with, and a WebGPU-made session ships today only in Safari
on Apple's headset. On every Quest and Android phone the engine must be booted
on the WebGL backend from the start (`pickXrBackend`); the characters then draw
through the fallback skin.

Inside a headset the page is unseen, so every control a person needs floats
on the module's panel: the size switch, Leave, and the page's own through
`panel` (the Visit page puts Start talking and the microphone there). A laser
from each controller points, the trigger presses.

The headset-to-desk log (`telemetry`) sends the session's state, the frame
split, the eyes' sizes, the inputs and every press to an address on the page's
own origin every few seconds. The test levers (`levers`) put Detail, Drawing,
Foveation, Points and Sorting buttons on the page and on the panel, the setting
in force on the card; nothing moves until a person presses.

Walking (the left stick, 1.5 m/s, never into the content), turning (the right
stick, 30 degrees a flick), B / Y to leave at once, A / X to hide the panel, a
safety net that leaves by itself when the frames stop coming, a caption by the
content for a talk page, a way back, and a one-button speed test: all the
module's, switched on by options. The panel pages past eight buttons (Leave
on every page); a skin lever's switch that leaves a blank character falls back
to the first preset and logs it. The two new levers read "Speed-up" and "Both
eyes at once" on screen (`shownWord`); their ids and the log keep the presets'
names; "Lighter drawing" (the fill presets) likewise. "Movement updates" (every
frame / 45 a second / 30 a second: `poseRate(hz)`) and "Shared budget" (off /
120,000 / 60,000 points: `poseBudget(points)`) are offered when the page gives
those hooks, and `posesPerSecond` puts the measured posing rate on the card;
"Far characters: full / simple" (`drawShape(mode)`) likewise. The fill preset
"fill for 72" reads "for 72" and the card says it runs as tightest + the 48 px
cap while both eyes at once is on. A speed test's `summary(rows)` is one plain
line under the table. A
detail lever's levels may end in `'automatic'`: the page's governor then picks
the level and `detail.card` says which. A speed-test step whose change waits for
the next entry (both eyes at once or the drawing size asked inside a view entered
without them) is deferred with the rest of its group to the fresh entry; a view
entered with the setting in force runs it now.

`warning()` is the page's plain words for a fault it sees in its characters'
own stats (the draw order's depth bins under 64): a red line on the card and
on the page's readout, read every frame. The card is 0.6 m wide and every
line of it wraps to its width, its height following its lines; its settings
line is refreshed every frame (a measured number on it is live).
Pointing at the panel's handle unfolds it; a squeeze within 0.6 s of that is the
one that opened it, never a press on the button now under the beam. A speed
step's `label` may be a getter: the hall's "level change 128 -> 256: longest
frame N ms" row is worded after its own swap. `note(words)` puts plain words on
the card and the flat page while a page loads something; `desk` watches the desk and says when it stops answering; the log
queues and resends; the right stick turns smoothly by default, in steps by the
`Turning` lever.

## When to use

Any game or template that should also open in a headset or in a room. The
three steps are the same for all of them: ask the browser, pick the backend,
register the module with `createEngine({ xr: true })`. Game logic does not
change; the module only needs to know where the content stands (`content`).

## Install

```sh
npm install gameable
```

Inside this repository the package is a workspace member and needs no install.

## Minimal example

```ts
import { createEngine } from 'gameable/core';
import { input } from 'gameable/input';
import { detectXrSupport, offerXrButton, sessionStorageOrNull, xrBoot } from 'gameable/xr/support';

const canvas = document.querySelector('canvas')!;
// THE GATE (every page the same way): the lighter path only on a headset, after a press, or on a test page.
const boot = xrBoot(await detectXrSupport(), {
  search: location.search,
  storage: sessionStorageOrNull(),
});
const headset = boot.lighter ? (await import('./xr')).createHeadsetPart(boot) : null; // the page's own file: xr({...}) and xrLights
const engine = await createEngine({
  canvas,
  ...(boot.lighter ? { xr: true } : {}),
  renderer: { backend: boot.backend('auto') },
  modules: [input(), ...(headset?.modules ?? [])],
});
if (headset === null) offerXrButton(boot); // the one button on the ordinary page; the press reloads into the lighter path
engine.start();
```

The gate in three lines, for every template: (1) `xrBoot(support, { search, storage })` decides `lighter` (a
headset's browser, a remembered press, `?xrtest=1`) and `offer` (the button to show otherwise); (2) on `lighter`
boot with `xr: true` and `boot.backend()` and load the page's own `src/xr.ts` (the `xr({...})` module and
`xrLights`) by a dynamic import, else boot exactly as before; (3) on the ordinary page `offerXrButton(boot)`: the
press calls `rememberXrEntry` and reloads, the lighter page's part says the button is ready (`service.note`), and on
`end` it calls `forgetXrEntry` and reloads the ordinary page back. A page nobody takes into a view then behaves,
draws, loads and weighs exactly as it did before the headset work.

## API

- `xr(options)` — the module. Options: `views` (per mode, the first the
  default; the panel offers these only), `panel` (the page's in-headset
  buttons, or a function asked at each `refreshPanel()`: a game whose controls
  change with its phase), `content()` (the floor point under the content and
  the yaw it faces; read every frame in a fixed view, so content that moves, a
  hero walking through rooms on a table, stays at its real target), `follow`
  (`{ at(view), turn?(radians) }`: the hero's floor point and facing each
  frame, an optional `offset` where the viewer stands from it in the view's
  frame (metres right, up and back; the shoulder numbers otherwise), and how
  the right stick turns the game's own look: a game that looks with the
  locked mouse passes `(r) => input.look(-r / sensitivity, 0)`, the input
  module's look turn), `comfort` (`turn` `'smooth'` (the default) | `'steps'`,
  `catchUp` `'glide'` | `'snap'`, `narrow`, `deadZone`, `yawDeadZone`),
  `numbers` (`standBack` 2.2 m, `tabletopScale` 0.1, `tableHeight` 0.75 m,
  `shoulder` `{ back: 1.6, right: 0.45 }`, or a function read when a view is
  applied), `arShow` (`'characters'` keeps the flagged characters and the
  lights in a camera view, `'all'` everything, or a function asked when the
  view starts), `buttons` (`false`, or a container and words), `readout`,
  `controls`, `framebufferScale`, `support`, `overlay` (the page element shown
  over a phone's camera view), `watchdog` (the safety net: leaves a view under
  15 frames a second for 6 s, or with no frame for 5 s) and `busy()` (the page
  says it is loading a level or a place: loading is not a stall, the net waits).
- `XrService` (`engine.get('xr')`): `support`, `available`, `presenting`,
  `mode`, `view`, `rig`, `placed`, `stats`, `enter(mode, view?)`, `exit()`,
  `setView(view)` (one the game offers), `offered()`, `nextView()`,
  `refreshPanel()`, `place()`, `on(event, fn)` with events `ready`, `start`,
  `placed`, `end` and `press` (a controller's trigger off the panel, or a
  phone's tap: the pointing ray in scene units, `origin` and `direction`; a
  listener that uses it sets `handled = true` and the module neither clicks
  the canvas nor places the content for that press: this is how a game
  chooses what is pointed at) and `floor` (the walk rule, `src/floor.ts`: once
  the content stands in the room, a tap on the floor that no `press` listener
  took: a phone's tap on the spot the ring shows, a headset's trigger where the
  right controller's ray meets the real floor; `point` and `head` in scene
  units, so a game sends its character walking there to arrive facing the
  person, sets `handled = true` and marks the spot with `mark(point)` until it
  clears it with `mark(null)`; with nobody listening a phone places again as
  before and a headset's trigger stays the click, and no floor ring shows in a
  headset); `tap()` (a phone's tap on the ring's spot as a finger's is taken:
  place, or send; the emulator rig's door), `mark(point | null)`, `turnMode`,
  `levers()`, `setLever()`, `runSpeedTest()`, `log()`, `leftByItself`,
  `panelAngles()`, `togglePanel()`.
- One turning model for every view (the right stick: smooth while held by
  default, 30-degree steps on the Turning lever): in a life-size view the
  viewer turns about their own spot (the real target turns about the head);
  on a table the table turns about itself; in a following view the game's own
  look turns where the game gives `follow.turn`, else the view's facing. The
  walk goes through the real target too, so a content that moves never undoes
  a step or a turn.
- `xrLights(xrModule)` — a second module, registered after the page's own: a
  table view's rig scale compresses view-space light distances, so every point
  and spot light would shine size squared times brighter and reach 1 / size as
  far; it sets each one's intensity and reach for the scale just before the
  frame is drawn and puts them back after (`lightFactorsFor(rigScale)`).
- `detectXrSupport()`, `pickXrBackend(support, preferred?)`, `canEnter(support,
webgpu)`, `deviceKind(userAgent)`, `framebufferScaleFor(userAgent)`: also on
  their own as `gameable/xr/support`, the small part a page loads before it
  knows whether to load the module at all (the visit template imports the
  module only where the browser answers yes).
- `rigFor(content, target)`, `headsetTarget(view)`, `placedTarget(view, hit,
viewer)`, `followRig(floor, facing, head)`, `shoulderPoint(floor, facing)`,
  `applyGesture`, `fingers`, `VIEW_WORDS`: the pure geometry, tested in node.
- `catchUp(state, target, dt, comfort)`, `createFollowState`, `narrowStep`,
  `yawDelta`, `COMFORT_DEFAULTS`: the comfort rules, pure, tested in node;
  `createNarrow`: the tunnel on the camera.
- `stickKeys`, `snapTurn`, `smoothTurn`, `createKeyPresser`, `clickCanvas`:
  controllers onto the page's own events.
- `createReadout`, `readoutWords`, `countPoints`: the test readout.
- `teleportArc(points, origin, direction, floorY)`, `teleportValid(point, floor, clear)`:
  caller-owned ballistic preview and walkable-floor validation (including an authored clearance callback).
- `createGrabTracker()`: exclusive two-hand body ownership and tracked, clamped release velocity.
- `createRoomControls(options)`: connects the arc and grips to tracked controllers and physics hooks;
  `update(dt)`, `desktop(held, origin, direction, dt)`, `cancel()`, `dispose()`. Use `walk: 'none'`
  and `comfort: { turn: 'steps' }` for teleport-only rooms. It cancels on tracking/session loss.
  `XrService.teleportTo(point)` moves feet in a life-size headset view; validate the landing first.
- `createPanel`, `PANEL_BUTTON`: the in-headset panel.
- `createLevers`, `LEVER_WORDS`, `createTelemetry`, `readGpuMs`: the test levers, the log, the card's timer.

## Gotchas

- The page must be secure (HTTPS, or localhost): the browser answers "no
  headset" on a plain HTTP page.
- `createEngine({ xr: true })` is required: it puts the loop on the renderer's
  clock, which a headset takes over. Without it the scene freezes when the
  headset view opens.
- On WebGPU with no `XRGPUBinding` the buttons stay hidden on purpose; boot
  with `pickXrBackend(support)` to get the WebGL path on such a device.
- In a phone's camera view the page's backgrounds must be see-through: the
  module adds `xr-ar` to `<html>`; a page that passes its own `overlay` sets
  `html.xr-ar body { background: transparent }` (and its backdrops).
- The studio characters' layer (`renderer.splatBlend`) steps aside while a
  view is on (the frame is drawn once per eye, straight to the device): the
  characters blend linearly for those frames, a little lighter where points
  overlap.
- Shadows: the fallback skin draws without them, so a camera view shows no
  cast shadow under the character yet.
- In a following view the right stick must turn the GAME's look (`follow.turn`),
  not the rig: the next catch-up would undo a rig turn. Head turns are free and
  do not change the game's look, so walking goes where the hero faces, not
  where the head looks (the usual body-relative walk). A game without a look
  to turn gets the turn added to the view's facing instead.
- A following view on a phone is not placed: the phone is the eyes; `Place
here` stays hidden there.
- Comfort in a following view is the module's for every game (hold, then
  glide; the soft tunnel while moving); a game adds only what is its own (the
  aim, the hero's facing through the eyes: Hollow Reign's `src/xr.ts`).
