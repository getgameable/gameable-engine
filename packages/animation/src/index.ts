/**
 * `gameable/animation` — the layered animator.
 *
 * Body base layer, additive gesture layer, ARKit face layer and the
 * procedurals, plus the pure clip utilities the offline tools share.
 */

/**
 * Package identity marker for `gameable/animation`.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/animation';
 *
 * console.log(PACKAGE); // 'gameable/animation'
 * ```
 */
export const PACKAGE = '@gameable/animation' as const;

/**
 * The layered animator. `createAnimator` binds a skinned rig root to a mixer,
 * a gesture channel, a face blender and the procedurals; `update` advances all
 * four layers and refreshes `bodyPose`, `expression`, `jointOverrides` and
 * `gaze` in place. `update(dt)` also IS the clock: gestures, face clips and
 * blink run off the accumulated `dt` unless `clock` is passed, so pause, slow
 * motion and fixed-`dt` replay all behave.
 *
 * @example
 * ```ts
 * import { createAnimator } from 'gameable/animation';
 *
 * const animator = createAnimator({
 *   root: rigRoot,
 *   expressionSpace: { kind: 'arkit52', dim: 52 },
 * });
 * animator.addClip('idle', idleClip);
 * animator.setState({ velocity: [0, 0, 0], grounded: true, lookAt: null });
 * animator.update(1 / 60, { camera });
 * console.log(animator.bodyPose.bones.length); // boneCount * 4
 * ```
 */
export {
  createAnimator,
  HEAD_AIM_DEFAULTS,
  type AddClipOptions,
  type Animator,
  type AnimatorOptions,
  type AnimatorUpdateContext,
  type BodyPose,
  type ClipEndKind,
  type ClipEndListener,
  type ExpressionSpace,
  type HeadAimConfig,
  type SkeletonNames,
} from './Animator';

/**
 * The mixer's manners: a fade on every change of the explicit clip weights,
 * so a game says `{ wave: 1 }` once and the idle fades out as the wave fades
 * in over `seconds`. The animator owns one (`fade` in its options,
 * `fadeSeconds` afterwards); use it alone to ramp any weight map.
 *
 * @example
 * ```ts
 * import { createWeightFader } from 'gameable/animation';
 *
 * const fader = createWeightFader(0.4);
 * fader.step(new Map([['idle', 1]]), 1 / 60);
 * const mid = fader.step(new Map([['wave', 1]]), 0.2);
 * console.log(mid.get('idle'), mid.get('wave')); // 0.5 0.5
 * ```
 */
export { createWeightFader, DEFAULT_FADE_SECONDS, type WeightFader } from './clips/fadeWeights';

/**
 * The per-frame character state the guest sends, and its validator.
 * `validateCharacterState` throws a `TypeError` naming the first bad field, so
 * a NaN velocity is caught at the boundary instead of turning the skeleton into
 * NaN quaternions ten layers later.
 *
 * @example
 * ```ts
 * import { planarSpeed, validateCharacterState } from 'gameable/animation';
 *
 * const state = validateCharacterState({ velocity: [1, 0, 0], grounded: true });
 * console.log(planarSpeed(state)); // 1
 * ```
 */
export {
  IDLE_CHARACTER_STATE,
  planarSpeed,
  validateCharacterState,
  type CharacterClipRequest,
  type CharacterState,
} from './state/characterState';

/**
 * The speed-matched 1D locomotion blend and the `locomotion.json` index type
 * that `tools/retarget_locomotion.mjs` emits.
 *
 * @example
 * ```ts
 * import { blendLocomotion, createLocomotionBlend, sortLocomotionClips } from 'gameable/animation';
 *
 * const sorted = sortLocomotionClips({
 *   clips: [
 *     { name: 'idle', file: 'idle.glb', loop: true, speed: 0 },
 *     { name: 'walk', file: 'walk.glb', loop: true, speed: 1.4 },
 *   ],
 * });
 * const blend = blendLocomotion(sorted, 0.7, createLocomotionBlend());
 * console.log(blend.a, blend.b, blend.alpha); // 'idle' 'walk' 0.5
 * ```
 */
export {
  advanceLocomotionPhase,
  blendLocomotion,
  createLocomotionBlend,
  createLocomotionPhase,
  readStrides,
  sortLocomotionClips,
  timeScaleFor,
  validateLocomotionIndex,
  writeLocomotionWeights,
  type FootContacts,
  type LocomotionBlend,
  type LocomotionClipMeta,
  type LocomotionIndex,
  type LocomotionPhase,
  type StrideReading,
} from './locomotion';

/**
 * The names of a locomotion set's clips: the forward gaits the walk blend orders by
 * speed (`walk`, `jog`, `run`, `sprint`), the side steps, the turns, a start, a stop and
 * a jump. A set is a `soma-clips` file the character bridge loads for every exported
 * character (`locomotion: { set: <url> }`); its clips come from the supplied animation packs.
 *
 * @example
 * ```ts
 * import { LOCOMOTION_CLIP_NAMES } from 'gameable/animation';
 *
 * console.log(LOCOMOTION_CLIP_NAMES.walk, LOCOMOTION_CLIP_NAMES.turnLeft); // 'walk' 'turn_left'
 * ```
 */
export { LOCOMOTION_CLIP_NAMES } from './locomotionNames';

/**
 * Clip preparation: prune tracks that cannot bind to a rig, bake
 * additive deltas, and build a mixer clip from a generated bone-quaternion
 * payload.
 *
 * @example
 * ```ts
 * import { pruneBodyClipTracks } from 'gameable/animation';
 *
 * const clip = { tracks: [{ name: 'pelvis.scale' }, { name: 'pelvis.quaternion' }] };
 * const report = pruneBodyClipTracks(clip, new Set(['pelvis']));
 * console.log(report.bound); // 1 — pelvis.scale is always stripped
 * ```
 */
export {
  ACTIVE_KEY_THRESHOLD,
  pruneBodyClipTracks,
  type GeneratedMotionMarker,
  type PrunableClip,
  type PrunableTrack,
  type PruneOptions,
  type PruneReport,
} from './clips/pruneBodyClipTracks';

/**
 * Additive animation baking. Prepares deltas once at load time so graph
 * evaluation can blend the baked clips without recomputing them.
 *
 * @example
 * ```ts
 * import { bakeAdditive, buildRestPose } from 'gameable/animation';
 *
 * const restPose = buildRestPose(rigRoot);
 * bakeAdditive(waveClip, { additiveType: 'local', basePoseType: 'ref_pose' }, {
 *   clipsByName: new Map(),
 *   restPose,
 * });
 * ```
 */
export {
  bakeAdditive,
  buildBoneParents,
  buildRestPose,
  resolveAdditiveSettings,
  type AdditiveBakeContext,
  type AdditiveSettings,
  type AdditiveType,
  type BasePoseType,
  type ResolvedAdditiveSettings,
  type RestPose,
  type RestPoseEntry,
} from './clips/additiveBake';

/**
 * Build a mixer clip from a generated per-frame bone-quaternion payload, and
 * compute the world-metre root travel that must be committed when a travelling
 * clip ends.
 *
 * @example
 * ```ts
 * import { computeRootDelta } from 'gameable/animation';
 *
 * console.log(computeRootDelta({ frames: 2, root: [0, 1, 0, 1.5, 1, -2.5] })); // [1.5, -2.5]
 * ```
 */
export {
  buildBodyMotionClip,
  computeRootDelta,
  type BodyMotionTracks,
  type BuildBodyMotionClipOptions,
  type RootMode,
} from './clips/bodyMotionClip';

/**
 * The ARKit-52 channel order, shared by the face clips, the blink overlay and
 * every expression-space map.
 *
 * @example
 * ```ts
 * import { arkitIndex, ARKIT_COUNT } from 'gameable/animation';
 *
 * console.log(ARKIT_COUNT); // 52
 * console.log(arkitIndex('JawOpen')); // 17
 * ```
 */
