/**
 * Splat characters: bundle -> rig -> vertices -> decoders -> WGSL lift -> gaussians.
 *
 * The whole avatar — head, teeth, clothes, hair, eyes — writes into ONE
 * `AnimatedGaussianSplat` in slot ranges, so it sorts as a unit. Characters require
 * the WebGPU backend; `createCharacter` rejects with `CharacterUnsupportedError` on
 * the WebGL fallback.
 */

/**
 * Package identity marker for `gameable/character`.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/character';
 *
 * console.log(PACKAGE); // 'gameable/character'
 * ```
 */
export const PACKAGE = '@gameable/character' as const;

export { createCharacter } from './Character.js';
export type {
  BodyPose,
  Character,
  CharacterOptions,
  CreateCharacterOptions,
  MemoryReport,
} from './Character.js';

export { loadCharacterBundle } from './bundle/loadCharacterBundle.js';
export type { CharacterBundle, LoadCharacterBundleOptions } from './bundle/loadCharacterBundle.js';

export { CharacterUnsupportedError } from './errors.js';
export { BonePoseWriter, type BonePose } from './characters/bonePose.js';
export {
  FightLayer,
  readFightSet,
  skeletonOfRig,
  type FightRequest,
  type FightSet,
  type FightState,
} from './characters/fight.js';

export type { SlotRange, SplatSink, SplatSinkBuffers } from './splatSink.js';
export { SlotAllocator } from './render/slotAllocator.js';

export {
  DebugVertexLift,
  debugLiftDispatch,
  fitVertsTransform,
  writeDebugLiftParams,
  DEBUG_LIFT_PARAMS_BYTES,
  DEBUG_LIFT_WORKGROUP,
  IDENTITY_3X4,
} from './debug/DebugVertexLift.js';
export type {
  DebugLiftParams,
  DebugShading,
  DebugVertexLiftOptions,
} from './debug/DebugVertexLift.js';
export { createRigPreview } from './debug/rigPreview.js';
export type { CreateRigPreviewOptions, RigPreview } from './debug/rigPreview.js';
export { flatTint, heightTint, jointTint, packRgba, uvTint } from './debug/vertexTint.js';
export type { TintKind } from './debug/vertexTint.js';

export {
  ARKIT_TO_GNM_DEFAULT,
  createArkitToGnmMap,
  GAZE_FULL_SCALE,
} from './expression/arkitToGnmDefault.js';
export type {
  ArkitGnmTable,
  ArkitGnmTerm,
  ArkitToGnmOptions,
} from './expression/arkitToGnmDefault.js';

export { prepareLiftDevice, REQUIRED_STORAGE_BUFFERS } from './device/index.js';
export type { RendererLike } from './device/index.js';
export { attachOrtDevice, verifyOrtDevice } from './device/ortDevice.js';
export type { OrtDeviceAttachment } from './device/ortDevice.js';

export type {
  JointOverride,
  RigBackend,
  RigBackendInit,
  RigKind,
  VertsAABB,
} from './rig/RigBackend.js';
export { OrlRigBackend, orlDriveMode, ORL_HEAD_VERTS } from './rig/orl/OrlRigBackend.js';
export { GnmRigBackend, GNM_PACK_FILE } from './rig/gnm/GnmRigBackend.js';
export {
  parseAosRig,
  packAosRig,
  regionSlices,
  unpackHeadExt,
  headExtNames,
} from './rig/gnm/gnmPack.js';
export type { AosRigHeader, AosRigPack, HeadExtLayout } from './rig/gnm/gnmPack.js';
export { gnmForward, gnmPose, gazeToEyeRotations } from './rig/gnm/gnmReference.js';

export type {
  CharacterManifest,
  ExpressionKind,
  ExpressionSpace,
  RigBackendKind,
  RigManifest,
} from './assets/characterManifest.js';

export { arkitToRig } from './rig/arkit/arkitToRig.js';
export { arkitToMh, MH_LEN } from './rig/arkit/arkitToMh.js';
export { gatherFromRigNames } from './rig/arkit/rigGatherFromNames.js';
export { ARKIT_NAMES } from './rig/arkit/arkitNames.js';
export { createFittedArkitMap, type FittedArkitMap } from './expression/arkitFitted.js';
export { MH_RIG_NAMES } from './rig/arkit/rigNamesMh.js';

