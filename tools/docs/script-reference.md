A game default-exports `defineGame({...})` from `src/game.ts`, with `settings.json`.
Start from `top-down` or `blank`. QuickJS has no DOM, fetch, Node or three.js.

Import gameplay from `gameable`; low-level keys/wire from `gameable/sdk/keycodes`
or `gameable/sdk/wire`. `import settings from '../settings.json'` is the only
relative import allowed outside `src/`. Host modules (`gameable/host`, `/core`,
`/input`, `/audio`, `/physics`, `/net`, `/presentation`) stay out of the guest.
No `gameable/sdk`, `@gameable/*`, external packages, URLs, absolute/dynamic
imports, require, import.meta or triple-slash directives.

Only `src/**/*.ts` (24 files, 96 KiB each, 256 KiB total) and `settings.json`
(64 KiB object) are caller-editable. Assets and build configuration belong to
the chosen template. Asset references in game code are string manifest IDs,
never paths or URLs. `top-down` and `blank` supply CC0 unlit GLTF unit shapes:

- Cubes: `cube` (mint), `cube-mint`, `cube-pink`, `cube-white`, `cube-dark`, `cube-muted`.
- Spheres (diameter 1): `sphere-mint`, `sphere-pink`, `sphere-white`, `sphere-dark`, `sphere-muted`.

Mint heroes, pink enemies, white bullets, muted floors follow STYLE.md.
Collider `dims` ignore `scale`; `body.fit` fits the drawn model.
Prefab has no tint/material field; settings do not repaint GLTFs.
Unknown IDs fail the boot check; use the template manifest.

Ship a `src/*.gametest.ts` that reaches the goal state; publish refuses failing tests.

## Lifecycle and state

`defineGame(spec: GameSpec): GameDefinition` freezes the optional fields.
`init(ctx)` runs after asset resolution, solo player and spawns. In rooms,
the authority spawns/removes players on join/leave; do not spawn them in init.
Tick order: input/events/joins, host transforms, built-in look and velocity,
systems, update, built-in camera, output. `update` is fixed-step.
No fixedUpdate/start/render/ctx.scene hook. Omit `player.camera` for custom cameras.

A `System` is `(ctx: GameContext) => void`, or `{on:'authority'|'client'|'both',run}`.
Solo runs every side. Multiplayer defaults plain systems to authority; update
runs on every role. Guard shared update with `ctx.net.isAuthority`.
Authority systems use each player's input/camera/HUD; `ctx.input` is local input.
Client presentation uses explicitly sided systems.

Use `ctx.rng`, seeded in init, never module-level randomness (Wizer freezes it).
No per-tick arrays, objects, closures, string building or new typed arrays:
preallocate scratch vectors, options, HUD models and pools. Read pooled input
results immediately; the next call overwrites them. Changing HUD models may
allocate internally when serialized; avoid needless changes.
`ctx` itself is reused: do not retain it; read frame/dt inside each call.
Custom state outside ECS needs `snapshot()` and `restore(state)` to survive
save/restore; the short examples focus on gameplay and do not implement saved
custom scores/pools. No wall clock or Math.random for simulation.

## Starting play

Page titles register Play with `onStart` from `gameable/host`; buttons call
`startGame({ reason: 'player' })`, never a separate gameplay start. Sandbox and
playtest use `window.__gameable.startGame()` with `capture`/`playtest` reason.
Callbacks read `reason`: capture skips pointer lock; audio stays optional.
Guest latches use `ctx.started` or `ctx.events`'s `start` event (`val: { reason }`).
Do not import page helpers into the guest.

## Facades reachable through ctx

`Entity`, `AssetId`, `SoundId` and body handles are numbers; entity 0 means none.
`Vec3 = {x:number,y:number,z:number}`; `Quat = {x,y,z,w}` numbers, unit xyzw.
World axes are Y up; forward is -Z. Time and speeds use seconds and metres.
`ctx.prefab` does not exist: import `prefab` from `gameable` at module scope.

Input (`ctx.input`, and `p.input` for a PlayerHandle):

