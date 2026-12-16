# The racing kit

What Roadkill Unhinged taught the engine: the pieces a racing game on machines needs that
no script game could reach before, each in the package it belongs to, each named here with what it takes and
what it gives. A game keeps its own numbers, names and markup; the engine keeps the mechanism.

## The rider on a machine (`gameable/host/characters`, `gameable`)

- `createRiderSeat(ride, { seatShift, footRests, knees: 'fit' })` — a seat on a machine's rider spots with the
  hips shifted, the rider's own foot rests and the knees fitted against the machine's side once sat (the
  machine's shape read off its drawn surfaces).
- A script: `things.getOn(thing, entity, { seatShift, footRest, fitKnees })`, `character.seatedMove(entity,
move, { side, target })`, `seatedTarget`, `stopSeatedMove`, `character.eject(entity, { linear, angular,
centre })`. The riding set ships with the engine: `motion: { riding: true }` on the character bridge.

## The driving layer (`gameable/world`)

`MachineDrive<H>` on a machine the world module drives (`drive`, the physics motorcycle): the steer angle
eased by speed on a bicycle's geometry (`STEERING`), a person's turn held as long as it is pressed and grown
while held, the tyres' grip run down past it and the slide when it is gone (`HOLD_TURN`, `playerDriven`,
`edge`), the sideways grip and the carve through a turn (`TURNING`), the launch to the handling's 0 to 20
time, the bars following the turn (`BARS`), a hand back upright at low speed (`UPRIGHT`), a riderless machine
scraping to a stop on its side, and `MachineDrive.keepApart(physics, machines)` (two ridden machines moved
out of each other by their share of the weight). Each step: `readMotion` for all machines, `read`, `probe`,
`drive(world, physics, dt, now)`; `place`, `hop`, `right` and `newMatch` put a machine where the game says.
The handling record is the game's own type (`H`): the engine reads six figures of it (`MachineHandling`).

## The views (`gameable/core`)

- `ChaseCamera(camera)` — three views on springs (standard, close, wide: `VIEWS`, `cycle()`), the eye at the
  rear corner on the outside of the turn and round softly to the other (`CORNER`), the rise and fall after
  the machine, a draw back with speed, the held camera's drift; walls and other machines pull it in at once
  and let it out gently; never inside a loose thing, never straight down, never under the ground; thrown, it
  widens to hold the rider and the machine, then follows the rider low; on foot it sits behind the rider
  looking toward the machine; through a hit the motion is smoothed and capped a frame, a small shake dies in
  under half a second. `follow(machine, rider, probe, dt, high?, head?, onFoot?)` each frame; it reads the
  machine through `ChaseSubject` and the place through `ChaseProbe` (a ray, and whether a point is inside
  something), so it names no physics and no collision layer: the game builds the probe.
- `StartCamera(camera, field, heightAt)` — the sweep over the grid for the countdown: high behind the field,
  down the left, across the front low, round the right, settling behind the player's machine and blending
  into the race's view (`frame(dt, race)`, `end()`, `START_SHOW`).

## The sun's shadows (`gameable/world`)

`SunShadows(sun, { casters?, leaveAlone? })` — one shadow map from the scene's sun kept on the viewed point
in whole texels of the light's frame (`follow(at, direction)`), every mesh of the scene marked once to take
the sun's shadows and cast them unless it is a ground (wide and flat), a mesh drawn unlit relit with the same
picture so the sun reaches it, the large still casters (a hillside, a house) casting only within the map's
reach, the riders' hidden body meshes casting through an unseen copy on the sun's own layer, and a made
place's points reading the map through the splat fork's receiver (`frame(scene, splats, riders)`).
`castingSun(sun)` sets a sun to cast before it joins the scene; `enableShadows(renderer)` turns the maps on.

## The ground cover (`gameable/world`)

