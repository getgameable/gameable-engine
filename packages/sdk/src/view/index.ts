import type { GameContext } from '../defineGame';
import { physics } from '../physics';
import { requireRuntime } from '../state';
import type { Vec3 } from '../types';
import { cameraFrustum, makeFrustum } from '../camera/frustum';
import { projectToScreen, rayFromCamera } from './projection';
import type { CursorHit, ScreenPoint, ScreenRay, Viewport } from './types';

export { projectToScreen, rayFromCamera, rayToGround } from './projection';
export type { CursorHit, ScreenPoint, ScreenRay, Viewport } from './types';

const ray: ScreenRay = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };

const unscaled = { x: 0, y: 0, width: 1, height: 1 };
const constrained = { x: 0, y: 0, width: 1, height: 1 };
const currentView: Viewport = { width: 1, height: 1, unscaled, constrained };
const viewFrustum = makeFrustum();

/**
 * Current guest view dimensions; a borrowed record, treated as read-only.
 * Hosts send a `resized` event on the first tick and after view resizes, so
 * dimensions are CSS pixels before the first update. Until that event arrives,
 * uses init dimensions divided by DPR when known, otherwise as given. The
 * current GameConfig carries no DPR, so init dimensions are used as given.
 * Input is client CSS coordinates: an embedded view also requires subtracting
 * its client offset in page code.
 *
 * @example const size = viewport(); console.log(size.width, size.height);
 */
export function viewport(): Viewport {
  const rt = requireRuntime(),
    size = rt.viewport;
  currentView.width = unscaled.width = size.width;
  currentView.height = unscaled.height = size.height;
  cameraFrustum(rt.camera, size.width, size.height, viewFrustum);
  constrained.x = viewFrustum.x;
  constrained.y = viewFrustum.y;
  constrained.width = viewFrustum.width;
  constrained.height = viewFrustum.height;
  return currentView;
}

/**
 * Ray through a screen point using this frame's camera and guest viewport.
 *
 * @example screenRay(ctx, ctx.input.mouse.x, ctx.input.mouse.y, ray);
 */
export function screenRay(ctx: GameContext, x: number, y: number, out: ScreenRay): boolean {
  return rayFromCamera(ctx.camera.state, viewport(), x, y, out);
}

/**
 * Project a world point using this frame's camera and guest viewport.
 *
 * @example worldToScreen(ctx, destination, labelPosition);
 */
export function worldToScreen(ctx: GameContext, point: Vec3, out: ScreenPoint): boolean {
  return projectToScreen(ctx.camera.state, viewport(), point, out);
}

/**
 * Raycast through the pointer and copy a hit into caller-owned storage.
 * Query is physics.raycast's layer mask; default distance is 500 metres.
 * This helper allocates nothing; physics.raycast's host/ABI may allocate its result.
 * False on an unusable camera or a miss, leaving out unchanged.
 *
 * @example if (hitUnderCursor(ctx, hit)) console.log(hit.entity);
 */
export function hitUnderCursor(
  ctx: GameContext,
  out: CursorHit,
  opts?: { maxDistance?: number; query?: Parameters<typeof physics.raycast>[3] },
): boolean {
  if (!screenRay(ctx, ctx.input.mouse.x, ctx.input.mouse.y, ray)) return false;
  const distance = opts?.maxDistance ?? 500;
  if (!(distance > 0) || !Number.isFinite(distance)) return false;
  const hit = physics.raycast(ray.origin, ray.direction, distance, opts?.query);
  if (hit === null) return false;
  out.point.x = hit.point.x;
  out.point.y = hit.point.y;
  out.point.z = hit.point.z;
  out.normal.x = hit.normal.x;
  out.normal.y = hit.normal.y;
  out.normal.z = hit.normal.z;
  out.entity = hit.entity;
  out.distance = hit.distance;
  return true;
}
