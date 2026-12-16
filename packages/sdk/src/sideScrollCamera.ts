import type { GameContext } from './defineGame';
import type { Vec3 } from './types';

/**
 * Side view bounds refer to camera centre, in metres.
 *
 * @example const options: SideScrollCameraOptions = { minX: 0, maxX: 40 };
 */
export interface SideScrollCameraOptions {
  minX: number;
  maxX: number;
  minY?: number;
  maxY?: number;
  distance?: number;
  height?: number;
  lead?: number;
  deadZone?: number;
  smoothing?: number;
}
/** Create a fixed side view with soft directional lead and a vertical dead zone.
 * Call reset at init or respawn. All update scratch is owned by the rig.
 *
 * @param options Camera centre bounds and response.
 * @returns Reusable camera controller.
 * @example
 * const rig = sideScrollCamera({ minX: 0, maxX: 40 });
 * rig.reset({ x: 0, y: 1, z: 0 });
 * // In a system: rig.update(ctx, hero.position, movementOf(hero.entity)!.velocity);
 */
export function sideScrollCamera(options: SideScrollCameraOptions) {
  const {
    minX,
    maxX,
    minY = -Infinity,
    maxY = Infinity,
    distance = 14,
    height = 1,
    lead = 2,
    deadZone = 1.5,
    smoothing = 5,
  } = options;
  if (
    ![minX, maxX, distance, height, lead, deadZone, smoothing].every(Number.isFinite) ||
    minX > maxX ||
    minY > maxY ||
    Number.isNaN(minY) ||
    Number.isNaN(maxY) ||
    distance <= 0 ||
    lead < 0 ||
    deadZone < 0 ||
    smoothing <= 0
  )
    throw new Error('Invalid side scroll camera options');
  const position = { x: 0, y: 0, z: 0 };
  const target = { x: 0, y: 0, z: 0 };
  const aim = { x: 0, y: 0, z: 0 };
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  let ready = false,
    direction = 0;
  return {
    reset(point: Vec3): void {
      target.x = Math.max(minX, Math.min(maxX, point.x));
      target.y = Math.max(minY, Math.min(maxY, point.y + height));
      direction = 0;
      ready = true;
    },
    update(ctx: GameContext, point: Vec3, velocity: Readonly<Vec3>): void {
      if (!ready) this.reset(point);
      if (Math.abs(velocity.x) > 0.1) direction = Math.sign(velocity.x);
      const alpha = 1 - Math.exp(-smoothing * ctx.dt);
      const x = Math.max(minX, Math.min(maxX, point.x + direction * lead));
      const y = point.y + height;
      target.x += (x - target.x) * alpha;
      if (Math.abs(y - target.y) > deadZone)
        target.y += (y - Math.sign(y - target.y) * deadZone - target.y) * alpha;
      target.y = Math.max(minY, Math.min(maxY, target.y));
      target.z = point.z;
      position.x = target.x;
      position.y = target.y;
      position.z = point.z + distance;
      ctx.camera.set(position, rotation, 60);
      // set() detaches any previous target; reuse rig-owned scratch for lookAt.
      ctx.camera.state.target = aim;
      ctx.camera.lookAt(target);
    },
  };
}