export {
  ARKIT_COUNT,
  ARKIT_EYE_BLINK_LEFT,
  ARKIT_EYE_BLINK_RIGHT,
  ARKIT_NAMES,
  arkitIndex,
} from './face/arkitNames';

/**
 * The face-clip blender: per-frame ARKit weights, blended and interpolated
 * across the loop boundary.
 *
 * @example
 * ```ts
 * import { createFaceClipPlayer } from 'gameable/animation';
 *
 * const face = createFaceClipPlayer();
 * face.addFaceClip('smile', { fps: 30, frames: [{ blendshapeWeights: new Float32Array(52) }] });
 * console.log(face.hasClip('smile')); // true
 * ```
 */
export {
  createFaceClipPlayer,
  type FaceClipData,
  type FaceClipFrame,
  type FaceClipPlayer,
  type FaceClipPlayerOptions,
} from './face/faceClipPlayer';

/**
 * The one-slot additive gesture channel: fade in, hold, fade out, clear. Blend
 * mode, loop style and clamp flag are written once at the start of a gesture
 * and the blend mode is restored at the end, so a borrowed base clip is not
 * left additive.
 *
 * @example
 * ```ts
 * import { createGestureChannel } from 'gameable/animation';
 *
 * const gesture = createGestureChannel();
 * gesture.play('wave', { durationMs: 1500, peakWeight: 0.7 });
 * console.log(gesture.isActive()); // true
 * ```
 */
export {
  ADDITIVE_BLEND_MODE,
  createGestureChannel,
  LOOP_ONCE,
  type GestureActionLike,
  type GestureChannel,
  type GestureChannelOptions,
  type GestureOptions,
} from './gesture/gestureChannel';

/**
 * The procedural blink channel. One per character — a module singleton made
 * two characters share one blink phase.
 *
 * @example
 * ```ts
 * import { createBlinkRuntime } from 'gameable/animation';
 *
 * const blink = createBlinkRuntime({ random: () => 0 });
 * console.log(blink.config.closeMs); // 80
 * ```
 */
export {
  BLINK_DEFAULTS,
  createBlinkRuntime,
  type BlinkConfig,
  type BlinkRuntime,
  type BlinkRuntimeOptions,
} from './procedural/blinkRuntime';

/**
 * Pure head-aim math: clamp the look yaw RELATIVE to the body, not to world
 * +Z, so a walking character cannot reach body-yaw plus the neck limit.
 *
 * @example
 * ```ts
 * import { clampYawToBody } from 'gameable/animation';
 *
 * const maxYaw = Math.PI / 4;
 * // Body turned 90 degrees to walk, camera still near world +Z.
 * console.log(clampYawToBody(0, Math.PI / 2, maxYaw)); // -0.785… , not 0
 * ```
 */
export {
  approachAngle,
  clampPitch,
  clampYawToBody,
  normalizeAngle,
  pitchTo,
  yawTo,
} from './procedural/headAim';

/**
 * The motion system: a character moved by matching whole takes of a performer (standing,
 * moving off, a gait, a turn, slowing, a stop) instead of by cut loops and a state machine.
 * A set is packed once (`parseMotionSet`), read on a rig (`buildMotionTable`: the root, the
 * feet, the contacts, the features a search compares) and played by a layer
 * (`createMotionLayer`: the search, the inertial blend, the body's travel from the take).
 *
 * @example
 * ```ts
 * import {
 *   buildMotionTable,
 *   createAnimator,
 *   createMotionLayer,
 *   parseMotionSet,
 * } from 'gameable/animation';
 *
 * const table = buildMotionTable(parseMotionSet(json), rigRoot);
 * const motion = createMotionLayer({ root: rigRoot, table });
 * motion.on = true;
 * const animator = createAnimator({
 *   root: rigRoot,
 *   expressionSpace: { kind: 'arkit52', dim: 52 },
 *   motion,
 * });
 * animator.update(1 / 60, { bodyX: 0, bodyZ: 0, bodyYaw: 0 });
 * console.log(motion.debug.take, motion.velocity);
 * ```
 */
export {
  buildMotionTable,
  MOTION_FALLBACK_COST,
  MOTION_FEATURES,
  MOTION_HORIZONS,
  MOTION_STOP_ENTRY,
  MOTION_STOP_RATE_LEAST,
  MOTION_STOP_STYLES,
  MOTION_WEIGHTS,
  motionCost,
  parseMotionSet,
  searchMotion,
  SOMA_MOTION_RIG,
  type MotionData,
  type MotionFootTurns,
  type MotionLegNames,
  type MotionMatch,
  type MotionParseOptions,
  type MotionRigNames,
  type MotionSetSource,
  type MotionSpotTurn,
  type MotionStopStyle,
  type MotionTable,
  type MotionTableFeet,
  type MotionTableOptions,
  type MotionTake,
  type MotionTakeSource,
  type MotionWeights,
} from './motion/motionData';
export {
  createMotionLayer,
  type MotionDebug,
  type MotionFrame,
  type MotionLayer,
  type MotionLayerOptions,
} from './motion/motionLayer';

/**
 * A motion set as one compact binary file (`soma-motion-bin`): the studio's text set
 * (`motion.json`) in about a sixth of the bytes, read without a JSON parse of millions of
 * numbers, its takes written in the order a character needs them (the walk before the
 * rest) so a file still arriving can already be played. `encodeMotionSet` writes one
 * (`tools/pack_motion.mjs` is the command), `decodeMotionSet` reads one back into the shape
 * the text parses to, and `parseMotionBytes` reads a set from a file's bytes in either form.
 *
 * @example
 * ```ts
 * import {
 *   buildMotionTable,
 *   encodeMotionSet,
 *   parseMotionBytes,
 *   parseMotionSet,
 * } from 'gameable/animation';
 *
 * const bytes = encodeMotionSet(JSON.parse(text)); // once, offline
 * const { data, binary } = parseMotionBytes(bytes, parseMotionSet);
 * const table = buildMotionTable(data, rigRoot);
 * console.log(binary, bytes.length, 'bytes for', data.frames / data.fps, 'seconds');
 * ```
 */
export {
  decodeMotionSet,
  encodeMotionSet,
  isMotionBinary,
  MOTION_BINARY_MAGIC,
  MOTION_BINARY_VERSION,
  MOTION_MODULE_ORDER,
  parseMotionBytes,
  readMotionBinaryHeader,
  readMotionSource,
  type MotionBinaryHeader,
  type MotionBinaryIndex,
  type MotionBinaryTake,
  type MotionDecodeOptions,
  type MotionEncodeOptions,
} from './motion/motionBinary';

/**
 * The engine's shared motion set, Everyday: the takes every exported character without a set
 * of its own moves by (standing, walking, running, the stretches between, actions), in the
 * compact form. `EVERYDAY_MOTION_URL` is where the file is, beside this package
 * (`assets/everyday-v1.motion.bin`); the character bridge finds it there with no wiring
 * from a game. A build without the file leaves every character moving as it did before.
 *
 * @example
 * ```ts
 * import { EVERYDAY_MOTION_URL, parseMotionBytes, parseMotionSet } from 'gameable/animation';
 *
 * const response = await fetch(EVERYDAY_MOTION_URL);
 * const { data } = parseMotionBytes(new Uint8Array(await response.arrayBuffer()), parseMotionSet);
 * console.log(data.name, data.modules);
 * ```
 */
export const EVERYDAY_MOTION_URL: string = new URL(
  '../assets/everyday-v1.motion.bin',
  import.meta.url,
).href;

