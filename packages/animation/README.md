# gameable/animation

## What

The animation stack, as four layers evaluated in order: a body base layer (an
`AnimationMixer` driven by a blueprint graph, by explicit clip weights, or by a
speed-matched locomotion blend), an additive/gesture layer, a face layer in
ARKit-52 or the bundle's expression space, and procedural blink, head aim and
gaze. Plus the pure clip utilities the offline tools share: track pruning,
additive animation baking, and locomotion retargeting.

`update(dt)` allocates nothing. Every buffer, map and scratch quaternion is
created once in `createAnimator`, the graph's indices are memoised on the
graph's identity, and the head aim parks itself when there is nothing to look
at. Time comes from `dt`, not from the wall clock.

## When to use

You are animating a character or a skinned placeholder, or retargeting
locomotion clips onto the canonical armature.

## Install

```sh
npm install gameable
```

Inside this repository the package is a workspace member and needs no install.

## Minimal example

```ts
import { createAnimator, validateCharacterState } from 'gameable/animation';

const animator = createAnimator({
  root: rigRoot, // the skinned rig root
  expressionSpace: { kind: 'arkit52', dim: 52 },
  locomotion: locomotionIndex, // parsed locomotion.json
});

animator.addClip('idle', idleClip);
animator.addClip('walk', walkClip);
animator.addFaceClip('smile', smileClipJson);

// Each frame, from the guest's frame output:
animator.setState(validateCharacterState(frame.character));
animator.update(dt, { camera });

character.setBodyPose(animator.bodyPose);
character.setExpression(animator.expression);
character.setJointOverrides(animator.jointOverrides);
```

## API

- `createAnimator({ root, clock?, expressionSpace, locomotion?, headAim?, blink?, random? })`
  → `Animator`.
- `Animator`: `addClip(name, clip, { additive?, loop? })`, `addFaceClip(name, { fps, frames })`,
  `setGraph(graph)`, `setLocomotion(index)`, `setState(state)`, `update(dt, { camera?, lookAt? })`,
  `dispose()`.
- Outputs, all reused in place: `bodyPose.bones` (per-bone `xyzw` in skeleton
  order), `bodyPose.rootPos`, `expression`, `jointOverrides`, `gaze`
  (`[pitchL, yawL, pitchR, yawR]`), `boneNames`.
- Sub-runtimes, usable on their own: `createGestureChannel`, `createFaceClipPlayer`,
  `createBlinkRuntime`, `createMovementComponent`.
- State: `CharacterState { clips?, expression?, lookAt?, velocity, grounded }`,
  `validateCharacterState`, `planarSpeed`.
- Locomotion: `LocomotionIndex`, `sortLocomotionClips`, `blendLocomotion`,
  `writeLocomotionWeights`, `advanceLocomotionPhase`, `createLocomotionPhase`,
  `timeScaleFor`, `validateLocomotionIndex`.
- A locomotion set's names: `LOCOMOTION_CLIP_NAMES` (walk, jog, run, sprint, the side
  steps, the turns, a start, a stop, a jump); the bridge loads a set by URL.
- Graph: `evaluateBody`, `createGraphRuntime`, `applyWeights`, `evaluateRule`,
  `createSMHandler`.
- Clips: `pruneBodyClipTracks`, `bakeAdditive`, `buildRestPose`,
  `buildBoneParents`, `buildBodyMotionClip`, `computeRootDelta`.
- Retargeting: `mapTrackName`, `rebindQuaternionTrack`, `scalePositionTrack`,
  `hipHeightRatio`, `boneMapFromJson`; the offline driver is
  `tools/retarget_locomotion.mjs`.

Offline locomotion helpers are independent of the generation service:
`selectGaitCycle` searches an explicit frame window for a low-error loop and
matches duration to target speed and hip scale. `rebindQuaternionTrack` transforms
local rotations through source/target rest frames. `closeQuaternionLoop` and
`closePositionLoop` distribute seam corrections over a bounded tail.
`stationaryRootTrack` removes horizontal root travel, corrects FK foot heights to
a contact plane, and optionally preserves source running flight. Inputs are
validated; use these at asset preparation time, never inside a frame loop.
Keep prompts, bone maps, take selection, checksums and art-direction adjustments
in the consuming project. These helpers do not contact Kimodo or write asset files.