export {
  CHARACTER_BLENDS,
  CHARACTER_POINT_SHAPES,
  DEFAULT_CHARACTER_LOOK,
  headJointOf,
  loadAosrigSplatBundle,
  parseCharacterLook,
  releaseSharedClips,
} from './aosrigSplat/format.js';
export { yieldingPause } from './aosrigSplat/packed.js';
/**
 * What a character's package is (a level of its ladder or a build) and what a device may take: the
 * loader says the level in its first line and refuses a build on a phone or a headset.
 *
 * @example
 * ```ts
 * import { HANDHELD_POINTS_CAP, levelOfPackage, levelVerdict } from 'gameable/character';
 * const level = levelOfPackage('/c/F22Elio/character.json', 1_735_813);
 * console.log(level.name, HANDHELD_POINTS_CAP, levelVerdict('Elio', level, 'phone')?.refuse); // null 262144 true
 * ```
 */
export {
  HANDHELD_POINTS_CAP,
  LEVEL_NAMES,
  levelLine,
  levelOfPackage,
  levelVerdict,
  siblingLevelUrl,
} from './aosrigSplat/level.js';
export type { CharacterLevel, LevelName, LevelVerdict } from './aosrigSplat/level.js';
export type {
  ArkitFaceTableInfo,
  AosrigSplatDescriptor,
  AosrigSplatBundle,
  AosrigSplatLoadOptions,
  AosrigCorrectiveFiles,
  CharacterBlend,
  CharacterLook,
  CharacterPointShape,
} from './aosrigSplat/format.js';
export {
  createSomaPoser,
  createSomaRig,
  GAITS,
  parseCreatureSkeleton,
  parseSomaClips,
  parseSomaSkeleton,
  somaAnimationClip,
  somaClipFeet,
  somaRestFootY,
} from './aosrigSplat/soma.js';
export type {
  Gait,
  SomaClip,
  SomaClipContacts,
  SomaClipFeet,
  SomaClipOptions,
  SomaJoint,
  SomaPoser,
  SomaSkeleton,
  CreatureSkeletonBody,
} from './aosrigSplat/soma.js';
export {
  CREATURE_SKIN_MAX_PER_POINT,
  CREATURE_SKIN_PLAYED,
  creatureBindings,
  parseCreatureSkin,
  playedSkin,
  readCreatureBody,
} from './aosrigSplat/creature.js';
export type {
  CreatureBody,
  CreatureSide,
  CreatureSkin,
  PlayedSkin,
} from './aosrigSplat/creature.js';
export { legJointsOf, ownIdleClip } from './aosrigSplat/ownIdle.js';
/**
 * Strand hair on a package (`hair/hair.json`, `hair/hair.bind.bin`): the files read, their rows re-bound to
 * bone slots after the rig's joints, the sim ticked each frame. The runtime does this itself; a host reads
 * `runtime.hair` (the slots, the ms a frame) and may `reset()` it after a teleport.
 *
 * @example
 * ```ts
 * import { parseHairFiles, hairSlotCount } from 'gameable/character';
 *
 * const data = parseHairFiles(jsonBytes, bindBytes);
 * if (data) console.log(hairSlotCount(data), 'bone slots for', data.strands.length, 'strands');
 * ```
 */