/**
 * The engine's riding set: the performed moves from the seat of a machine (a kick, a punch,
 * a grab and a throw, the reactions to a blow, the holds between them: 42 takes, Roadkill
 * Unhinged's second riding set), in the compact form, beside this package
 * (`assets/riding-v1.motion.bin`). The character bridge reads it when a game says
 * `motion: { riding: true }`; a game with a set of its own names that set's address instead.
 *
 * @example
 * ```ts
 * import { RIDING_MOTION_URL, parseMotionBytes, parseMotionSet } from 'gameable/animation';
 *
 * const response = await fetch(RIDING_MOTION_URL);
 * const { data } = parseMotionBytes(new Uint8Array(await response.arrayBuffer()), parseMotionSet);
 * console.log(data.name, data.modules);
 * ```
 */
export const RIDING_MOTION_URL: string = new URL('../assets/riding-v1.motion.bin', import.meta.url)
  .href;

/**
 * The engine's shared fight set: the captured takes and strike data every fighter plays from,
 * in the compact form. The file is not part of any package: `FIGHT_MOTION_URL` is its address
 * on the engine's site, and the character bridge fetches it once when the first fighter asks,
 * with no wiring from a game. A page can supply its own set or turn fighting off.
 *
 * @example
 * ```ts
 * import { FIGHT_MOTION_URL, parseFightPack, decodeMotionSet } from 'gameable/animation';
 *
 * const response = await fetch(FIGHT_MOTION_URL);
 * const pack = parseFightPack(decodeMotionSet(new Uint8Array(await response.arrayBuffer())));
 * console.log(pack.strikes);
 * ```
 */
export const FIGHT_MOTION_URL: string = 'https://engine.gameable.com/sets/fight-v1.motion.bin';

/**
 * What a motion table reads off a rig, kept as plain numbers: copied while the rig stands at
 * rest (`snapshotMotionRig`), and made into a small rig of those joints alone wherever the
 * table is built (`motionRigFromSnapshot`), so a table can be read after the character is
 * already moving, or on another thread.
 *
 * @example
 * ```ts
 * import { buildMotionTable, motionRigFromSnapshot, snapshotMotionRig } from 'gameable/animation';
 *
 * const atRest = snapshotMotionRig(rigRoot); // at spawn
 * const table = buildMotionTable(data, motionRigFromSnapshot(atRest)); // whenever the set arrives
 * console.log(table.matchableCount);
 * ```
 */
export {
  bindPoseAdjust,
  layPoseAdjust,
  parsePoseAdjust,
  type BoundPoseAdjust,
  type PoseAdjustRecord,
} from './motion/poseAdjust';
export {
  motionRigFromSnapshot,
  snapshotMotionRig,
  type MotionRigJoint,
  type MotionRigSnapshot,
} from './motion/motionRig';

/**
 * A character sent somewhere, for a game that steers it by a script or an AI (a presenter on
 * a stage, a character in a room): go to a spot, arrive facing a way, at a pace (the set's
 * own stroll, normal or brisk), by a time if the walk's speeds allow. A short way is one
 * take played through, stand to stand, its steps lengthened or shortened to land on the
 * spot; a long way is a walk with the takes' own start and stop; a turn on the spot is the
 * set's own turn, scaled to the angle. The game's place for the character (its walker) is
 * carried by the walk while one is under way.
 *
 * @example
 * ```ts
 * import { createDirectedWalk } from 'gameable/animation';
 *
 * const walk = createDirectedWalk({ motion });
 * const walker = { x: 0, z: 0, yaw: 0 };
 * walk.onArrive = (arrival) => console.log('there, within', arrival.error, 'm');
 * const plan = walk.go({ x: 3, z: 2, facing: Math.PI, pace: 'stroll' }, walker);
 * console.log(plan.kind, plan.distance, plan.seconds);
 * // every frame, before the character's animator updates:
 * walk.update(dt, walker);
 * animator.setState({ velocity: [walk.ask[0], 0, walk.ask[1]] });
 * ```
 */
export {
  createDirectedWalk,
  WALK_BODY,
  WALK_FEEL,
  type DirectedWalk,
  type DirectedWalkOptions,
  type WalkArrival,
  type WalkFeel,
  type WalkPace,
  type WalkPlan,
  type WalkRequest,
  type Walker,
} from './motion/directedWalk';

/**
 * The gaits of a motion set: what its takes are doing at every frame (standing, walking,
 * running, read from the feet), where each frame is heading, and the speeds the set covers
 * per gait, from the takes' own measured speeds and cadence (never their names). A request
 * is answered only in the gait that covers its speed: never a run played slowly. A speed no
 * take covers is brought to the nearest one covered below it, and `MotionLayer.pace` says so.
 * A sprint is the one gait a set has to mark: the takes of its `sprint` part
 * (`MOTION_SPRINT_MODULE`) are `GAIT_SPRINT`, with their own band, start and stop; beside
 * them the run's band ends where a run take really goes, and the walk and the run below
 * that are exactly what they are without the part.
 * Every steady stretch of a take is read too (`gaits.stretches`: its own pace and cadence,
 * and the loop a long walk goes round in it), and `motionStrideFor` / `motionRateFor` say
 * how a steady stride meets a speed: by the length of its steps first, its rate last.
 * Every move-off is read as well (`table.starts`, `MOTION_START`: how far each turns the
 * body as it starts, how soon it is moving, by which frame its turn is made), and
 * `motionStartScale` says whether a start serves an angle asked, its own turn made a
 * little smaller or larger; a start its take states as a quick turning start (`turnStart`)
 * also serves an angle up to `MOTION_START_STEER` beyond that.
 *
 * @example
 * ```ts
 * import {
 *   buildMotionTable,
 *   GAIT_STAND,
 *   MOTION_GAIT_NAMES,
 *   MOTION_START,
 *   MOTION_START_STEER,
 *   motionPaceFor,
 *   motionRateFor,
 *   motionStartScale,
 *   motionStrideFor,
 *   parseMotionSet,
 * } from 'gameable/animation';
 *
 * const table = buildMotionTable(parseMotionSet(json), rigRoot);
 * for (const band of table.gaits.bands)
 *   console.log(band.name, band.from, 'to', band.to, 'm/s at', band.cadence, 'steps a minute');
 * const pace = motionPaceFor(table.gaits, 2, GAIT_STAND, { gait: 0, asked: 0, given: 0, limited: false });
 * console.log(MOTION_GAIT_NAMES[pace.gait], pace.given, pace.limited);
 * for (const stretch of table.gaits.stretches)
 *   console.log(stretch.pace, 'm/s,', stretch.cadence, 'steps a minute, a loop of', stretch.seconds, 's');
 * // a steady walking stride asked to go at 85 % of its own pace: its steps 12 % shorter, its rate 4 % slower
 * console.log(motionStrideFor(0.85), motionRateFor(0.85));
 * // the starts that would turn a standing body a quarter turn to its left, and how
 * const starts = table.starts.values;
 * for (let o = 0; o < starts.length; o += MOTION_START.numbers) {
 *   const marked = starts[o + MOTION_START.marked] === 1;
 *   const scale = motionStartScale(
 *     starts[o + MOTION_START.turn],
 *     Math.PI / 2,
 *     marked ? MOTION_START_STEER : 0,
 *   );
 *   if (scale > 0) console.log('first metre after', starts[o + MOTION_START.seconds], 's, its turn made', scale);
 * }
 * ```
 */
export {
  GAIT_RUN,
  GAIT_SPRINT,
  GAIT_STAND,
  GAIT_WALK,
  MOTION_ENTRY_REACH_S,
  MOTION_GAIT_NAMES,
  MOTION_RATE_FASTEST,
  MOTION_RATE_FASTEST_BESIDE_SPRINT,
  MOTION_RATE_FASTEST_FALLBACK_BESIDE_SPRINT,
  MOTION_RATE_NATURAL,
  MOTION_RATE_SLOWEST,
  MOTION_RUN_STRIDE_LONGEST,
  MOTION_RUN_STRIDE_SHORTEST,
  MOTION_SERVES,
  MOTION_SPRINT_MODULE,
  MOTION_START,
  MOTION_START_STEER,
  MOTION_STRIDE_LONGEST,
  MOTION_STRIDE_SHORTEST,
  motionPaceFor,
  motionRateFastest,
  motionRateFor,
  motionStartScale,
  motionStrideFor,
  motionStrideLongest,
  motionStrideShortest,
  readMotionGaits,
  type MotionBand,
  type MotionBodyReading,
  type MotionGaitName,
  type MotionGaits,
  type MotionPace,
  type MotionStand,
  type MotionStarts,
  type MotionStretch,
} from './motion/gait';

