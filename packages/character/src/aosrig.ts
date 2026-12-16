/**
 * `gameable/character/aosrig`: an exported (studio-published) character, and nothing else.
 *
 * The package's main entry also carries the decoder characters, which import onnxruntime-web and
 * the RigLogic wasm: an app bundling it gets both wasm files (about 29 MB) in its build output
 * whether it decodes or not. This entry is the exported character's runtime alone (its loader,
 * the deformation, the face tables, the mouth), so a three.js app
 * (`gameable/three`) bundles neither. Everything here is also exported from the
 * main entry, under the same names.
 */

export { CharacterUnsupportedError } from './errors.js';
export { BonePoseWriter, type BonePose } from './characters/bonePose.js';
export type { SlotRange, SplatSink, SplatSinkBuffers } from './splatSink.js';

export { prepareLiftDevice, REQUIRED_STORAGE_BUFFERS } from './device/index.js';
export type { RendererLike } from './device/index.js';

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
export { createFittedArkitMap, type FittedArkitMap } from './expression/arkitFitted.js';
export { ARKIT_NAMES } from './rig/arkit/arkitNames.js';

export { GnmRigBackend, GNM_PACK_FILE } from './rig/gnm/GnmRigBackend.js';
export {
  parseAosRig,
  packAosRig,
  regionSlices,
  unpackHeadExt,
  headExtNames,
} from './rig/gnm/gnmPack.js';
export type { AosRigHeader, AosRigPack, HeadExtLayout } from './rig/gnm/gnmPack.js';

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
export { prepareCharacterPrograms } from './aosrigSplat/tslDeform.js';
export type { CrowdSource } from './aosrigSplat/tslDeform.js';
export {
  CROWD_LEVELS,
  CROWD_ROW_VEC4S,
  crowdBoundProgram,
  type CrowdBinding,
} from './aosrigSplat/boundSplatNode.js';
export {
  createCrowdLevelPool,
  crowdLevelPoints,
  crowdLevelWords,
  type CrowdLevelPool,
  type CrowdLevelPoints,
} from './aosrigSplat/crowdLevels.js';
export type { GnmHeadLayout } from './rig/gnm/gnmNode.js';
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
export type {
  AosrigSplatRuntime,
  AosrigCorrectiveState,
  AosrigMouthHiddenState,
} from './aosrigSplat/runtime.js';
export { capturedLightSamples } from './aosrigSplat/capturedLight.js';
export type {
  CapturedLightOptions,
  CapturedLightSamples,
  RigSurface,
} from './aosrigSplat/capturedLight.js';
export { correctivePoints, MAX_CORRECTIONS_PLAYED } from './aosrigSplat/corrective.js';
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
export { createWebglAosrigSplat } from './aosrigSplat/webglSkin.js';
export type { WebglAosrigSplat, WebglSkinStats } from './aosrigSplat/webglSkin.js';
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
export { characterMeasures, characterMeasuresSliced, SOMA_MEASURE_JOINTS } from './measures.js';
export type { CharacterMeasures } from './characters/types.js';

export type { EyeShear, EyeShearVolume } from './aosrigSplat/surfaceOverrides.js';