- `defineGame.actions` maps names to button `{keys?: string[], gamepad?: number[],
touch?: 'tap'|'hold'|'doubleTap'|'button:<label>', devices?: ('keyboard'|'gamepad'|'touch')[]}`
  or axis `{axis2:[negX,posX,negY,posY], stick?:'left'|'right', gamepadAxes?:[x,y]}`.
  `action(name)` returns pooled `{down,pressed,released}`; `axis2(name)` merges
  keys, touch stick and physical pad. `button:<label>` creates a touch button.
  `gameable check` requires each button's device coverage unless restricted.

- `isDown(key: KeyName): boolean`, `pressed(key): boolean`, `released(key): boolean`.
  Names include `'W'`, `'KeyW'`, `'Space'`, `'ArrowLeft'`, `'Shift'`, `'Tap'`.
- `axis2(negX: KeyName, posX: KeyName, negY: KeyName, posY: KeyName,
stick?: 'left'|'right'|'none'): Axis2` (default left), pooled `{x,y}` in -1..1.
  WASD: `axis2('A','D','S','W')`; y positive means forward; map to negative Z.
  WASD movement is unit-clamped with a radial 0.15 stick deadzone.
- `mouseDown(button: number): boolean`, `mousePressed(button): boolean`,
  `mouseReleased(button): boolean`. Buttons are masks: left 1, right 2, middle 4
  (`MOUSE_BUTTONS.LEFT/RIGHT/MIDDLE/BACK/FORWARD` = 1/2/4/8/16).
- `mouse: MouseState` has numeric `x,y,dx,dy,wheel,buttons,pressed,released`,
  and boolean `locked`. x/y are canvas pixel coordinates; dx/dy are per-frame.
- `mods: InputMods` has booleans shift,ctrl,alt,meta,capsLock,numLock;
  `focused: boolean`; `control: Readonly<NonNullable<InputState['control']>>`
  has yaw,pitch,moveX,moveY,spawn numbers.
- `gamepad(index: number): {index:number,connected:boolean,buttons:number,
pressed:number,released:number,axes:ArrayLike<number>} | null`.
- `touch.active: boolean`; `touch.stick(side:'left'|'right'): Axis2` pooled;
  `touch.pinch: number` scale (1 neutral); `touch.turn: number` radians.

Physics (all body commands take ENTITY ids, not RigidBody.handle):

- `isGrounded(entity:number): boolean` reads the last host step's support state.
- `moveCharacter(entity:number,vx:number,vy:number,vz:number,jump?:boolean,
crouch?:boolean,maxSlopeDeg?:number): void` (defaults false,false,45).
  Requires `kind:'character'`; on Jolt, positive Y while grounded launches
  a jump; the host integrates vertical gravity in the air.
- `setVelocity(entity:number,x:number,y:number,z:number,ax?:number,ay?:number,az?:number): void`.
- `applyImpulse(entity:number,x:number,y:number,z:number,atX?:number,atY?:number,atZ?:number): void`.
- `teleport(entity:number,x:number,y:number,z:number): void` clears velocity.
- `setEnabled(entity:number,enabled:boolean): void` changes broad-phase membership.
- `raycast(origin:Vec3,direction:Vec3,maxDistance:number,mask?:CollisionLayers,
ignoreEntity?:number): RayHit|null` (direction need not be normalized).
- `raycastBatch(rays:readonly {origin:Vec3,direction:Vec3,maxDistance:number,
filter:QueryFilter}[]): readonly (RayHit|undefined|null)[]`.
- `overlapSphere(center:Vec3,radius:number,maxResults?:number,
mask?:CollisionLayers,ignoreEntity?:number): readonly OverlapHit[]` (default cap 16).
  Queries synchronously cross to the host and may allocate results; prefer
  batching and infrequent queries. No generic physics world/step/body object.
- RayHit has body,entity,distance,point:Vec3,normal:Vec3; OverlapHit has
  body,entity,point:Vec3,depth:number. QueryFilter has layers:CollisionLayers,
  excludeBody?:number,excludeEntity?:number,solidOnly:boolean.

Camera (`ctx.camera` or `p.camera`):

