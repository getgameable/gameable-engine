import { actors, markMoved, setYaw, Transform, TRANSFORM_FLAGS, type GameContext } from 'gameable';
import { spawnCentreY } from '../heroDimensions';
import { START_HERE_MESSAGE, type StartHerePlacement } from '../startHereMessage';

const layers = { staticGeometry: true };
const centre = { x: 0, y: 0, z: 0 };
const placement: StartHerePlacement = { position: [0, 0, 0], facing: 0 };

/** Place the marker and hero at the surface in the fly camera's sights. */
export function placePlayerStart(ctx: GameContext, direction: typeof centre): boolean {
  const hero = ctx.player;
  const start = actors.named('playerStart');
  if (hero === 0 || !start) return false;
  const hit = ctx.physics.raycast(ctx.camera.state.position, direction, 200, layers, hero);
  if (!hit || hit.normal.y < 0.5) return false;

  // PlayerStart stores the capsule centre. World packages store the ground point.
  const { x, y, z } = hit.point;
  centre.x = x;
  centre.y = spawnCentreY(y);
  centre.z = z;
  // The camera looks down -Z at yaw zero. The hero faces +Z at yaw zero.
  const facing = ctx.camera.look.yaw + Math.PI;
  start.setPosition(ctx, centre);
  setYaw(start.entity, facing);
  Transform.x[hero] = centre.x;
  Transform.y[hero] = centre.y;
  Transform.z[hero] = centre.z;
  markMoved(hero, TRANSFORM_FLAGS.POSITION | TRANSFORM_FLAGS.TELEPORT);
  setYaw(hero, facing);
  ctx.physics.teleport(hero, centre.x, centre.y, centre.z, start.rotation);

  if (ctx.config.devMode) {
    placement.position[0] = x;
    placement.position[1] = y;
    placement.position[2] = z;
    placement.facing = (facing * 180) / Math.PI;
    ctx.net.send(START_HERE_MESSAGE, placement);
  }
  return true;
}