/**
 * The feet kept on the ground while a character moves: a foot that is down stays where it
 * landed (a two-joint solve of its leg), each foot stands on the ground under it (slopes,
 * steps), the pelvis gives when a leg cannot reach, and every landing is said. Off until
 * `on` is set.
 *
 * @example
 * ```ts
 * import { createAnimator, createFootPlant } from 'gameable/animation';
 *
 * const footPlant = createFootPlant({
 *   root: rigRoot,
 *   hips: 'Hips',
 *   legs: [
 *     { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
 *     { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
 *   ],
 *   onStep: (leg) => console.log(leg === 0 ? 'left' : 'right', 'foot down'),
 * });
 * footPlant.on = true;
 * const animator = createAnimator({
 *   root: rigRoot,
 *   expressionSpace: { kind: 'arkit52', dim: 52 },
 *   footPlant,
 * });
 * ```
 */
export {
  createFootPlant,
  SOMA_FOOT_PLANT_LEGS,
  type FootGround,
  type FootPlant,
  type FootPlantContext,
  type FootPlantLeg,
  type FootPlantMeasures,
  type FootPlantOptions,
} from './procedural/footPlant';

/**
 * A character sat on something that moves: the hips on a seat, each hand held to a grip
 * and each foot to a rest by a two-joint solve, the back leaning as far as the hands need,
 * the head looking where the seat goes. Worked out from the character's own skeleton; a
 * layer after the animator (`apply`), taken off before it next runs (`restore`).
 *
 * @example
 * ```ts
 * import { createSeatedPose } from 'gameable/animation';
 *
 * const seated = createSeatedPose({ root: rig }); // while the bones stand at rest
 * seated?.apply({ seat, hands: [gripLeft, gripRight], feet: [restLeft, restRight] }, dt);
 * console.log(seated?.lean, seated?.miss); // radians; metres each hand and foot is off its spot
 * ```
 */
export {
  AOSRIG_SEATED_JOINTS,
  createSeatedPose,
  SEATED,
  SEATED_FEEL,
  seatedJointsFor,
  type SeatedAhead,
  SOMA_SEATED_JOINTS,
  GNM_SEATED_JOINTS,
  type SeatedFeel,
  type SeatedHandNames,
  type SeatedJointNames,
  type SeatedBody,
  type SeatedBodyBall,
  type SeatedBodyPart,
  type SeatedKeepOut,
  type SeatedKeepOutField,
  type SeatedKeepOutMap,
  type SeatedKeepOutSides,
  type SeatedLaidPlan,
  type SeatedLimbNames,
  type SeatedOverlay,
  type SeatedPose,
  type SeatedPoseOptions,
  type SeatedSpot,
  type SeatedSpots,
} from './procedural/seated';

/**
 * The reference pose a seated character follows where its seat leaves it free (its hips'
 * turn and tilt on the seat, its chest's turn and side lean, a shoulder forward, each
 * elbow, each wrist, the head, each foot on its rest): a small record of named amounts in
 * degrees, written by a person or read off a frame of a performed take. Never mirrored.
 *
 * @example
 * ```ts
 * import { createSeatedPose, type SeatedReference } from 'gameable/animation';
 *
 * const pose: SeatedReference = { hipsTilt: 3, chestTurn: 6, elbowLeft: 14, headTurn: -8 };
 * createSeatedPose({ root: rig })?.apply({ seat, hands, feet, pose }, dt);
 * ```
 */
export {
  readSeatedReference,
  readSeatedReferenceOfTake,
  SEATED_REFERENCE_KEYS,
  SEATED_REFERENCE_MOST,
  SEATED_REFERENCE_PLACES,
  type SeatedAmount,
  type SeatedReference,
  type SeatedReferenceFrame,
} from './procedural/seatedReference';

/**
 * Several poses of one seated rider on one machine (running straight, in a turn to each
 * side), mixed by the machine's lean; the hips and the head go into a turn first. And the
 * same pose to the other side, as a start for that side's own record.
 *
 * @example
 * ```ts
 * import { createSeatedPose, mirrorSeatedReference, type SeatedPoses } from 'gameable/animation';
 *
 * const left = { hipsSide: 7, chestTilt: 14, headTurn: 20, kneeLeft: [0.42, -0.45, 0.1] as const };
 * const poses: SeatedPoses = { straight: { hipsBack: 6 }, left, right: mirrorSeatedReference(left) };
 * createSeatedPose({ root: rig })?.apply({ seat, hands, feet, poses, feel: {} }, dt);
 * ```
 */
export {
  mirrorSeatedReference,
  mixSeatedPoses,
  mixSeatedReferences,
  SEATED_POSES,
  SEATED_REFERENCE_FIRST,
  type SeatedPoses,
} from './procedural/seatedPoses';

/**
 * The body graph evaluator and the state machine. `evaluateBody` turns a graph
 * into clip weights; `applyWeights` pushes them onto mixer actions.
 *
 * @example
 * ```ts
 * import { createGraphRuntime, evaluateBody } from 'gameable/animation';
 *
 * const rt = createGraphRuntime({ now: () => 0 });
 * const out = evaluateBody(
 *   {
 *     nodes: [
 *       { id: 'final', type: 'finalPose' },
 *       { id: 'c', type: 'playClip', data: { clipName: 'idle', loop: true } },
 *     ],
 *     edges: [{ source: 'c', target: 'final', targetHandle: 'in' }],
 *   },
 *   rt,
 * );
 * console.log(out.weights.get('idle')); // 1
 * ```
 */
export {
  createEvalAccumulator,
  createGraphRuntime,
  evaluateBody,
  type EvalAccumulator,
  type GraphRuntimeOptions,
  type NodeHandlers,
} from './graph/evalBody';

/**
 * Push evaluated clip weights onto mixer actions, stopping everything the base
 * layer is not driving.
 *
 * @example
 * ```ts
 * import { applyWeights } from 'gameable/animation';
 *
 * applyWeights(new Map([['idle', 0.8]]), null, null, actionsByName);
 * ```
 */
export { applyWeights, type LoopConstants, type WeightedActionLike } from './graph/applyWeights';

/**
 * The transition-rule evaluator and the state machine runtime.
 *
 * @example
 * ```ts
 * import { evaluateRule } from 'gameable/animation';
 *
 * const fired = evaluateRule(
 *   {
 *     nodes: [
 *       { id: 'ruleResult', type: 'ruleResult' },
 *       { id: 'v', type: 'varGet', data: { varName: 'ready' } },
 *     ],
 *     edges: [{ source: 'v', target: 'ruleResult', targetHandle: 'in' }],
 *   },
 *   { variables: new Map([['ready', true]]) },
 * );
 * console.log(fired); // true
 * ```
 */
export { evaluateRule, type RuleContext, type RuleGraph } from './graph/rules';

/**
 * The state machine node runtime: entry, rule-guarded transitions, and a 300 ms
 * crossfade.
 *
 * @example
 * ```ts
 * import { createSMState, SM_TRANSITION_MS } from 'gameable/animation';
 *
 * console.log(SM_TRANSITION_MS); // 300
 * console.log(createSMState().currentState); // null
 * ```
 */
export { createSMHandler, createSMState, SM_TRANSITION_MS } from './graph/sm';

