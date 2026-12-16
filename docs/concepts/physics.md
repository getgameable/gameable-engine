# Physics

Physics is Jolt (`jolt-physics` 1.1, wasm) behind an `EngineModule`. It provides
rigid bodies, joints, `CharacterVirtual` controllers, raycasts, shape casts,
overlaps, contact events and a wireframe debug view. Queries are
the only synchronous imports the guest gets; everything that mutates the world is
a command in `frame-output` (`add-body`, `apply-impulse`, `move-character`, ...).
Physics steps inside `fixedUpdate`, so results are deterministic for a given
command stream.

## The shape of a frame

```
fixedUpdate(dt)
  game     (-50) -> guest tick()        game: reads last step's bodies
                 -> apply commands      host: move-character, apply-impulse, ...
  physics  (0)   -> world.step(dt)      host: simulates those commands now
                 -> 'physics:stepped'   host: readBodies(buffer) once, and
                                              the rows go straight onto the
                                              entities they drive
                 -> drainContacts(pool) host: only bodies flagged report-contacts
```

The guest runs **before** the step, so a command it emits is simulated in the
same fixed step — that is one step of input latency removed. The rows it reads
are the previous step's: exactly the state it was reacting to. The host applies
those same rows to the scene itself, which is why a body-driven entity never
appears in `frame-output.transforms`; see
[the wasm boundary](./wasm-boundary.md).

The body buffer is a packed `Float32Array`, stride 15, one row per **enabled
non-static** body, sorted ascending by body id:

| lane  | meaning                                                                        |
| ----- | ------------------------------------------------------------------------------ |
| 0     | body id                                                                        |
| 1–3   | position x, y, z                                                               |
| 4–7   | rotation x, y, z, w                                                            |
| 8–10  | linear velocity                                                                |
| 11–13 | angular velocity                                                               |
| 14    | ground state: 0 unknown/non-character, 1 ground, 2 steep, 3 unsupported, 4 air |

Static bodies are never written — they never move, and the guest already knows
where it put them. Neither is a **sleeping** body re-read: Jolt parks a body
that has settled, and the world replays the last row it read for it, which is
one wasm crossing instead of fifteen. Any setter (`set-body-transform`,
`set-body-velocity`, `apply-impulse`, `set-body-enabled`) drops that mirror, so
a teleported sleeper still reads true.

The buffer is preallocated and reused; `readBodies` returns the row count it
_wanted_, so a guest that outgrows its buffer grows it once and carries on
rather than allocating every frame. `movingBodyCount` is that number _before_
the call, which is how the host sizes its buffer without ever reading twice.

## Contacts are opt-in

A body reports nothing unless it asks to. Two flags, both off by default:

| Flag             | Emits                                                    |
| ---------------- | -------------------------------------------------------- |
| `reportContacts` | `begin` when a pair starts touching, `end` when it stops |
| `reportStay`     | ...and `stay`, every step, for as long as it touches     |

One flagged side of a pair is enough — a projectile that wants to know what it
hit does not need every wall in the level to agree.

The default is off because contacts are not free: a world of resting crates
generates a manifold per touching pair per step whether or not anybody reads
it, and turning one into a record costs wasm crossings. Flag the handful of
bodies whose collisions the game reacts to and the rest cost a single integer
comparison. `stay` is separately opt-in because it is the expensive one: a box
on a floor emits it sixty times a second forever, and `begin`/`end` are enough
to answer "am I touching this".

A step that produces more reportable contacts than `maxContactsPerStep` (256 by
default) drops the surplus and warns once, because growing the pool would mean
allocating inside Jolt's own `Step()`.

## Layers and masks

A body declares what it **is** (`layer`) and what it **collides with** (`mask`),
both as bitsets. Two bodies interact only when `a.mask & b.layer` and
`b.mask & a.layer` are both non-zero, which makes one-way relationships
impossible by construction — a pickup that ignores the player is a pickup the
player also walks through.

