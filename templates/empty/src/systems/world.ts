/**
 * Stand players at the world's spawn when VITE_WORLD loads a world package. Once a person
 * has placed the level's PlayerStart, the engine reports that start as the spawn.
 */
import { actors, physics, setYaw, things, Transform, type GameContext } from 'gameable';

import { spawnCentreY } from '../heroDimensions';
import { locomotionState, playerLocomotion } from './locomotion';
import { eachPlayer } from './players';

const velocity = { x: 0, y: 0, z: 0 };
const startPosition = { x: 0, y: 0, z: 0 };

/**
 * Make a newly loaded world the level, and keep the hero inside its walk limit.
 *
 * @param ctx The frame context.
 * @returns Nothing.
 */
export function madeWorldSystem(ctx: GameContext): void {
  for (const event of ctx.events) {
    if (event.tag !== 'world-event' || event.val.kind !== 'loaded') continue;
    const made = things.world;
    if (made === null) continue;
    const { spawn } = made;
    startPosition.x = spawn.x;
    startPosition.y = spawnCentreY(spawn.y);
    startPosition.z = spawn.z;
    const start = actors.named('playerStart');
    if (start) {
      start.setPosition(ctx, startPosition);
      setYaw(start.entity, (spawn.facing * Math.PI) / 180);
    }
    eachPlayer(ctx, standInWorld);
  }
  // An open world has a soft edge; a room's walls do their own stopping.
  const made = things.world;
  if (made === null || made.walk.shape !== 'radius' || ctx.player === 0) return;
  velocity.x = locomotionState.vx;
  velocity.z = locomotionState.vz;
  things.limit(Transform.x[ctx.player], Transform.z[ctx.player], velocity);
  locomotionState.vx = velocity.x;
  locomotionState.vz = velocity.z;
}

/** Place each existing player at the made world's start, preserving their own camera. */
function standInWorld(ctx: GameContext, entity: number, id: number): void {
  const made = things.world;
  if (!made) return;
  const { spawn } = made;
  physics.teleport(entity, startPosition.x, startPosition.y, startPosition.z);
  const facing = (spawn.facing * Math.PI) / 180;
  setYaw(entity, facing);
  const moving = ctx.net.role === 'solo' ? locomotionState : playerLocomotion(id);
  const camera = ctx.net.role === 'solo' ? ctx.camera : ctx.players.get(id)?.camera;
  if (moving) {
    moving.facing = facing;
    moving.yaw = facing - Math.PI;
  }
  if (camera) camera.look.yaw = facing - Math.PI;
}
