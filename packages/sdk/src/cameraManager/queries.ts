import type { GameContext } from '../defineGame';
import type { Vec3 } from '../types';
import type { physics } from '../physics';
import { makeCameraState } from '../camera';
import { viewport } from '../view';
import { projectToScreen, rayFromCamera } from '../view/projection';
import type { CursorHit, ScreenPoint, ScreenRay } from '../view/types';
import { CameraPostProcessControls } from './postProcess';
import { applyProjectionDefaults } from './projection';
import { copyPOV } from './blend';
import { copyViewSettings } from './viewSettings';

/**
 * Projection and hit queries use the owning seat's final nominal eye.
 *
 * @example manager.worldToScreen(ctx, destination, screenPoint);
 */
export abstract class CameraQueries extends CameraPostProcessControls {
  private readonly queryCamera = makeCameraState();
  private readonly queryRay: ScreenRay = {
    origin: { x: 0, y: 0, z: 0 },
    direction: { x: 0, y: 0, z: -1 },
  };
  /** Adjust projected pixels; false rejects the point. Re-register callbacks during init. */
  onProjectWorldToScreen?: (point: ScreenPoint) => unknown;
  /**
   * Ray through an arbitrary pixel in this seat's view.
   *
   * @param _ctx
   * @param x
   * @param y
   * @param out
   * @example manager.screenRay(ctx, 400, 300, ray);
   */
  screenRay(_ctx: GameContext, x: number, y: number, out: ScreenRay): boolean {
    return rayFromCamera(this.queryView(), viewport(), x, y, out);
  }
  /**
   * World projection with view-axis depth and an optional controller adjustment hook.
   *
   * @param _ctx
   * @param point
   * @param out
   * @example manager.worldToScreen(ctx, target, screen);
   */
  worldToScreen(_ctx: GameContext, point: Vec3, out: ScreenPoint): boolean {
    if (!projectToScreen(this.queryView(), viewport(), point, out)) return false;
    if (this.onProjectWorldToScreen?.(out) === false) {
      out.visible = false;
      return false;
    }
    return true;
  }
  /**
   * Physics hit through any screen pixel; false leaves the output unchanged.
   *
   * @param ctx
   * @param x
   * @param y
   * @param out
   * @param options
   * @param options.maxDistance
   * @param options.query
   * @example manager.getHitResultAtScreenPosition(ctx, 400, 300, hit);
   */
  getHitResultAtScreenPosition(
    ctx: GameContext,
    x: number,
    y: number,
    out: CursorHit,
    options?: { maxDistance?: number; query?: Parameters<typeof physics.raycast>[3] },
  ): boolean {
    if (!this.screenRay(ctx, x, y, this.queryRay)) return false;
    const distance = options?.maxDistance ?? 500;
    if (!Number.isFinite(distance) || distance <= 0) return false;
    const hit = ctx.physics.raycast(
      this.queryRay.origin,
      this.queryRay.direction,
      distance,
      options?.query,
    );
    if (!hit) return false;
    out.entity = hit.entity;
    out.distance = hit.distance;
    out.point.x = hit.point.x;
    out.point.y = hit.point.y;
    out.point.z = hit.point.z;
    out.normal.x = hit.normal.x;
    out.normal.y = hit.normal.y;
    out.normal.z = hit.normal.z;
    return true;
  }
  /**
   * Cursor convenience over arbitrary-pixel hit queries.
   *
   * @param ctx
   * @param out
   * @param options
   * @param options.maxDistance
   * @param options.query
   * @example manager.hitUnderCursor(ctx, hit);
   */
  hitUnderCursor(
    ctx: GameContext,
    out: CursorHit,
    options?: { maxDistance?: number; query?: Parameters<typeof physics.raycast>[3] },
  ): boolean {
    return this.getHitResultAtScreenPosition(
      ctx,
      ctx.input.mouse.x,
      ctx.input.mouse.y,
      out,
      options,
    );
  }
  private queryView() {
    const c = this.queryCamera;
    copyViewSettings(c, this.state.incoming);
    copyPOV(c, this.state.final);
    c.mode = 'free';
    c.follow = undefined;
    c.armLength = 0;
    c.target = undefined;
    applyProjectionDefaults(c, this.state.projection);
    return c;
  }
}