Jolt itself wants a symmetric table of _object layers_, so the module mints one
object layer per distinct `(layer, mask, moving)` triple a game actually uses,
lazily, and enables the pairs that the masks imply. Sixty-four slots — thirty-two
static, thirty-two moving — cover any reasonable game; `layers.maxObjectLayers`
raises the ceiling.

## Characters

A `character` body is a Jolt `CharacterVirtual`, not a rigid body: it has no
inertia, does not bounce, and is moved by setting a desired velocity rather than
by forces. It carries an _inner_ kinematic body so that other bodies collide with
it and raycasts hit it, which is why one body id addresses both halves.

`move-character` takes the horizontal components literally. A positive `y` while
grounded is a jump — an edge, consumed once, so one jump command does not
re-launch the character every time it lands. After that gravity integrates until
it lands. The controller sticks to the floor over small drops, walks up stairs,
and refuses slopes steeper than 45° (Jolt's own default is 50°, which lets a
player walk up scenery an artist drew as a wall).

Only contacts below the capsule's lower hemisphere count as ground, so brushing
a pillar is not standing on it.

Disabling a character is the one thing `set-body-enabled` cannot do properly: the
controller owns its inner body and destroys it itself, so the engine stops
stepping and reading a disabled character but leaves that body in the broad
phase. Things still bump into it. Remove it when it has to stop existing.

A spawned character has a body of its own besides the capsule: its parts as
rigid bodies joined by joints, led by the animation and let go by
`hit-character`; see [Characters have physics](../character-physics.md).

## Queries

The SDK's `physics` facade offers `raycast`, `raycastBatch`, `overlapSphere`,
`sphereCast`, `boxCast`, `capsuleCast`, `shapeCast`, `overlapBox`,
`overlapCapsule`, `overlapShape` and `jointValue`. These are blocking host calls
inside `tick`, each a canonical-ABI round trip. Prefer `raycastBatch` for many
rays: stride 7 in and stride 9 out, in a single crossing.

Mesh colliders respect triangle winding — Jolt ignores back faces — so a collider
baked with the wrong winding is invisible to hitscan weapons while still stopping
the player.

## Joints

Create joints through `physics`, using entity ids: `a` must have a body, and
`b = 0` joins it to the world. Anchors and axes are world-space at creation.

| Helper     | When to use it                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| `fixed`    | Weld two bodies into a rigid assembly.                                                                        |
| `point`    | Keep an anchor together while allowing rotation, like a hanging lamp.                                         |
| `hinge`    | Rotate around one axis, like a door or lever; add `minDeg` / `maxDeg` stops.                                  |
| `slider`   | Move along one axis, like a gate or lift; add `min` / `max` travel limits.                                    |
| `distance` | Connect two ends at a length, like a swinging weight; without limits it is a rigid rod at its initial length. |
| `sixDof`   | Choose free, locked or limited motion separately for tx, ty, tz, rx, ry, rz.                                  |

`physics.jointValue(joint)` reads the coordinate synchronously, or returns
`null` when unavailable. Values and motor targets measure how far **a moved
relative to b** (or the world). A slider is positive along **+axis**; a hinge
is positive by the **right-hand rule about +axis**. Distance reads unsigned
current length. Use the readback for puzzle thresholds, without quaternion maths.

SDK joint rotation limits, readback and position targets are **degrees**; angular
velocity targets are degrees per second. Translation and distance use metres,
linear velocity uses metres per second, spring frequency uses Hz and damping
is a ratio. Hinge friction and motor torque use N·m; slider friction and motor
force use N.

`physics.setMotor(joint, { mode, target, maxForce })` supports `off`, `velocity`
and `position`. Omitted or zero `maxForce` selects **100 N (or N·m)**. Give a
heavy lift or drawbridge a larger explicit limit; 100 N cannot lift a 100 kg
platform against gravity. Motors wake the connected bodies.