/**
 * Graph data shapes and the unknown-safe field readers used to narrow them.
 * Graph JSON is authored content, so nothing in this package casts it — and it
 * is treated as IMMUTABLE once evaluated: `nodeList` and `edgeList` memoise
 * their narrowed arrays on the identity of the `data` object they came from, so
 * the frame path allocates nothing. Swap the whole graph to change it.
 *
 * @example
 * ```ts
 * import { nodeList, numField } from 'gameable/animation';
 *
 * console.log(numField({ alpha: 0.25 }, 'alpha', 0.5)); // 0.25
 * console.log(numField({}, 'alpha', 0.5)); // 0.5
 * const data = { innerNodes: [{ id: 'output', type: 'stateOutput' }] };
 * console.log(nodeList(data, 'innerNodes') === nodeList(data, 'innerNodes')); // true
 * ```
 */
export {
  edgeList,
  isTrue,
  nodeList,
  numField,
  strField,
  strList,
  type BodyGraph,
  type ClipTiming,
  type GraphEdge,
  type GraphNode,
  type GraphNodeData,
  type GraphRuntime,
  type SMState,
  type SMTransition,
  type StickyRandom,
} from './graph/types';

/**
 * Navmesh path following with point and actor targets. three-free, so it
 * unit-tests against a fake transform. The `onMoveCompleted` payload is pooled
 * per component: read it inside the sink, copy what you keep.
 *
 * @example
 * ```ts
 * import { createMovementComponent } from 'gameable/animation';
 *
 * const movement = createMovementComponent({ config: { maxSpeed: 2 } });
 * console.log(movement.status); // 'idle'
 * ```
 */
export {
  createMovementComponent,
  MovementComponent,
  type MoveCompletedEvent,
  type MovementConfig,
  type MovementEventSink,
  type MovementGroupLike,
  type MovementOptions,
  type MovementStatus,
  type MovementTarget,
  type NavMeshLike,
  type Vec3,
} from './movement/movementComponent';

/**
 * The retargeting math shared with `tools/retarget_locomotion.mjs`: bone-name
 * mapping, the rest-frame rotation rebind, and hip-height scaling.
 *
 * @example
 * ```ts
 * import { mapTrackName } from 'gameable/animation';
 *
 * const map = new Map([['mixamorig:Hips', 'pelvis']]);
 * console.log(mapTrackName('mixamorig:Hips.quaternion', map)); // 'pelvis.quaternion'
 * ```
 */
export {
  boneMapFromJson,
  hipHeightRatio,
  IDENTITY_QUAT,
  mapTrackName,
  quatInvert,
  quatMultiply,
  rebindLocalRotation,
  rebindQuaternionTrack,
  scalePositionTrack,
  type BoneNameMap,
  type Quat,
  type RestFrames,
} from './retarget';

/**
 * The single time source. Every runtime in this package takes an injected
 * `now()` rather than mixing `performance.now()` with `Date.now()`. Inside the
 * animator the default is its own accumulated `dt`, not this wall clock; pass
 * `clock: defaultClock` to opt back in.
 *
 * @example
 * ```ts
 * import { defaultClock } from 'gameable/animation';
 *
 * console.log(typeof defaultClock()); // 'number'
 * ```
 */
export { defaultClock, type Clock } from './clock';

/**
 * Prepared service gestures retargeted through both skeletons' rest frames.
 * Only explicitly mapped joints animate; translation never moves interview feet.
 *
 * @example
 * ```ts
 * import { retargetStationaryGesture } from 'gameable/animation';
 * const rest = { names: ['arm'], parents: [-1], rotations: [[0, 0, 0, 1]] };
 * const clip = retargetStationaryGesture('wave', {
 *   fps: 30, frames: 2, bones: { arm: [0, 0, 0, 1, 0, 0, 0, 1] },
 * }, rest, rest, { arm: 'arm' });
 * console.log(clip.tracks.length); // 1
 * ```
 */
export {
  retargetStationaryGesture,
  type PreparedMotion,
  type RestSkeleton,
} from './preparedGesture';

/**
 * Offline full-body locomotion preparation, independent of the motion provider.
 * Rebind rotations with rebindQuaternionTrack before closing loops and correcting contacts.
 *
 * @example
 * ```ts
 * import { stationaryRootTrack, closePositionLoop } from 'gameable/animation';
 * const positions = stationaryRootTrack([0.1, 0.05, 0.1], 0.9);
 * closePositionLoop(positions);
 * ```
 */
export {
  selectGaitCycle,
  closeQuaternionLoop,
  closePositionLoop,
  stationaryRootTrack,
  type LocomotionTake,
  type GaitCycleOptions,
} from './prepareLocomotion';

/**
 * The life layer: what a standing character does between the lines (the breath, a shift
 * of weight over planted feet, glances away and back, the head and the eyes following the
 * person by the character's Life setting, the package's holds), laid over the pose between
 * the body base and the head aim. `readLifeSetting` reads the package's `life`, `readHolds`
 * its `holds`; `createLifeLayer` goes into `createAnimator({ life })`.
 *
 * @example
 * ```ts
 * import { createLifeLayer, readHolds, readLifeSetting, SOMA_LIFE_JOINTS } from 'gameable/animation';
 *
 * const life = createLifeLayer({
 *   root: rigRoot,
 *   joints: SOMA_LIFE_JOINTS,
 *   setting: readLifeSetting(descriptor.life),
 *   holds: readHolds(descriptor.holds)?.joints,
 * });
 * console.log(life.setting.level, life.on); // 'natural' true
 * ```
 */
export {
  createLifeLayer,
  SOMA_LIFE_JOINTS,
  type LegNames,
  type LifeJointNames,
  type LifeLayer,
  type LifeLayerOptions,
  type LifeMeasures,
  type LifeUpdateContext,
} from './life/lifeLayer';
export {
  LIFE,
  LifeModel,
  seededRandom,
  springRing,
  springTo,
  type Sprung,
  type Dir,
  type LifeIn,
  type LifeOut,
  type LifeState,
} from './life/lifeModel';
export {
  BLINK_RATE_RANGE,
  FOLLOW,
  LIFE_DEFAULT,
  LIFE_GAIN,
  LOOK_UP,
  blinkIntervalsOf,
  clampBlinkRate,
  lookSharesOf,
  readLifeSetting,
  type FollowAmount,
  type FollowPart,
  type LifeLevel,
  type LifeSetting,
  type LookShares,
  type LookUp,
  type LookUpScale,
} from './life/lifeSetting';
export { readHolds, type Holds } from './life/holds';
/**
 * The talking gestures, as the studio plays them: planned from each sentence's loudness and words
 * (`TalkGestures`, fed by the speech player as it schedules a sentence), laid on the upper body as
 * a stretch of one of the studio's talking clips (`readGestureClips`, `LifeLayer.setGestureClips`,
 * `LifeLayer.setGesture`), how much and how evenly by the Life setting (`talkMotionOf`).
 *
 * @example
 * ```ts
 * import { TalkGestures, readLifeSetting, talkMotionOf } from 'gameable/animation';
 *
 * const gestures = new TalkGestures(7, talkMotionOf(readLifeSetting(descriptor.life)));
 * gestures.add(levels, startSeconds, 0.02, () => audio.currentTime, 'Hello there!');
 * life.setGesture(gestures.now());
 * ```
 */
export {
  GESTURE,
  NO_GESTURE,
  TALK_MOTION_DEFAULT,
  TalkGestures,
  arousalOf,
  envelopeAt,
  livelinessOfGain,
  measureUnits,
  momentsOf,
  newPlanState,
  paramsOf,
  planChunk,
  syllablesOf,
  talkMotionOf,
  wordsOf,
  type ChunkPlan,
  type GestureMeasure,
  type GestureMoment,
  type GestureNow,
  type GestureStroke,
  type GestureUnit,
  type PlanParams,
  type PlanState,
  type TalkMotion,
  type Word,
} from './life/talkGestures';
export {
  GestureArms,
  SOMA_GESTURE_JOINTS,
  readGestureClips,
  sampleGestureTurn,
  type GestureClip,
  type GestureClips,
  type GestureJointNames,
  type RawGestureClip,
} from './life/gestureClips';
export {
  readAnimationIntent,
  type AnimationIntent,
  type AnimationIntentKind,
} from './life/animationIntent';

