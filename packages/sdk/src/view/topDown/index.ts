import { Transform } from '../../ecs';
import type { GameContext } from '../../defineGame';
import type { Vec3 } from '../../types';
import { topDownEye } from './geometry';
import type { TopDownCamera, TopDownCameraOptions, TopDownCameraState } from './types';

export { topDownEye, topDownForward } from './geometry';
export type { TopDownCamera, TopDownCameraOptions, TopDownCameraState } from './types';

type SavedState = TopDownCameraState & {
  followEntity: number;
  viewportWidth: number;
  viewportHeight: number;
};

/**
 * Fixed-tilt perspective camera with keys, middle/touch drag, pinch and optional edge pan.
 * Keep rig.state in snapshots; restore with Object.assign(rig.state, saved).
 * Do not also declare player.camera: its host camera takes precedence.
 *
 * @param options Controls and distance/focus limits.
 * @returns A rig to update once per tick.
 * @example
 * const rig = createTopDownCamera({ distance: 14 });
 * defineGame({ systems: [(ctx) => rig.update(ctx, ctx.dt)] });
 */
export function createTopDownCamera(options: TopDownCameraOptions = {}): TopDownCamera {
  const min = options.minDistance ?? 6;
  const max = options.maxDistance ?? 40;
  const pitch = options.pitch ?? (55 * Math.PI) / 180;
  const fov = options.fovYDeg ?? 45;
  const speed = options.panSpeed ?? 10;
  const margin = options.edgeMarginPx ?? 24;
  const rotate = options.rotateStep ?? Math.PI / 2;
  const zoom = options.zoomStep ?? 0.1;
  const distance = options.distance ?? 14;
  for (const n of [min, max, pitch, fov, speed, margin, rotate, zoom, distance])
    if (!Number.isFinite(n)) throw new Error('Invalid top-down camera setting');
  if (
    min <= 0 ||
    max < min ||
    pitch <= 0 ||
    pitch > Math.PI / 2 ||
    fov <= 0 ||
    fov >= 180 ||
    speed < 0 ||
    margin < 0 ||
    rotate < 0 ||
    zoom < 0
  )
    throw new Error('Invalid top-down camera setting');
  const bounds = options.bounds;
  if (bounds) {
    for (let i = 0; i < 2; i++)
      if (
        !Number.isFinite(bounds.min[i]) ||
        !Number.isFinite(bounds.max[i]) ||
        bounds.min[i] > bounds.max[i]
      )
        throw new Error('Invalid top-down camera bounds');
  }
  const keys = options.keys;
  const eye = { x: 0, y: 0, z: 0 };
  const rotation = { x: 0, y: 0, z: 0, w: 1 };
  const rig = {
    state: {
      focus: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch,
      distance: Math.max(min, Math.min(max, distance)),
      fovYDeg: fov,
      followEntity: 0,
      viewportWidth: 0,
      viewportHeight: 0,
    } as SavedState,
    update(ctx: GameContext, dt: number): void {
      const s = rig.state;
      const input = ctx.input;
      for (let i = 0; i < ctx.events.length; i++) {
        const event = ctx.events[i];
        if (event.tag !== 'resized') continue;
        s.viewportWidth = event.val.width;
        s.viewportHeight = event.val.height;
      }
      if (input.focused) {
        rig.rotate(
          ((input.isDown(keys?.rotateRight ?? 'E') ? 1 : 0) -
            (input.isDown(keys?.rotateLeft ?? 'Q') ? 1 : 0)) *
            rotate *
            dt,
        );
        let x =
          (input.isDown(keys?.right ?? 'D') || (!keys?.right && input.isDown('ArrowRight'))
            ? 1
            : 0) -
          (input.isDown(keys?.left ?? 'A') || (!keys?.left && input.isDown('ArrowLeft')) ? 1 : 0);
        let z =
          (input.isDown(keys?.up ?? 'W') || (!keys?.up && input.isDown('ArrowUp')) ? 1 : 0) -
          (input.isDown(keys?.down ?? 'S') || (!keys?.down && input.isDown('ArrowDown')) ? 1 : 0);
        const mouse = input.mouse;
        const width = s.viewportWidth || ctx.config.viewportWidth;
        const height = s.viewportHeight || ctx.config.viewportHeight;
        if (
          options.edgePan &&
          !input.touch.active &&
          !mouse.locked &&
          width > 0 &&
          height > 0 &&
          mouse.x >= 0 &&
          mouse.x <= width &&
          mouse.y >= 0 &&
          mouse.y <= height
        ) {
          x += mouse.x < margin ? -1 : mouse.x > width - margin ? 1 : 0;
          z += mouse.y < margin ? 1 : mouse.y > height - margin ? -1 : 0;
        }
        const length = Math.hypot(x, z);
        const step = (speed * (s.distance / 10) * dt) / Math.max(1, length);
        let dx = x * step;
        let dz = z * step;
        // Drag grabs the ground. Pixel travel scales with the visible vertical span.
        if ((mouse.buttons & 4) !== 0 || (input.touch.active && (mouse.buttons & 1) !== 0)) {
          const metres =
            (2 * s.distance * Math.tan((s.fovYDeg * Math.PI) / 360)) / Math.max(1, height);
          dx -= mouse.dx * metres;
          dz += (mouse.dy * metres) / Math.sin(s.pitch);
        }
        if (dx !== 0 || dz !== 0) rig.pan(dx, dz);
        if (mouse.wheel !== 0) rig.zoom((1 + zoom) ** mouse.wheel);
        const pinch = input.touch.pinch;
        if (pinch !== 1) rig.zoom(1 / pinch);
      }
      if (s.followEntity) {
        s.focus.x = Transform.x[s.followEntity];
        s.focus.y = Transform.y[s.followEntity];
        s.focus.z = Transform.z[s.followEntity];
      }
      clamp();
      topDownEye(s, eye);
      ctx.camera.set(eye, rotation, s.fovYDeg);
      ctx.camera.lookAt(s.focus);
    },
    focusOn(point: Vec3): void {
      const s = rig.state;
      s.followEntity = 0;
      s.focus.x = point.x;
      s.focus.y = point.y;
      s.focus.z = point.z;
      clamp();
    },
    follow(entity: number): void {
      rig.state.followEntity = entity;
    },
    pan(dx: number, dz: number): void {
      const s = rig.state;
      if (dx !== 0 || dz !== 0) s.followEntity = 0;
      const sin = Math.sin(s.yaw),
        cos = Math.cos(s.yaw);
      s.focus.x += dx * cos - dz * sin;
      s.focus.z -= dx * sin + dz * cos;
      clamp();
    },
    rotate(dYaw: number): void {
      rig.state.yaw += dYaw;
    },
    zoom(factor: number): void {
      if (factor > 0)
        rig.state.distance = Math.max(min, Math.min(max, rig.state.distance * factor));
    },
  };
  /** Clamp saved distance and world focus in place. */
  function clamp(): void {
    const s = rig.state;
    s.distance = Math.max(min, Math.min(max, s.distance));
    if (!bounds) return;
    s.focus.x = Math.max(bounds.min[0], Math.min(bounds.max[0], s.focus.x));
    s.focus.z = Math.max(bounds.min[1], Math.min(bounds.max[1], s.focus.z));
  }
  clamp();
  return rig;
}
