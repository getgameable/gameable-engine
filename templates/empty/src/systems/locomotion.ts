import {
  character,
  createThirdPersonController,
  things,
  Transform,
  type GameContext,
} from 'gameable';
import { cutToFollowIfMoved, updateFlyCamera } from './flyCamera';
import { holdPlayerUntilGround, holdUntilGround, releaseGroundHold } from './holdUntilGround';

const controller = createThirdPersonController();
export const locomotionState = controller.state;
export const resetLocomotion = controller.reset;
export const playerLocomotion = controller.stateOf;

let flying = true;
let wasHeld = false;
let useSpawnFacing = false;

/** Start solo play in the fly camera and look for ground under PlayerStart. */
export function resetFlyMode(authoredFacing: boolean): void {
  flying = true;
  wasHeld = true;
  useSpawnFacing = authoredFacing;
}

/** Drive the solo fly camera or hero, or the room's possessed heroes. */
export function locomotionSystem(ctx: GameContext): void {
  if (ctx.net.role === 'authority') controller.updatePlayers(ctx, holdPlayerUntilGround);
  if (ctx.net.role !== 'solo' || ctx.player === 0) return;
  if (useSpawnFacing) {
    useSpawnFacing = false;
    if (!things.world) {
      // The SDK seeds look from the marker's +Z-facing yaw. The follow rig looks down -Z.
      ctx.camera.look.yaw -= Math.PI;
      locomotionState.facing = 2 * Math.atan2(Transform.qy[ctx.player], Transform.qw[ctx.player]);
    }
  }

  const held = holdUntilGround(ctx.player);
  const wasFlying = flying;
  if (ctx.input.pressed('F8')) flying = !flying;
  else if (wasHeld && !held) flying = false;
  wasHeld = held;

  if (flying) {
    if (!wasFlying && !held) {
      // Clear the last walking command so an ejected hero stops in place.
      ctx.physics.moveCharacter(ctx.player, 0, 0, 0);
      locomotionState.vx = locomotionState.vz = 0;
      if (ctx.physics.isGrounded(ctx.player)) {
        character.setState(ctx.player, 'idle', 0, 0, 0, true);
      }
    }
    if (updateFlyCamera(ctx)) {
      releaseGroundHold(ctx.player);
      flying = wasHeld = false;
      locomotionState.facing = ctx.camera.look.yaw + Math.PI;
      locomotionState.vx = locomotionState.vz = 0;
      locomotionState.turning = false;
      controller.update(ctx, true);
      ctx.camera.notifyCameraCut();
    }
  } else {
    const returningToHero = wasFlying && ctx.camera.state.mode === 'free';
    controller.update(ctx, held);
    if (returningToHero) cutToFollowIfMoved(ctx.camera);
  }
}