/**
 * Actions: "do this action", or "do this action at that object". An action is a range of a
 * take in a character's motion set (a hurdle, a jump, a duck), stated in the set's file
 * beside its takes (`parseActionSources`), read on a rig (`buildActions`) and carried out by
 * a layer that directs the motion layer (`createActionLayer`): the way in chosen by the feet
 * and the distance, the take fitted to the real object, the time in the air the physics',
 * the way out the search's. `ACTION_LIST` is the list of version 1, with where each action
 * stands.
 *
 * @example
 * ```ts
 * import {
 *   buildActions,
 *   createActionLayer,
 *   createAnimator,
 *   parseActionSources,
 * } from 'gameable/animation';
 *
 * const actions = createActionLayer({
 *   root: rigRoot,
 *   motion,
 *   actions: buildActions(parseActionSources(json).actions, motion.table, rigRoot),
 * });
 * actions.on = true;
 * const animator = createAnimator({
 *   root: rigRoot,
 *   expressionSpace: { kind: 'arkit52', dim: 52 },
 *   motion,
 *   motionExtras: {
 *     before: (frame) => actions.direct(frame),
 *     after: (dt) => actions.apply(dt),
 *     restoreAfter: () => actions.restore(),
 *   },
 * });
 * console.log(actions.request('jump').ok, animator.motion?.direction.hold);
 * ```
 */
export { ACTION_LIST, actionKindOf } from './motion/actions/actionList';
export type {
  ActionAir,
  ActionKind,
  ActionObjectKind,
  ActionStatus,
} from './motion/actions/actionList';
export {
  ACTION_LIMBS,
  ACTION_POINT_HEAD,
  ACTION_POINTS,
  buildActions,
  parseActionSources,
  poseCost,
  SOMA_ACTION_RIG,
  type ActionClip,
  type ActionContact,
  type ActionContactSource,
  type ActionLimb,
  type ActionObjectSource,
  type ActionRigNames,
  type ActionSet,
  type ActionSource,
} from './motion/actions/actionData';
export {
  createActionLayer,
  type ActionAnswer,
  type ActionEvent,
  type ActionEventName,
  type ActionHolds,
  type ActionLayer,
  type ActionLayerOptions,
  type ActionMeasures,
  type ActionReason,
  type ActionRequestOptions,
  type ActionTarget,
} from './motion/actions/actionLayer';
export type { MotionDirection } from './motion/motionLayer';

/**
 * Two layers that work over any movement underneath. The upper body (`createUpperBodyLayer`):
 * a take's range played on a mask of joints (the spine up, an arm, both arms, the head), so
 * a wave or a carried box plays over a walk or a run, brought in and let go inertially, the
 * arms' own swing damped rather than frozen (`swing`). The limb hold (`createLimbHold`): a
 * hand or a foot held to a point in the world by a two-joint solve, eased in and out, for
 * the moments an action touches something.
 *
 * @example
 * ```ts
 * import { createLimbHold, createUpperBodyLayer, SOMA_HOLD_LIMBS } from 'gameable/animation';
 *
 * const upperBody = createUpperBodyLayer({ root: rigRoot, table });
 * upperBody.on = true;
 * upperBody.play({ take: 'wave', mask: 'right-arm' });
 * const hold = createLimbHold({ root: rigRoot, limbs: SOMA_HOLD_LIMBS });
 * hold.on = true;
 * hold.hold(0, 0.3, 1.0, 0.5); // the left hand, at a point in the world
 * // every frame, after the motion layer: upperBody.update(dt); after the feet: hold.update(dt)
 * ```
 */
export {
  createUpperBodyLayer,
  SOMA_UPPER_BODY_MASKS,
  type UpperBodyLayer,
  type UpperBodyLayerOptions,
  type UpperBodyMaskName,
  type UpperBodyPlay,
} from './motion/layers/upperBodyLayer';
export {
  createLimbHold,
  SOMA_HOLD_LIMBS,
  type HoldLimb,
  type LimbHold,
  type LimbHoldMeasures,
  type LimbHoldOptions,
} from './motion/layers/limbHold';
export {
  createWalkFeelLayer,
  WALK_FEEL_BODY,
  WALK_FEEL_VALUES,
  type WalkFeelLayer,
  type WalkFeelLayerOptions,
} from './motion/layers/walkFeel';
export type { AnimatorMotionExtras } from './Animator';

/**
 * A performed move from the seat (a kick, a punch, a grab, a throw, a reaction to a hit) on
 * a character that sits on something that moves. A set's part `riding` holds the seated
 * takes, each with its own `seated` block (`parseSeatedMoveSources`: the limb, the strike
 * frame, a throw's let-go frame, the reach to a target); `createSeatedMoves` plays one on
 * its limb OVER the seated pose (`createSeatedPose`, whose overlay it is): the acting limb
 * leaves its grip or rest and is eased back onto it at the end, the trunk and head take a
 * share of the take's turn, the other limbs stay solved on their spots, the hips stay on
 * the seat. With a target, the acting wrist or ankle is bent to it around the strike.
 *
 * @example
 * ```ts
 * import {
 *   createSeatedMoves,
 *   createSeatedPose,
 *   parseMotionSet,
 *   parseSeatedMoveSources,
 *   SEATED_MOVES_MODULE,
 * } from 'gameable/animation';
 *
 * const seated = createSeatedPose({ root: rig });
 * const moves = createSeatedMoves({
 *   root: rig,
 *   data: parseMotionSet(json, { modules: [SEATED_MOVES_MODULE] }),
 *   moves: parseSeatedMoveSources(json).moves,
 * });
 * moves?.play({ move: 'kick', side: 'right' });
 * // every frame: moves.restore(), seated.restore(), the animator, then
 * seated?.apply(spots, dt, moves);
 * ```
 */
export {
  createSeatedMoves,
  parseSeatedMoveSources,
  SEATED_MOVE_LIMBS,
  SEATED_MOVES_MODULE,
  type SeatedMoveEvent,
  type SeatedMoveLimb,
  type SeatedMoveRequest,
  type SeatedMoves,
  type SeatedMovesOptions,
  type SeatedMoveSource,
  type SeatedMoveTarget,
} from './motion/layers/seatedMoves';

/**
 * A performed move from the seat laid on a rider as a CHANGE from the performer's own
 * riding pose (retargeting, seated): the moves' layer makes one by itself for a set whose
 * takes say how they start (`seated.startsIn`). Her hand or foot leaves from her own grip
 * or rest, goes where the performer threw it from the hips, and ends on her own spot.
 *
 * @example
 * ```ts
 * import { createSeatedFit, SEATED_FIT, type SeatedFitOptions } from 'gameable/animation';
 *
 * function fitOf(options: SeatedFitOptions): void {
 *   const fit = createSeatedFit(options);
 *   console.log(fit.limbs.map((limb) => limb?.path.length ?? 0), SEATED_FIT.radius);
 * }
 * ```
 */
export {
  createSeatedFit,
  SEATED_FIT,
  type SeatedFit,
  type SeatedFitLimb,
  type SeatedFitOptions,
  type SeatedFitTake,
} from './motion/layers/seatedFit';

/**
 * What a take known ahead needs, eased over the take's own time: the needs of a whole take
 * (how far the back is raised, a hand moved out of the way, one number a sample) turned
 * into a curve that is never under the need, rises and falls no faster than a rate stated
 * for each sample, and is nothing at all where the take needs nothing. The seated pose
 * uses it for a move it is told ahead (`SeatedOverlay.ahead`, a `SeatedAhead`).
 *
 * @example
 * ```ts
 * import { easeAhead, type EaseAheadOptions } from 'gameable/animation';
 *
 * const need = new Float64Array([0, 0, 0, 0, 0.3, 0.3, 0, 0, 0, 0]);
 * const rate = new Float64Array(10).fill(0.1);
 * const curve = new Float64Array(10);
 * const options: EaseAheadOptions = {};
 * console.log(easeAhead(need, rate, 10, curve, new Float64Array(10), options)); // 0.3
 * ```
 */