- `set(position:Vec3,rotation:Quat,fovYDeg?:number): void` (60), detaches from entity.
- `firstPerson(entity:number,options?:{eyeHeight?:number,fovYDeg?:number}):void`.
- `follow(entity:number,options?:{distance?:number,height?:number,fovYDeg?:number,
yaw?:number,pitch?:number}):void` (4,1.6,60, accumulated look angles).
- `look: {yaw:number,pitch:number,sensitivity:number}` live mutable state.
- `state: CameraState` live mutable record: mode:'first-person'|'third-person'|
  'free'|'fixed', projection:'perspective'|'orthographic', position:Vec3,
  rotation:Quat,target?:Vec3,fovYDeg:number,near:number,far:number,follow?:number,
  armLength:number,offset:Vec3. Orthographic span is host-defined; the examples
  use a perspective overhead camera and an explicit ray/plane mapping.
- `quatFromYawPitch(out:Quat,yaw:number,pitch:number):void` is a root SDK export.

HUD (`ctx.hud` or `p.hud`): `set(model:Record<string,unknown>):boolean` returns
whether it changed; `clear():void`; `invalidate():void`. This sends a JSON
model, not HTML. The generic player displays `text:Record<string,string|number>`,
`bars:Record<string,{value:number,max:number}>`, `crosshair:boolean` and
`message:string`. Put scores inside text; arbitrary top-level fields are ignored.
Keep nested plain objects stable and mutate scalar values; arrays compare by identity.

Audio: `play(asset:string|number,options?:PlayOptions):SoundId`;
`stop(sound:SoundId,fadeMs?:number):void`; `listener(position:Vec3,rotation:Quat):void`.
PlayOptions: entity?:number,pitch?:number,volume?:number,looping?:boolean,
bus?:'master'|'music'|'sfx'|'voice'|'ui'. String assets are manifest IDs.

RNG: `seed(value:number):void`, `uint32():number`, `float():number` in [0,1),
`int(n:number):number` in [0,n), `range(min:number,max:number):number`,
`pick<T>(items:ArrayLike<T>):T|undefined`, `save(out?:RngState):RngState`,
`load(state:RngState):void`. RngState is four numbers s0,s1,s2,s3.

`contacts: readonly Contact[]` describes the previous physics step. A Contact
has a,b body IDs; entityA,entityB entity IDs; phase:'begin'|'stay'|'end';
point,normal:Vec3; impulse:number. Enable body.flags.reportContacts to receive
contacts. `events: readonly GameEvent[]` is a discriminated `{tag,val}` union;
check tag before reading val. Includes asset-loaded, character-ready,
sound-ended, anim-event, conversation-event, cutscene-event, world-event, resized, motion-event
and net events.

`rules: Readonly<Record<string,unknown>>` is your declaration's rules verbatim;
narrow unknown values or use your imported typed settings directly.
`config: GameConfig` has seed:number|bigint,fixedHz:number,viewportWidth:number,
viewportHeight:number,devMode:boolean,options?:string (JSON).

Splat characters (`ctx.character`), requiring a character asset/feature:

- `setState(entity:number,state:string,vx:number,vy:number,vz:number,grounded?:boolean):void`.
- `setClipWeights(entity:number,clips:readonly string[],weights:readonly number[]|Float32Array,timeScale?:number):void`.
- `setExpression(entity:number,space:'arkit52'|'gnm'|'gnm68',weights:readonly number[]|Float32Array):void` (52/387/68 values).
- `lookAt(entity:number,target:Vec3|null,weight?:number):void`;
  `say(entity:number,text:string,voice?:string|number,visemes?:string):void`.
- `hit(entity:number,blow:{at:Vec3,direction?:Vec3,strength:'small'|'big'|'shot'|'big-shot'|number}):void`; `recover(entity:number):void`.
- `motion(entity:number,options?:{on?:boolean,set?:string,carry?:boolean,
responsiveness?:number,naturalness?:number,stop?:'gradual'|'hard'}):void`.
- `walkTo(entity:number,target:Vec3,how?:{facing?:number,pace?:number,
arrive?:'easy'|'quick',stop?:'gradual'|'hard',start?:'moving'}):void`;
  `face(entity:number,facing:number,arrive?:'easy'|'quick'):void`; `stopWalk(entity:number):void`.
- `do(entity:number,action:string,object?:Readonly<ActionObject>,plain?:boolean):void`;
  `cancelAction(entity:number):void`; `bundleOf(entity:number):number`.
  ActionObject = {id:number,position:Vec3,yaw:number,height:number,width:number,depth:number}.

## ECS and spawning