export {
  createHairRuntime,
  hairRestMismatch,
  hairSlotCount,
  parseHairFiles,
} from './hair/hairRuntime.js';
export type { AosrigHairState, HairData, HairParams, HairRuntime } from './hair/hairRuntime.js';
export {
  clothRestMismatch,
  clothRowCount,
  createClothRuntime,
  parseClothFiles,
} from './cloth/clothRuntime.js';
export type {
  AosrigClothState,
  ClothData,
  ClothManifest,
  ClothRuntime,
} from './cloth/clothRuntime.js';
export { createAosrigSplat, isHeadless } from './aosrigSplat/runtime.js';
export type { AosrigDeform, AosrigSplatOptions } from './aosrigSplat/runtime.js';
export { buildAosrigCharacter } from './aosrigSplat/host.js';
export type {
  AosrigCharacterBuild,
  AosrigHostSink,
  AosrigSinkRequest,
} from './aosrigSplat/host.js';
export { capturedLightSamples } from './aosrigSplat/capturedLight.js';
export type {
  CapturedLightOptions,
  CapturedLightSamples,
  RigSurface,
} from './aosrigSplat/capturedLight.js';
export type {
  AosrigSplatRuntime,
  AosrigCorrectiveState,
  AosrigMouthHiddenState,
} from './aosrigSplat/runtime.js';
export { BAND_CAP_M, hiddenAlpha, parseMouthHidden, plugPush } from './aosrigSplat/mouthHidden.js';
export type { MouthHidden } from './aosrigSplat/mouthHidden.js';
export {
  MAX_CORRECTIONS_PLAYED,
  armAngleDeg,
  blendWeight,
  correctivePoints,
  parseCorrectiveIndex,
} from './aosrigSplat/corrective.js';
export type { CorrectiveDrive, CorrectiveInfo } from './aosrigSplat/corrective.js';
export { MOUTH_RENDER_ORDER } from './aosrigSplat/mouthRuntime.js';
export type {
  AosrigMouth,
  AosrigMouthMode,
  AosrigMouthOptions,
  AosrigTeethFiles,
  AosrigMouthMeshFiles,
} from './aosrigSplat/mouthRuntime.js';
export {
  mapMouthGlb,
  mouthRecess,
  parseMouthGlb,
  parseMouthMeshInfo,
} from './aosrigSplat/mouthGlb.js';
export type { MouthGlbPart, MouthMeshInfo } from './aosrigSplat/mouthGlb.js';
export {
  createWebglAosrigSplat,
  FILL_PRESET_NAMES,
  FILL_PRESETS,
  resolveSkinOptions,
  setWebglSkinDefaults,
  SKIN_PRESET_NAMES,
  SKIN_PRESET_NAMES_ALL,
  SKIN_PRESETS,
} from './aosrigSplat/webglSkin.js';
export type {
  WebglAosrigSplat,
  WebglFillPreset,
  WebglSkinOptions,
  WebglSkinOptionsInForce,
  WebglSkinPreset,
  WebglSkinStats,
} from './aosrigSplat/webglSkin.js';
export { shTermsForBands, shTexelsFetched } from './aosrigSplat/webglSkinNodes.js';
export {
  createAutoDetail,
  createSceneDetail,
  SCENE_DETAIL_DEFAULTS,
  levelForScreenHeight,
  planLevels,
  screenHeightPx,
} from './aosrigSplat/autoDetail.js';
export {
  createPoseScheduler,
  poseScheduler,
  setPoseBudgetPoints,
} from './aosrigSplat/poseSchedule.js';
export type { PoseAsk, PoseScheduler } from './aosrigSplat/poseSchedule.js';
export {
  BONE_MASK_EDGE,
  BONE_MASK_EDGE_HARD,
  boneMaskDefault,
  boneMaskEdgeFor,
  cutLeavesOut,
  upperArmCuts,
  boneMaskName,
  boneMaskWeight,
  boneMaskWeights,
  compactByBoneMask,
  setBoneMaskDefault,
} from './aosrigSplat/boneMask.js';
export type { BoneMaskChoice, BoneMaskEdge } from './aosrigSplat/boneMask.js';
export type {
  AutoDetail,
  AutoDetailCharacter,
  AutoDetailEvent,
  AutoDetailOptions,
  LevelPlanCharacter,
} from './aosrigSplat/autoDetail.js';
export type { WebglSkinTuning } from './aosrigSplat/webglSkinNodes.js';
export {
  REC,
  RECORD_FLOATS,
  SH_TERMS,
  SKIN_RULES,
  poseMovedPastGate,
  shBasis,
  skinColor,
  skinPoint,
  sortByDepth,
} from './aosrigSplat/skinRules.js';
export type { SkinRules } from './aosrigSplat/skinRules.js';

export type { EyeShear, EyeShearVolume } from './aosrigSplat/surfaceOverrides.js';

/**
 * A drawn face on a character (`face2d.json`: a cartoon eye and mouth as pictures, one shape at a
 * time, carried by the head joint).
 */
export * from './face2d/index.js';