export { easeAhead, type EaseAheadOptions } from './motion/layers/seatedAhead';

/**
 * A fallen character gets up as a performer did. A motion set's part `getups` holds takes
 * of a body getting up (each marked `getup: { lying, standing }`); read on a rig
 * (`buildGetUps`) they are fitted to how a physics body lies (`readGetUpLie`, `fitGetUp`,
 * `chooseGetUp`: on its back, its front or a side, the take turned about the vertical to lie
 * over it), and `createGetUpLayer` plays the one that fits: the fallen pose eased into the
 * take over a blend as long as its furthest point travels (`getUpBlendSeconds`), hands and
 * feet held where they push on the floor, the body handed back to its own stance at the
 * end. With no take that lies as the body does, the layer does nothing.
 *
 * @example
 * ```ts
 * import {
 *   buildGetUps, createGetUpLayer, createLimbHold, GETUP_MODULE, parseGetUpSources,
 *   parseMotionSet, SOMA_HOLD_LIMBS,
 * } from 'gameable/animation';
 *
 * const data = parseMotionSet(json, { modules: [GETUP_MODULE] });
 * const hold = createLimbHold({ root: rigRoot, limbs: SOMA_HOLD_LIMBS });
 * hold.on = true;
 * const getUp = createGetUpLayer({
 *   root: rigRoot,
 *   set: buildGetUps(data, parseGetUpSources(json).getups, rigRoot),
 *   holds: hold,
 * });
 * // the physics body lies on the floor, its pose on the bones:
 * if (getUp.begin()) console.log(getUp.measures.take, getUp.measures.distance, getUp.measures.blendSeconds);
 * // every frame: hold.restore(); getUp.restore(); ...the animator...; getUp.update(dt); hold.update(dt);
 * ```
 */
export {
  buildGetUps,
  chooseGetUp,
  fitGetUp,
  GETUP_LIMB_POINTS,
  GETUP_MODULE,
  GETUP_GROUND_SHARE,
  GETUP_POINTS,
  GETUP_RUN_HAND_S,
  GETUP_UP_SHARE,
  parseGetUpSources,
  readGetUpLie,
  SOMA_GETUP_RIG,
  type GetUpClip,
  type GetUpContact,
  type GetUpFit,
  type GetUpLie,
  type GetUpLieRead,
  type GetUpRigNames,
  type GetUpRun,
  type GetUpRunSource,
  type GetUpSet,
  type GetUpSource,
  type GetUpStyle,
} from './motion/getup/getUpData';
export {
  createGetUpLayer,
  getUpBlendSeconds,
  type GetUpEventName,
  type GetUpHolds,
  type GetUpLayer,
  type GetUpLayerOptions,
  type GetUpMeasures,
  type GetUpWay,
} from './motion/getup/getUpLayer';

/**
 * The fight pack: every fighting move as engine data. A motion set whose takes of the part
 * `strikes` are the moves' captured motions, with a `fight` block beside them saying what each
 * strike is in frames at 60 a second (when it can first hit, how long it hits, how long it
 * recovers), what it does on a hit and on a block, where it lands and with which limb, which
 * take plays it, where it is aimed, and its styles; a quick strike names its power version, a
 * throw carries its grab. `parseFightPack` reads it (a strike that breaks a rule is left out
 * and said); `strikeOf`, `powerOf` and `fightMoves` answer a game's rules.
 *
 * @example
 * ```ts
 * import { fightMoves, parseFightPack, strikeOf } from 'gameable/animation';
 *
 * const pack = parseFightPack(await (await fetch('sets/fight-v1.motion.json')).json());
 * const jab = strikeOf(pack, 'jab');
 * console.log(jab?.startup, jab?.active, jab?.recovery, fightMoves(pack, ['boxing']).length);
 * ```
 */
export {
  fightMoves,
  FIGHT_AIMS,
  FIGHT_LEVELS,
  FIGHT_LIMBS,
  FIGHT_STRIKES_MODULE,
  parseFightPack,
  powerOf,
  strikeOf,
  type FightAim,
  type FightGrab,
  type FightLevel,
  type FightLimb,
  type FightPack,
  type FightStrike,
  type FightTake,
} from './motion/fight/fightPack';

/**
 * The fight pose maths (moved from Fight Lab unchanged): a fighter's
 * body read off a skeleton file (the joints the clips move, its measures, its scale for a real height); a pose as
 * each joint's rotation and the hips; the solver that puts a handful of numbers (where the hips, spine, head, fists
 * and feet go) onto any body with two-bone reach solving, the body kept solid (no fist or forearm inside the torso
 * or head), a strike aimed at a point and stopped on its surface, a planted foot's knee over its toes; the mirror
 * (the same pose on the other side); key-pose tracks eased between frames; the pack's takes as clips sampled onto a
 * body; a strike's clip re-timed so its impact lands on the move's first hitting frame; a hit reaction laid on top;
 * the base clip under every state, cross-faded and mirrored; and the stance, crouch, guard and lying poses every
 * fighting move is written against. A game fills the numbers; the engine makes the pose.
 *
 * @example
 * ```ts
 * import { FightBody, FightPose, FightSolver, FIGHT_STANCE, makeFightParams } from 'gameable/animation';
 *
 * const body = new FightBody(skeletonJson, 1.854 / skeletonJson.stature);
 * const solver = new FightSolver(body);
 * const pose = new FightPose(body.n);
 * solver.solve(makeFightParams(FIGHT_STANCE), pose); // the stance on this body
 * ```
 */
export {
  Body as FightBody,
  J as FIGHT_JOINTS,
  bodyFromSkeleton as fightBodyFromSkeleton,
  bodyOf as fightBodyOf,
  jointNamesOf as fightJointNamesOf,
  scaleFor as fightScaleFor,
  type SkeletonLike as FightSkeletonLike,
  type BodyJson as FightBodyJson,
  type JointName as FightJointName,
} from './motion/fight/fightBody';
export {
  addTurn as fightAddTurn,
  basis as fightBasis,
  copyParams as copyFightParams,
  fk as fightFk,
  makeParams as makeFightParams,
  Mirror as FightMirror,
  mirrorParams as mirrorFightParams,
  ModelPose as FightModelPose,
  PARAM_KEYS as FIGHT_PARAM_KEYS,
  Pose as FightPose,
  Solver as FightSolver,
  turn as fightTurn,
  type Aim as FightStrikeAim,
  type ParamKey as FightParamKey,
  type Params as FightParams,
  type PartialParams as FightPartialParams,
} from './motion/fight/fightPose';
export {
  ease as fightEase,
  evalTrack as evalFightTrack,
  lastFrame as fightTrackEnd,
  type Ease as FightEase,
  type Key as FightKey,
  type Track as FightTrack,
} from './motion/fight/fightTrack';
export {
  Clip as FightClip,
  ClipLibrary as FightClipLibrary,
  clipsFromSet as fightClipsFromSet,
  sampleClip as sampleFightClip,
  setSharedClips as setFightClips,
  sharedClip as fightClip,
} from './motion/fight/fightClips';
export {
  clipFrame as fightClipFrame,
  clipInfo as fightClipInfo,
  mirrorOf as fightMirrorOf,
  Reaction as FightReaction,
  sampleMove as sampleFightMove,
  type ClipInfo as FightClipInfo,
  type MoveClipLike as FightMoveClipLike,
} from './motion/fight/fightMoveClips';
export {
  Motion as FightMotion,
  riseWindow as fightRiseWindow,
  type BasePlay as FightBasePlay,
} from './motion/fight/fightMotion';
export {
  CROUCH as FIGHT_CROUCH,
  GUARD as FIGHT_GUARD,
  GUARD_LOW as FIGHT_GUARD_LOW,
  JUMP_TUCK as FIGHT_JUMP_TUCK,
  LYING as FIGHT_LYING,
  STANCE as FIGHT_STANCE,
} from './motion/fight/fightStances';