`prefab(spec:PrefabSpec):PrefabDef` is pure and safe at module scope.
`ctx.spawn(def,position:Vec3,rotation?:Quat):number` creates the entity and body;
`ctx.despawn(entity:number):void` removes both. Root `spawn`/`despawn` are
identical facades. Never use `removeEntity` alone for an entity with a host body.
`ctx.assetId(name:string):number` resolves/caches a manifest id.

Each prefab adds Transform; asset adds Renderable; body adds RigidBody and
Velocity; character adds Character; health adds Health. Extra tags/components
are objects passed in `components`. Built-ins are SoA typed arrays:

- Transform: x,y,z,qx,qy,qz,qw,sx,sy,sz (Float32Array).
- Velocity: x,y,z,ax,ay,az (Float32Array).
- Health: current,max (Float32Array).
- RigidBody: handle (Uint32Array), kind,shape,groundState,dirty (Uint8Array).
- Renderable: asset,flags (Uint32Array),dirty (Uint8Array).
- Character: bundle (Uint32Array),dirty (Uint8Array).
- Player,Enemy,Pickup are empty tag objects.

Write `Transform.x[e]`, never `Transform[e].x`. For body-less entities call
`markMoved(e, flags?:number):void` after transform edits (default TRANSFORM_ALL).
For bodies issue physics commands; the next host step overwrites their transforms.
WorldSpec.gravity applies to Velocity entities without RigidBody; physics.gravity
controls bodies. Don't add Velocity to a manually integrated projectile too.
`addEntity(world)`, `addComponent(world,e,component)`, `hasComponent(world,e,component)`,
`removeComponent(world,e,component)`, `query(world,[Component,...])` are exported
by `gameable`. Query terms support And/Or/Not. Avoid querying/iterators every
frame: keep fixed entity ID pools when possible, as in these examples.
Custom component arrays must cover world.maxEntities. Built-in component arrays
are configured by the runtime: do not construct a second world in game code.

BodyKind = 'fixed'|'kinematic'|'dynamic'|'character'. ShapeKind = 'box'|'sphere'|
'capsule'|'cylinder'|'plane'|'convex-hull'|'mesh'|'height-field'; the last three
need host collider data, not arbitrary game-supplied geometry.
CollisionLayers is sparse boolean flags: defaultLayer,staticGeometry,player,
enemy,projectile,pickup,trigger,character,debris,water,user0..user5.
BodyFlags is sparse booleans reportContacts,sensor,noSleep,lockRotation,ccd,debugDraw,queryOnly,physicsOnly.
Use 'fixed', not 'static'. Box dims are HALF extents, not full visual dimensions.

## Solo, rooms and settings.json

For solo set `features:{}`, `maxPlayers:1`, `sendHz:20`. For a four-seat room:
`features:{multiplayer:{maxPlayers:4,sendHz:20}}`, `maxPlayers:4`, `sendHz:20`.
Use those same features and world objects in defineGame. Merely setting
maxPlayers does not enable multiplayer. `multiplayer:true` defaults to 8 seats
and 20 Hz; options also allow `predict?:boolean`. `features.characters` is
boolean or `{motion?: false | CharactersOptions['motion']}` for splat motion;
plain GLTF cubes need no character feature.

Required host settings fields: features (object), world (object), physics
(object), maxPlayers (1..4097 integer), sendHz (1..60). Use schemaVersion:1.
With schemaVersion:1, seat count and sendHz MUST match features.multiplayer;
solo sendHz is 20. If world.gravity is set, physics.gravity must match
(number maps to [0,g,0]); maxEntities sizes the ECS (default 4096).
If defineGame includes `player`, settings must include `player` too: use `{}`
even when your player only has prefab/spawn and a custom camera. These
`player` settings are camera options only and must match your
PlayerSpec camera,eyeHeight,distance,height,sensitivity; prefab/spawn stay in TS.
The host settings schema is closed: do not invent gameplay fields like
`settings.speed` or `settings.gameplay.speed`. Keep arbitrary tuning in TS
constants/rules; existing gameplay,scene,ui fields have engine-owned schemas.
These examples use only the minimal settings fields and the template cube.

