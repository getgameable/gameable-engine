import type { Vec3 } from '../types.js';
import type { Capsule, CharacterMovement, MoveQuery } from './types.js';
import { DEFAULT_CHARACTER_MOVEMENT, type CharacterMovementSettings } from './settings.js';
import { MovementWork, vector, makeFloor, copy, copyFloor } from './work.js';
import { findFloor } from './floor.js';
import { adjustFloorHeight } from './floorHeight.js';
import { calcVelocity } from './velocity.js';
import { moveAlongFloor, ledgeMove } from './walking.js';
import { falling } from './falling.js';
import { safeMove, resolvePenetration } from './safeMove.js';

/**
 * Create independent state and allocate all per-mover scratch outside the frame loop.
 *
 * @param settings Optional overrides of the metre-based defaults.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example const cm = createCharacterMovement({ maxWalkSpeed: 4 });
 */
export function createCharacterMovement(
  settings: Partial<CharacterMovementSettings> = {},
): CharacterMovement {
  const s = { ...DEFAULT_CHARACTER_MOVEMENT, ...settings };
  if (settings.walkableFloorAngle !== undefined) {
    s.walkableFloorAngle = Math.max(0, Math.min(90, s.walkableFloorAngle));
    s.walkableFloorZ = Math.cos((s.walkableFloorAngle * Math.PI) / 180);
  } else if (settings.walkableFloorZ !== undefined) {
    s.walkableFloorZ = Math.max(0, Math.min(1, s.walkableFloorZ));
    s.walkableFloorAngle = (Math.acos(s.walkableFloorZ) * 180) / Math.PI;
  }
  return {
    mode: 'walking',
    velocity: vector(),
    currentFloor: makeFloor(),
    settings: s,
    justTeleported: false,
    forceNextFloorCheck: s.forceNextFloorCheck,
    work: new MovementWork(),
  };
}

/**
 * Advance a capsule centre with bounded simulation substeps. Input is normalized world acceleration.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param position Mutable capsule centre in metres.
 * @param input Normalized world-space acceleration and optional jump.
 * @param input.acceleration Optional acceleration value.
 * @param input.jump Optional jump value.
 * @param dt Simulation duration in seconds.
 * @example
 * const cm = createCharacterMovement();
 * const p = { x: 0, y: 2, z: 0 };
 * const empty = { sweep: () => null, overlap: () => [] };
 * stepCharacterMovement(cm, empty, { radius: 0.35, halfHeight: 0.55 }, p, { acceleration: {x:0,y:0,z:0} }, 1/60);
 */
export function stepCharacterMovement(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  position: Vec3,
  input: { acceleration: Vec3; jump?: boolean },
  dt: number,
): void {
  const s = cm.settings,
    p = position;
  if (!Number.isFinite(dt) || dt < s.minTickTime) return;
  // An idle capsule must recover too: a line floor can coexist with a side overlap.
  const overlaps = q.overlap(p);
  let deepest = -1;
  for (let i = 0; i < overlaps.length; i++)
    if (deepest < 0 || overlaps[i].depth > overlaps[deepest].depth) deepest = i;
  if (deepest >= 0) {
    const overlap = overlaps[deepest],
      hit = cm.work.hits[11],
      zero = cm.work.v[19];
    copy(hit.normal, overlap.normal);
    hit.depth = overlap.depth;
    hit.isPawn = overlap.isPawn;
    hit.entity = overlap.entity;
    hit.startPenetrating = true;
    zero.x = zero.y = zero.z = 0;
    resolvePenetration(cm, q, p, zero, hit);
  }
  if (cm.mode === 'walking') {
    findFloor(cm, q, capsule, p, cm.currentFloor);
    if (cm.currentFloor.walkableFloor) adjustFloorHeight(cm, q, p);
    else if (!cm.currentFloor.hit.startPenetrating || !cm.currentFloor.blockingHit)
      cm.mode = 'falling';
  }
  if (input.jump && cm.mode === 'walking') {
    cm.mode = 'falling';
    cm.velocity.y = s.jumpZVelocity;
    cm.currentFloor.walkableFloor = false;
  }
  let remaining = dt,
    iteration = 0;
  const maxIterations = Math.max(1, s.maxSimulationIterations);
  while (remaining >= s.minTickTime && iteration < maxIterations) {
    iteration++;
    const tick =
      remaining > s.maxSimulationTimeStep && iteration < maxIterations
        ? Math.min(s.maxSimulationTimeStep, remaining / 2)
        : remaining;
    remaining -= tick;
    cm.justTeleported = false;
    if (cm.mode === 'falling') {
      remaining += falling(cm, q, capsule, p, input.acceleration, tick);
      continue;
    }
    const old = cm.work.v[0];
    copy(old, p);
    copyFloor(cm.work.oldFloor, cm.currentFloor);
    cm.velocity.y = 0;
    calcVelocity(cm, input.acceleration, tick, false);
    const desired = Math.hypot(cm.velocity.x, cm.velocity.z) * tick;
    moveAlongFloor(cm, q, capsule, p, tick);
    findFloor(cm, q, capsule, p, cm.currentFloor);
    if (cm.currentFloor.walkableFloor) adjustFloorHeight(cm, q, p);
    else if (cm.currentFloor.blockingHit && cm.currentFloor.hit.startPenetrating) {
      const up = cm.work.v[17];
      up.x = 0;
      up.y = s.maxFloorDist;
      up.z = 0;
      safeMove(cm, q, p, up, cm.work.hits[11]);
      cm.forceNextFloorCheck = true;
    } else {
      if (!s.canWalkOffLedges) {
        const delta = cm.work.v[18];
        delta.x = p.x - old.x;
        delta.y = 0;
        delta.z = p.z - old.z;
        if (!ledgeMove(cm, q, capsule, p, old, delta)) {
          copyFloor(cm.currentFloor, cm.work.oldFloor);
          cm.velocity.x = 0;
          cm.velocity.z = 0;
          break;
        }
        copyFloor(cm.currentFloor, cm.work.floor);
      } else {
        cm.mode = 'falling';
        if (desired < 1e-6) remaining = 0;
        else remaining += tick * (1 - Math.min(1, Math.hypot(p.x - old.x, p.z - old.z) / desired));
        continue;
      }
    }
    if (!wasTeleported(cm)) {
      cm.velocity.x = (p.x - old.x) / tick;
      cm.velocity.y = 0;
      cm.velocity.z = (p.z - old.z) / tick;
    }
    if (desired < 1e-10 || (p.x === old.x && p.y === old.y && p.z === old.z)) break;
  }
}

/**
 * Read the correction flag after nested movement functions may change it.
 *
 * @param cm Mutable mover state.
 * @returns Whether penetration or step correction changed the transform.
 */
function wasTeleported(cm: CharacterMovement): boolean {
  return cm.justTeleported;
}