- `CellLayer(spec, geometry, material, attributes, name)` — many small things laid on the ground round a point
  as instances of one shape, cell by cell, nearest first, a few cells a frame, a cell always the same
  (`frame(at, lay)`: the game fills each cell's instances by its own rule into `arrays`).
- `GroundMap(options)` — the ground read once from the scene's meshes, metre by metre: a kind the game names
  from each mesh (a higher kind over a lower), the ground's height where cover stands, a road's shoulders told
  apart by a vertex colour, how far each cell is from the nearest route's edge, two noises (`build(scene,
paths)`, `index(x, z)`, `kind`, `height`, `edge`, `noise`, `dry`).
- `bladeShape()` / `bladeMaterial(spec)` — blades of grass bent by their lean and the wind, coloured by kind
  and dryness; `stoneShape(detail)` / `stoneMaterial(spec, paintings)` — stones coloured from the ground's own
  painting under them, none where it is green.

## Crowds and far things (`gameable/world`)

- `Crowds(scene, world, { modelOf, least?, largest?, groups? })` — sixteen or more small things of one model
  drawn as one instanced mesh per part, a copy following a holder that moves, the holder out of the scene.
- `FarThings(scene, world, { far?, large?, every?, angle?, groups?, skip? })` — a far or too-small thing's
  holder taken out of the scene (not only hidden) and brought back as the view nears; a large thing stays.
- Both take groups the game names (a house's inside) drawn only while the game says the group is near, and
  read the world's thing holders by name; `frame(eye, now)` each frame.

## A drop of painted models (`gameable/world`)

What an environment session delivers as a folder of glb files and json: `loadModel(url, textureCap)` (meshopt,
the textures drawn no larger than a cap a side), `blendedByVertexAlpha(root)` (a painted piece that carries
its own fade), `turnPiece(root, box, hinge, degrees)`, `opaqueCells(root)` (the half-metre cells under a
painting where it is opaque), `countTriangles`; `TiledCollision(physics, { tile, perFrame, layer, bodyFrom,
cuts })` cuts shape models into square tiles of one static mesh body each, built a few a frame, the triangles
above a ceiling and inside cut-outs left out (`read(shapes, makeShape)`, `frame()`); `placeCopies(model,
placements, into, options)` (a model copied to each placement with a round static body under it);
`placeInCells(model, placements, into, options)` (placements as one instanced mesh per cell, where the ground
allows, at its height); `rockShapes()` / `rocksMesh(rocks, shapes, paintings, into)` (thousands of rocks as a
few instanced shapes coloured from the ground's painting).

## A drop as a package (`gameable/world`)

A world package's record may carry `grounds` (painted models dropped over the place: each with its position, a
texture cap, a vertex-alpha blend, how it meets the sun's shadows, an optional collision shape with a ceiling and
cut-outs, a footprint, and whether the loose things inside it are left out) and `placements` (lists of placed
models by file: copies with a round body each, or instances laid by cell). The world module loads them with the
drop mechanisms above, each ground's shape cut into tiles as it arrives, and tells `groundsSolid` once every tile
is in; `groundOf(id)` hands a game a loaded model; `placeBy({ ready?, standable?, ground? })` takes the game's
rules for the instanced lists (when they may be laid, where one may stand, the ground's height), and
`placements` counts what was laid and left out. A game's own tool writes the record (Roadkill's
`tools/estate_package.mjs`); the engine knows no estate.

## The world on the authority (`gameable/world/server`)

A room's authority is a headless engine with no three.js, so a world package reaches it through
`openHeadlessWorld({ record, base, file, physics, jolt })`: the place's collision read from its file and cut
into the page's tiles, built round whatever moves and let go behind it (`step(nowMs)` each simulation step,
`createEngineRoomGame`'s `stepWorld`), settled round the spawn before it returns, and a box a loose thing with
the page's body ids; the painted grounds' shapes cut into the page's tiles (a ceiling and the cut-outs kept out), a
round body under each placed model, and each loose thing's own body (its closed shapes, its hull, its mesh, or a box),
fitted to the record's size as the page fits it; and a thing that drives on the physics' own motorcycle or monowheel
with the page's wheel numbers (`rideSpeed` its top speed). The models are read by `readGlbMeshes` with no three (the
nodes' transforms, quantized positions, meshopt buffers through the standalone decoder the caller hands in). The
script's `thing(action, thing, x, y, z)` reaches it through the server adapter's `things` door
(`createEngineRoomGame({ things: opened })`): a push, a move, a reset, and `drive` (x the steering, y the brakes,
z the throttle); `balance(thing, on)` and `speedOf(thing)` are the world's own. A rider's seat is the world's too
(`ride(thing, entity)`, the script's `things.getOn`): after each step the server puts the rider's entity on the
machine's base, turned as the seat is (the page's seated frame), the first step a teleport; entity 0 takes the rider
off, and the rider's own body is the script's to take out meanwhile.

A rider thrown off has its body on the authority too (`gameable/characters/server`): `riderPlanOf(skeleton)` reads an
exported character's `skeleton.json` (every joint's rest place and turn, the floor) into the page's own ragdoll plan
with no three; `createRiderBodies({ physics })` builds the physics' ragdoll from it where the rider's frame is and
lets it go as the page lets a fallen body go (the same `startFall`, `fallTone` and `driveFall` the page's controller
runs: every part moving as the machine moved at that point, the joints' tone fading, the knees folding), lands a blow
on it as the page lands one on a body that is down (`planHit`), says `fell` as the page does, and brings it up where
it lies. `createRiderDoor({ bodies, seats, planOf })` is the server adapter's `riders` door: `eject-character`
takes the rider off its seat where the seat has it, `hit-character` lands on a thrown body, `recover-character`
stands it up (the `anim-event`s `fell` and `recovered` on the clip `ragdoll`); after each step the thrown rider's
entity is on its hips. A move from the seat runs on the authority as the moments the riding set itself states for
each take (`readRidingHeader`, `readRidingTakes`: the strike's second, a throw's let-go, the end, the reach, the
strike's place from the hips), on a clock (`createSeatedMoveTimer`): `started`, `contact` (bent to a target within
the take's reach, `out-of-range` and how far short beyond it), `release`, `done`, `failed` (`replaced`, `cancelled`,
`unseated`, `not-seated`, `unknown-move`), the page's `motion-event`s from the server adapter after each step; the
take itself plays on the page. The root package reaches both servers as `gameable/world/server` and
`gameable/characters/server`.

A room with a made world is `createEngineRoomGame` with the pieces above on it: `createMadeWorldDoors` of
`gameable/net` (server) opens the package on the room's physics before the guest's first step and gives the room its
`stepWorld`, its `things` door and its `riders` door (the thrown bodies' plans from each character's `skeleton.json`,
read through the room's own asset reader by the manifest's character entries). The authority tells the script what
the page's world bridge tells it: `loaded` with the list once, then `moved` and `hit` by the page's own motion
tracker; and every tick the host's body rows put each thing of the list where the physics has it, so a script reads
`things.all[i].position` and `.velocity` live (on a page too). A script's `things.getOn`, `drive`, `character.eject`,
`hit`, `recover` and `seatedMove` all land on the authority.

A machine driven for a game drives as the page's game drives it: the engine's own driving layer (`MachineDrive` of
`gameable/world`, the launch, the grip, the turn, the carve, the lean) runs on the authority once the script has
tuned the machine (`things.tune(thing, { handling })`, the `machine` command: the game's handling numbers, the
surface's grip under it, held upright by its rider, a person's or a bot's, may reverse, a boost or oil or a power
cut with its seconds, a place with its heading), under the `drive` wishes, ridden as a rider sits on it, and no two
ridden machines inside each other (the page's `keepApart`). The layer's physics is `DrivePhysics` (what it reads and
writes of a page's world or the authority's), and `gameable/world/server` carries the layer and its figures (`TURNING`,
`STEERING`, `HOLD_TURN`) for a brain that runs on the script. A machine never tuned drives on the controller alone.
The script's `things.tune` keeps what it gave each thing and sends the whole again on each call, so a call names what
changes; the timed effects and the place happen in the call that gives them.

## The screens (`gameable/presentation`)

- `HomeMenu(pairs, hooks, { screen, stack, ride, storage? })` — a stack of pairs of words taken one by one,
  the word in focus large, Ride lit when every pair is taken; keys, a pad and taps alike; each pair's focus
  kept on the device (`open()`, `state()`, `move`, `accept`, `back`).
- `PanelSelect(riders, hooks, { screen, row, ride, back })` — tall panels across the screen, one rider each,
  the picked one wide; every picture fetched before the first open (`open(id)`, `close()`, `rider`, `pick`).
- `RaceMap(context, size?, pad?)` — routes drawn once as lines on a square canvas fitted to their bounds, a
  mark at the start, the riders as dots over them each frame (`paths(paths, start?)`, `frame(marks)`).
- `Feed(element, keep?, fadeAfter?)` — a match's last lines, newest at the bottom, each fading some seconds
  after its moment (`frame(lines, now)`).

Each sets classes the game's own stylesheet draws; none names a mode, a rider, a machine or an event.

The kit's own screens take a game's drawing in a slot, so a game keeps its markup and words to the pixel while
the kit keeps the model and the rules: `createStartMenu({ drawing })` (the intent chosen may carry the game's
own fields; a join's code is still checked), `createLoadingScreen(mount, drawing)` (told the stage and the
progress), `createRoomsScreen({ drawing })` (told looking, unavailable, empty or the open rooms),
`createControls(..., drawing)` (the ready key and the modal guard stay the kit's) and `createMatchHud({ drawing })`
(told the derived text and the model at each change and the banner's text; the race cues' beat lands on the
element the drawing returns). `createCues` takes a game's own cue type: anything with a sequence number, so a
match's cues reach the page's sound once each, across snapshots. The session loop `runSessions` is generic over
the intent. A page's touch buttons are keys: `bindTouchButtons(service, [{ element, key }])` of `gameable/input`
presses the key each element stands for while a finger holds it (one finger a button, the element's `down` class),
through the service's `press(nameOrCode, down)`.

## Where the rest is

The recipe [Ride a machine](./recipes/ride-a-machine.md) shows the script's door to the seat, the moves from
it and the throw; [Movement for games](./movement-for-games.md) the riding set and the seated takes. Not yet
the engine's: the kit's screens on the presentation package's own start menu, loading screen and rooms screen,
and a room server refereeing a race on machines.