- `createSeatedPose({ root, joints? })` — a character sat on something that moves
  (a vehicle's seat, grips and foot rests, given each frame as places in the world):
  the hips on the seat, each hand held to its grip and each foot to its rest by a
  two-joint solve, the back leaning forward just as far as the hands need, the head
  looking where the seat goes, the body leaning a little into a turn. Worked out from
  the skeleton alone (`SEATED` holds the shares and angles), for the skeletons the
  engine knows (`seatedJointsFor`: `AOSRIG_SEATED_JOINTS`, `SOMA_SEATED_JOINTS`,
  `GNM_SEATED_JOINTS`). `apply(spots, dt)` after the animator, `restore()` before it
  next runs; `lean` and `miss` (how far each hand and foot is from its spot) say how
  it went. The character bridge's `seat` runs it.

## Gotchas

- Explicit clip weights (`state.clips`) fade: a change of the set takes
  `fade` seconds (0.4 by default; `animator.fadeSeconds` later; `fade: false`
  snaps), old clips out as new ones in, summing to 1 throughout. The first
  set, and a set after everything faded out, apply at once. A once-only clip
  re-requested restarts once it has faded out; sooner, send `time: 0`.
- The locomotion blend fills the weight the explicit clips leave, so it is
  back once they are taken away or end.
- The walk blend reads a locomotion GROUP (the gaits by speed with the standing clip),
  never every clip tagged locomotion; the bracket's two clips share ONE phase
  (`advanceLocomotionPhase`), their mixer rate at 0, a `'loop'` reported as it comes round.
- `state.clips[i].speed` is the clip's rate (`set-clip-weights`' `time-scale`).
- `animator.onClipEnd` reports `'ended'` (a once-only clip finished) and
  `'loop'` (a looping one came round), from inside `update`.
- Face clips are ARKit-52 weights; the bundle's expression space may be GNM. The
  map is a bundle field, not a code constant, so `expressionSpace.kind` other
  than `arkit52` must carry a `map(arkit, out)` — `createAnimator` throws
  otherwise.
- `state.expression` is read as ARKit-52 when it is 52 long and as the bundle's
  own space otherwise. Both blink: native input adds only the mapped blink
  minus mapped rest.
- Make a seated pose while the bones stand at rest (before the animator has moved
  them): it reads the lengths, the palms and the soles then. It writes over the bones
  the animation posed, so `restore()` must run before the animator's next `update`.
- `bodyPose` is the FINAL pose and already has the procedural joint overrides
  folded in. `jointOverrides` exposes the same rotations separately, for rig
  backends that take them as their own input — apply one or the other, never
  both.
- `jointOverrides` entries are PARENT-LOCAL deltas that pre-multiply the bone's
  animated rotation, not absolute orientations.
- Head aim clamps yaw relative to the BODY, not to world +Z, so a walking
  character's head cannot twist past its neck limit.
- **A graph handed to `setGraph` is immutable.** Its indices and rule graphs
  are memoised on the identity of the authored objects, so editing a node
  array in place is not re-read: build a new graph object and call `setGraph`
  again (free; the caches are `WeakMap`s).
- The gesture layer is one slot. Register a gesture clip with
  `{ additive: true }` or the base layer's weight pass zeroes it every frame.
- The gesture channel writes an action's blend mode, loop style and clamp flag
  once, when the gesture reaches it; only the weight is written per frame.
- `bones.root` must name a bone this rig has; otherwise one warning at
  construction and `bodyPose.rootPos` stays at zero.
- `gesture.setExclusiveOverride(true)` while a full-body override owns the
  skeleton. Starting a gesture underneath one leaves it primed to pop back in
  for the tail of its fade-out when the override releases.
- Every runtime takes an injected `now()`; never mix it with `Date.now()`.
  The animator's default clock is its own accumulated `dt`, so gestures, face
  clips and blink pause with the engine, slow with `timeScale` and replay
  identically; `clock: defaultClock` is for an animator outside the loop. A
  sub-runtime made on its own (`createBlinkRuntime()`) defaults to wall clock.
- `MoveCompletedEvent` is pooled per movement component. Read it inside the
  sink; copy anything you need to keep.
- Locomotion clips are CC0 and retargeted offline; no Mixamo content
  (`assets/mixamo_to_mh.json` is named for the naming convention only).
  The fight pack is Mixamo's: [THIRD_PARTY_NOTICES.md](../../THIRD_PARTY_NOTICES.md).
- `spine_02`, `spine_04` and `neck_02` have no source in a three-joint spine and
  stay at their rest rotation after a retarget. That is deliberate.