/**
 * The fight pose layer (moved from Fight Lab's fighter unchanged):
 * the operators a fighting game lays on a captured pose so the figure stands, leans, guards, aims and keeps its feet
 * as a fighter does. `FightPoser` (one per body) holds the solver, its scratch model, the planted feet and the
 * springs, and bends a pose in place: `posture` (the spine and neck kept close to how the character is built, a tipped
 * pelvis set upright), `lean` and `wind` (a punch's weight forward, a special's coil and whip), `uprightTrunk` (a
 * kick's trunk kept over the hips), `lower` (the crouch's drop and the legs' give, the feet kept), `plantFeet` (a foot
 * the motion keeps down holds its place while the body slides), `plantSupport` (a kick's standing foot flat on the
 * floor), `tuckLegs`, `pedal` (a bicycle kick's legs), `leanInto`, `turnInto`, `guardOff` (the body behind an aimed
 * punch or elbow), `guardHands` (the fists up at the face), `lookAt`, `neckLimit`, `turnAbout` and `springsOn`. The
 * game keeps every decision (its states, moves and frames) and calls them in the order its rules want.
 *
 * @example
 * ```ts
 * import { FightPoser } from 'gameable/animation';
 *
 * const poser = new FightPoser(body);
 * // each frame, on the pose the clip gave:
 * poser.posture(pose, grounded, punching);
 * poser.lower(pose);
 * poser.plantFeet(pose, standing, x, depth, yaw, facing);
 * poser.neckLimit(pose);
 * ```
 */
export {
  CROUCH_DROP as FIGHT_CROUCH_DROP,
  FOOT_DOWN as FIGHT_FOOT_DOWN,
  HEAD_BEND as FIGHT_HEAD_BEND,
  NECK_BEND as FIGHT_NECK_BEND,
  Poser as FightPoser,
  Springs as FightSprings,
  STANCE_LEAN as FIGHT_STANCE_LEAN,
  TRUNK_LEAN_MAX as FIGHT_TRUNK_LEAN_MAX,
  type Foot as FightFoot,
  type Spring as FightSpring,
} from './motion/fight/fightPoser';

/**
 * The fight's bodies in physics (moved from Fight Lab unchanged): the
 * rag-doll (`FightRagdoll`: the body as 19 points held at their bone lengths, thrown by a launch, a sweep or a
 * knockout, falling, bouncing, sliding, meeting the game's own walls and ropes, coming to rest, and turned back into
 * a pose on the skeleton every frame; `FIGHT_RAG_POINTS` names the points), the stagger (`FightStagger`: a big blow
 * that leaves the body standing throws everything above the knees loose for a moment, then the body takes itself
 * back) and the impact layer (`FightImpactLayer`: every blow pushes the part it lands on through damped springs on
 * the joints, and the springs bring it back). A game gives them its random numbers (a seeded sequence replays the
 * same fight) and its ring (`FightBounds`).
 *
 * @example
 * ```ts
 * import { FightRagdoll, FIGHT_RAG_POINTS as R } from 'gameable/animation';
 *
 * const rag = new FightRagdoll(body, { random: myRand, bounds: { half: 5, ropeGive: 0.22, ropeSpring: 0.2 } });
 * rag.start(worldJoints, velocity, spin, 1 / 60); // thrown
 * rag.step(1 / 60, 18, 0.992); // each frame (gravity, the share of speed kept), then rag.toPose(x, facing, false, pose)
 * console.log(rag.pos[R.head].y);
 * ```
 */
export {
  R as FIGHT_RAG_POINTS,
  RADIUS as FIGHT_RAG_RADIUS,
  Ragdoll as FightRagdoll,
  type Bounds as FightBounds,
  type Impact as FightRagImpact,
  type RagdollOptions as FightRagdollOptions,
} from './motion/fight/fightRagdoll';
export { Stagger as FightStagger, type Blow as FightBlow } from './motion/fight/fightStagger';
export { ImpactLayer as FightImpactLayer } from './motion/fight/fightImpact';

/**
 * The fight camera (moved from Fight Lab unchanged): from the side, between
 * the two, pulled back as they part, raised when they fly, never still (a slow hand-held drift), shaking on heavy
 * hits, leaning in on a knockout (`closeUp`), gliding out to a wide shot on a knockdown (`wideFor`) and back, in
 * close on the winner (`hero`), one locked-off shot over the whole ring for a rumble; kept inside the ropes. A game
 * gives it its ring (`FightCameraRing`, read live) and its fighters as `FightCameraSubject`s, and draws the lens's
 * fisheye (`fisheye`) with its own pass.
 *
 * @example
 * ```ts
 * import { FightCamera } from 'gameable/animation';
 *
 * const cam = new FightCamera(ring);
 * // each frame, the two fighters (or a rumble's `all`), snap on the first:
 * cam.update(camera, a, b, dt);
 * ```
 */
export {
  FightCamera,
  LENS_3D as FIGHT_LENS_3D,
  LENS_FLAT as FIGHT_LENS_FLAT,
  type Lens as FightLens,
  type Ring as FightCameraRing,
  type Subject as FightCameraSubject,
} from './motion/fight/fightCamera';

/**
 * The fight driver (the fight kit's script door): one fighter's whole pose pipeline on the host, fed one
 * request a step by the game. The game keeps its rules and says what the body is doing (`FightFrame`: the base take
 * under the state, standing or crouched, the guard, the look, the strike by the pack's id and its frame, the aim);
 * the driver plays the base, lays the strike's take re-timed to its impact frame with the posture, the lean, the
 * crouch, the planted feet and the guard, takes a blow (`hit`: the push on the joints, the stagger, the reaction
 * take), throws the body (`fall`: the rag-doll, `fell` when it comes to rest) and stands it up again (`getUp`: the
 * take chosen by how it lies, `risen` when done), and gives back the pose and every joint in the world. A body is
 * built from the package's own skeleton (`fightBodyFromSkeleton`, the joints the pack moves: `fightJointNamesOf`).
 *
 * @example
 * ```ts
 * import { FightDriver, fightBodyFromSkeleton, fightJointNamesOf } from 'gameable/animation';
 *
 * const body = new FightBody(fightBodyFromSkeleton(skeleton, fightJointNamesOf(set), stature), height / stature, height);
 * const driver = new FightDriver(body, pack, { random: myRand });
 * // each step:
 * driver.step({ base: { name: 'fight_idle_bounce', loop: true }, strike: { id: 'jab', frame, speed: 1, extra: 0, aim, aimWeight: 1 }, ... });
 * character.setBonePose({ names: body.names, rotations: driver.pose.local, hips: ... });
 * ```
 */
export {
  Driver as FightDriver,
  reactionTake as fightReactionTake,
  speedStretch as fightSpeedStretch,
  staggerBlows as fightStaggerBlows,
  strikeTiming as fightStrikeTiming,
  type FightDriverOptions,
  type FightFrame,
  type FightHit,
  type FightRise,
  type FightStrikeRequest,
  type FightTargetLike,
} from './motion/fight/fightDriver';

/**
 * Contact on the fight line (Fight Lab's, with the fight kit's script door): the hurt areas and the strike's areas the
 * driver builds off the posed joints each step, as capsules in the plane of the fight, and whether two touch and where.
 *
 * @example
 * ```ts
 * import { fightTouch } from 'gameable/animation';
 *
 * for (const s of attacker.strike) for (const h of defender.hurt) if (fightTouch(s, h, at)) console.log(h.zone, at);
 * ```
 */
export {
  FIGHT_DEPTH_REACH,
  fightCap,
  fightSegSeg,
  fightTouch,
  fightTouchIn,
  setFightCap,
  type FightCap,
} from './motion/fight/fightContact';
