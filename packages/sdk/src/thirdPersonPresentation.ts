import { Transform } from './ecs';
import { TRANSFORM_FLAGS, markMoved } from './packing';
import { character } from './character';
import type { LocomotionState, Rig } from './thirdPersonDrive';

/**
 * Publish the facing and tell the animator what the body is doing.
 *
 * @param hero The entity.
 * @param state Its state.
 * @param vy Its vertical speed.
 * @param walkSpeed The walk speed rule.
 * @param runSpeed The run speed rule.
 * @param rig Clips and scratch.
 * @example present(hero, state, 0, 3.2, 6, rig);
 */
export function present(
  hero: number,
  state: LocomotionState,
  vy: number,
  walkSpeed: number,
  runSpeed: number,
  rig: Rig,
): void {
  const half = state.facing * 0.5;
  Transform.qx[hero] = Transform.qz[hero] = 0;
  Transform.qy[hero] = Math.sin(half);
  Transform.qw[hero] = Math.cos(half);
  // Physics owns the capsule transform and does not dirty guest output rows.
  // Publish our visual facing explicitly, including when standing still.
  markMoved(hero, TRANSFORM_FLAGS.ROTATION);
  character.setState(hero, state.state, state.vx, vy, state.vz, state.grounded);
  if (rig.clips.length === 0) return;
  // One explicit base layer blends the generated gait and collision-driven jump phases.
  const w = rig.weights;
  w.fill(0);
  if (!state.grounded) w[state.descending ? 4 : 3] = 1;
  else if (state.landing > 0) w[5] = 1;
  else if (state.speed <= walkSpeed) {
    w[1] = Math.min(1, state.speed / walkSpeed);
    w[0] = 1 - w[1];
  } else {
    w[2] = Math.min(1, (state.speed - walkSpeed) / (runSpeed - walkSpeed));
    w[1] = 1 - w[2];
  }
  character.setClipWeights(hero, rig.clips, w);
}
