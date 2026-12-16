/**
 * Cloth on a character: the package's `cloth/` folder read, the body driven by the rig's skin matrices, the
 * garments dressed and bound the cloth runtime's way, the solver ticked each frame, the points placed on the card
 * (`clothRuntime.ts`, `clothPass.ts`; the cloth runtime's code under `vendor/`).
 */
export {
  clothHiddenLanes,
  clothHiddenSplit,
  clothRestMismatch,
  clothRowCount,
  createClothRuntime,
  parseClothFiles,
  parseGarmentDoc,
} from './clothRuntime.js';
export type {
  AosrigClothState,
  ClothData,
  ClothManifest,
  ClothPieceData,
  ClothRuntime,
} from './clothRuntime.js';
export { createClothPass } from './clothPass.js';
export type { ClothPass, ClothSinkBuffers } from './clothPass.js';
export { DEFAULT_PARAMS as CLOTH_DEFAULTS } from './vendor/sim/types';
export type { SolverParams as ClothParams } from './vendor/sim/types';