Connected bodies still collide: keep them apart or use layers whose masks do
not meet. `physics.removeJoint(joint)` removes one joint. Despawning an entity
or removing its body also removes every joint attached to that body.

## Shape casts and overlaps

A ray asks whether a line is clear. A shape cast asks **will this volume fit
along this path?** Use `sphereCast` for thick bullets and a straight throw
segment, `capsuleCast` for character clearance or ground probes, and `boxCast`
for a crate or platform. `shapeCast` also accepts cylinders. A cast returns the
closest hit; `hit.distance` is how far the shape travelled before contact, in
metres. A throw that curves under gravity needs several swept segments.

`overlapSphere`, `overlapBox`, `overlapCapsule` and `overlapShape` find bodies
already inside a volume: pressure plates, nearby pickups or destination checks.
Boxes use half-extents; capsules use radius and cylindrical half-height, in
metres. Query orientations are unit quaternions (`{ x, y, z, w }`). Reuse
shapes, positions and filters in systems, and consume query results before
another query reuses them.

Shape casts and overlaps ignore `solidOnly`, just as raycast does. Select
collision layers and exclude the querying entity explicitly; sensors may
otherwise appear in results. A sweep alone does not prove a destination is
empty: pair a teleport clearance cast with a destination overlap.

## Solver quality

Set `physics.solver` in `settings.json`, or `solver` in the template's
`src/physicsOptions.ts` options: `{ velocitySteps: 4, positionSteps: 1 }`.
Omitted fields keep Jolt's defaults: **10 velocity / 2 position steps**.

Measured **in Node**, with **500 awake boxes**, 10 velocity
steps took **15.2 ms per simulation step**, and 4 took **1.68 ms**. These are
one measurement on one machine, not a throughput guarantee for your game.

Use **4/1** for many loose bodies and busy rooms. Keep **10/2** for stacks and
jointed contraptions; raise the counts for long chains if they stretch or
jitter. Lower counts trade constraint accuracy for speed. Measure your actual
scene, including contacts and queries, before choosing.

## Fit a body to its model

A made model (a house, a door, a rock) should collide as it is drawn. Do not
hand-size a box for it, and do not keep an old placeholder box under it: say
`fit` and the page builds the body from the model's own geometry.

```ts
import { prefab } from 'gameable';

export const House = prefab({
  asset: 'thing.house',
  body: { shape: 'box', kind: 'fixed', fit: true, collision: 'BlockAll' },
});
```

- `shape` says how: `'box'` the model's bounds (on its own origin, so a house
  stands on its base), `'convex-hull'` its hull, `'mesh'` its triangles (fixed
  bodies only, so the hero can walk through an archway).
- `fit: true` uses the prefab's `asset`; `fit: 'thing.house-collision'` uses
  another model, kept for collision.
- The body follows the entity's scale, and is built again when the scale or
  the entity's model (`setAsset`) changes. A model replaced by a better one
  gets a body to match, with no change to the game.
- Until the model has loaded the body is a box of `dims`; a room server, which
  reads no models, keeps that box.
- An actor's `mesh()` takes the same: `mesh('thing.door', { fit: 'box' })`.

## Debug view

`engine.get('physics').debugWireframe(scene)` adds a `LineSegments` drawing each
body's oriented bounds, in the body's own frame: a fitted house is drawn
standing on the ground, where it collides. The page's proxy view draws the
same lines. The line buffer is rebuilt only when the set of bodies changes;
every other frame just rewrites the existing positions.

## See also

- [Collision profiles and mesh fitting](../collision.md)

- [The engine loop](./engine-loop.md)
- [Modules](./modules.md)
- [Add a physics body](../recipes/add-a-physics-body.md)
- [Make a swinging door](../recipes/make-a-swinging-door.md)
- [Build a physics puzzle](../recipes/build-a-physics-puzzle.md)
- [Cast a shape](../recipes/cast-a-shape.md)
- `packages/physics-jolt/README.md` — gameable/physics
