/**
 * Strand hair on a character: the package's `hair/` folder read, the hair's rows re-bound to
 * extra bone slots, the sim ticked each frame (`hairRuntime.ts`; the hair runtime under `vendor/`).
 */
export {
  createHairRuntime,
  fromRows12,
  hairRecordLanes,
  hairRestMismatch,
  hairSlotCount,
  hairSplitLanes,
  parseHairFiles,
  plyRestCentre,
  toRows12,
} from './hairRuntime.js';
export type {
  AosrigHairState,
  HairData,
  HairParams,
  HairRuntime,
  HairStrand,
} from './hairRuntime.js';
export { HAIR_DEFAULTS } from './vendor/hairSim';