`ctx.players: Players` is a ReadonlyMap<number,PlayerHandle>, plus
`host:number|undefined` and stable `list:readonly PlayerHandle[]` in ID order.
Walk list by index in systems. `ctx.player` is the solo declarative entity or 0;
`ctx.playerEntity(id:number):number` resolves a room seat (0 if absent).
`ctx.localPlayer:PlayerHandle|null` is the client seat, null on authority/solo.
PlayerHandle public gameplay members: id:number,name:string,connected:boolean,
entity:number,isHost:boolean,data:unknown,savedAt:number|null,joinedAt:number|null,
seq:number,spawn:number,present:boolean; input,camera,hud facades;
`possess(entity:number):void`, `resetView():void`. IDs are seat IDs, not entities.

NetFacade: role:'solo'|'authority'|'client',isAuthority:boolean,soloRoom:boolean,
localPlayer:number,predicts:boolean,stats:{dropped:number,received:number,unsent:number};
`send(name:string,payload:unknown,options?:{to?:number,reliable?:boolean}):void`;
`send<T>(message:MessageDef<T>,payload:T,options?):void`;
`messages<T>(message:MessageDef<T>|string):readonly NetMessage<T>[]`;
`setPhase(word:string):void`; `local(fn:()=>void):void` for local-only commands.
NetMessage<T> = {readonly player:number,readonly payload:T}.
Use `defineMessage<T>(name:string, check:(payload:unknown)=>payload is T,
options?:{maxBytes?:number}):MessageDef<T>` for validated messages; send
payloads ≤2048 bytes. Authority send without `to` broadcasts; client sends up.
Messages arrive during a tick, not through an async subscription.

DataFacade: game:unknown; `save(player:number,doc:unknown):void`,
`saveGame(doc:unknown):void`, `exchange(a:number,b:number,give:TransferDoc,
take:TransferDoc):number`, `results():readonly {id:number,ok:boolean,reason:string}[]`.
Authority persists JSON documents; client writes do nothing. TransferDoc is
`Record<string,unknown>` (a plain JSON document). Saved player documents
are on PlayerHandle.data. Do not write tokens, URLs or host services in rules/data.

## Common mistakes

- `Type 'GameContext' is not assignable to type 'never'` says you passed ctx to
  a function whose parameter type is never, often a wrongly inferred helper
  or conditional type. GameContext is not empty or unavailable. Import
  `type GameContext`, type helpers as `(ctx:GameContext)=>void`, and pass plain
  System functions to `systems`. Write `update(ctx) { ... }` directly to get
  contextual typing. Do not probe types by assigning ctx to deliberately invalid
  objects, and do not cast ctx to never/any to silence the error.
- `defineGame` takes one GameSpec object; there is no callback-form factory.
  Do not give a system `(world,dt)` parameters: it receives ctx only.
- ctx has spawn/despawn, not prefab/query/Transform/scene. Import prefab,
  query and Transform from gameable and use ctx.world where an ECS world is needed.
- `ctx.input.axis2` takes FOUR key names, not a vector/action name.
  `mousePressed(1)` is a button mask, not a callback or DOM PointerEvent.
- A prefab uses `{body:{shape:'box',dims:[...],kind:'dynamic'}}`, not
  collider/rigidbody/position fields. Spawn position is `{x,y,z}`; declarative
  player.spawn and spawns[].position use arrays. Health starts with a number.
- Room simulation reads `p.input` and `p.entity`; ctx.player is not a room player.
  A bare function runs on authority in multiplayer, not independently per client.
- The API scanner can report `Ambiguous slash expression` for multiple
  divisions on one line. Split the expressions across statements or compute
  a reciprocal once and multiply, as in the pointer example.
- Settings disagreement causes build/boot validation errors even if tsc passes.
  Copy a matching complete pair below. Keep file paths and assets template-owned.
- A successful headless boot checks guest liveness for 120 ticks. It does not
  prove graphics, pointer alignment, game balance, or four-client synchronization;
  test those interactively too.
- For performance, measure the compiled wasm guest for at least 600 ticks,
  recording median, p95 and max tick time. Measure loading, init and the first
  tick separately: the first tick also carries init's spawn commands. At 60 Hz,
  16.7 ms is the entire frame budget, shared with host physics and rendering,
  not a guest-only allowance. A "stalled" animation-frame or heartbeat warning
  measures wall-clock gaps, not guest tick cost; profile the host and renderer
  too before simplifying gameplay to address it.
