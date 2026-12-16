import { FLOORS, FINISH_Z } from '../course';

/** Slime surface dimensions. @example const waterline = SEA.y; */
export const SEA = { y: -4, size: 440 } as const;
/** Gate coordinates, measured from the collision course. @example const z = ARCHES.start.z; */
export const ARCHES = {
  start: { z: -8, pillarX: 5.2, top: 7.5 },
  finish: { z: FINISH_Z - 1, pillarX: 5.4, top: 9 },
} as const;
/** One exact collision box and its original entity index. @example const slab = slabSpecs()[0]; */
export interface SlabSpec {
  readonly index: number;
  readonly box: readonly [number, number, number, number, number, number];
}
/** Walkable slabs only; retains overlapping sweeper boxes. @example const slabs = slabSpecs(); */
export function slabSpecs(): SlabSpec[] {
  return FLOORS.flatMap((box, index) => box[4] === 0.5 ? [{ index, box }] : []);
}
/** Triangle footprint, in metres. @example const margin = ARROW.halfLength; */
export const ARROW = { halfWidth: 0.45, halfLength: 0.55, margin: 0.6 } as const;
/** Arrow centres safely inside a slab. @example const arrows = arrowPositions(slabSpecs()[0]); */
export function arrowPositions(slab: SlabSpec): number[] {
  const [, , z, , , halfLength] = slab.box;
  // A centimetre of extra inset keeps the footprint strictly inside after rounding.
  const inset = ARROW.halfLength + ARROW.margin + 0.01;
  const positions: number[] = [];
  for (let offset = -halfLength + inset; offset <= halfLength - inset; offset += 3) {
    positions.push(z + offset);
  }
  return positions;
}
