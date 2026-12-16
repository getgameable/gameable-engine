import {
  BufferAttribute,
  BufferGeometry,
  Line,
  LineBasicMaterial,
  Quaternion,
  Vector3,
} from 'three/webgpu';
import type { EngineContext } from '@gameable/core';
import type { XrService } from './module.js';
import { createGrabTracker } from './grab.js';
import { teleportArc, teleportValid, type TeleportFloor } from './teleport.js';
import type { Vec3 } from './views.js';

/**
 * Physics and authored-floor hooks for a VR room, also usable from a desktop ray.
 *
 * @example const controls = createRoomControls({ ...hooks, context: engine.ctx, xr: engine.get('xr'), floor });
 */
export interface RoomControlsOptions {
  context: EngineContext;
  xr: XrService;
  floor: TeleportFloor;
  clear(at: Vec3): boolean;
  /**
   * Nearest grabbable within reach of a ray, or zero.
   */
  pick(origin: Vec3, direction: Vec3): number;
  /**
   * Move a held body; callbacks borrow arrays only for the duration of the call.
   */
  move(body: number, at: Vec3, rotation: readonly [number, number, number, number]): void;
  release(body: number, velocity: Vec3): void;
  /**
   * A pull gesture while gripping empty space (start and current hand positions).
   */
  pull?(hand: number, start: Vec3, at: Vec3): void;
}

/**
 * Arc preview, release-to-teleport, exclusive hand grips and throw velocity.
 * Call update once per rendered frame, and cancel on restart/session loss.
 *
 * @param options Host context, XR service and authored physics hooks.
 * @returns Room input lifecycle and desktop input adapter.
 * @example controls.update(1 / 72); controls.dispose();
 */
export function createRoomControls(options: RoomControlsOptions) {
  const { context: ctx, xr } = options;
  const grabs = createGrabTracker();
  const clear = (at: Vec3): boolean => options.clear(at);
  const points = new Float32Array(99);
  const geometry = new BufferGeometry();
  const attribute = new BufferAttribute(points, 3);
  geometry.setAttribute('position', attribute);
  const material = new LineBasicMaterial({ color: 0x74ecc6 });
  const arc = new Line(geometry, material);
  arc.frustumCulled = false;
  arc.visible = false;
  ctx.scene.add(arc);
  const origin: [number, number, number] = [0, 0, 0];
  const direction: [number, number, number] = [0, 0, -1];
  const landing: [number, number, number] = [0, 0, 0];
  const velocity: [number, number, number] = [0, 0, 0];
  const rotation: [number, number, number, number] = [0, 0, 0, 1];
  const starts: [number, number, number][] = [
    [0, 0, 0],
    [0, 0, 0],
  ];
  const held = [false, false];
  const blocked = [false, false];
  const tracked = [false, false];
  const position = new Vector3();
  const forward = new Vector3();
  const quat = new Quaternion();
  let aiming = false;
  let valid = false;

  /** Release ownership, discarding velocity when cancelled. */
  function drop(hand: number, cancelled = false): void {
    if (cancelled) {
      blocked[hand] ||= held[hand];
      grabs.move(hand, origin, 0);
    }
    const body = grabs.release(hand, velocity);
    if (body) options.release(body, velocity);
    held[hand] = false;
  }
  /** Advance one hand through press, hold and release. */
  function grip(hand: number, down: boolean, dt: number): void {
    if (blocked[hand]) {
      if (!down) blocked[hand] = false;
      return;
    }
    if (down && !held[hand]) {
      const body = options.pick(origin, direction);
      if (body) grabs.take(hand, body, origin);
      for (let k = 0; k < 3; k++) starts[hand][k] = origin[k];
    }
    if (down) {
      grabs.move(hand, origin, dt);
      const body = grabs.held(hand);
      if (body) options.move(body, origin, rotation);
      else options.pull?.(hand, starts[hand], origin);
    } else if (held[hand]) drop(hand);
    held[hand] = down;
  }
  /** Drop active props and hide the teleport preview. */
  function cancel(): void {
    drop(0, true);
    drop(1, true);
    aiming = valid = arc.visible = false;
  }
  return {
    /**
     * A desktop or touch hold uses the same ownership and throw path.
     *
     * @param down Whether grab is held.
     * @param at Hand anchor on the view ray.
     * @param aim View ray direction.
     * @param dt Seconds since the preceding sample.
     */
    desktop(down: boolean, at: Vec3, aim: Vec3, dt: number): void {
      if (xr.presenting) return;
      for (let k = 0; k < 3; k++) {
        origin[k] = at[k];
        direction[k] = aim[k];
      }
      rotation[0] = rotation[1] = rotation[2] = 0;
      rotation[3] = 1;
      grip(0, down, dt);
    },
    update(dt: number): void {
      const session = ctx.renderer.xr.getSession();
      if (!session || xr.mode !== 'vr') {
        cancel();
        return;
      }
      tracked.fill(false);
      let stickForward = false;
      let leftFound = false;
      for (let i = 0; i < session.inputSources.length; i++) {
        const source = session.inputSources[i];
        if (source.handedness !== 'left' && source.handedness !== 'right') continue;
        const hand = source.handedness === 'left' ? 0 : 1;
        const controller = ctx.renderer.xr.getController(i);
        if (!controller.visible) continue;
        tracked[hand] = true;
        controller.getWorldPosition(position);
        controller.getWorldQuaternion(quat);
        forward.set(0, 0, -1).applyQuaternion(quat);
        position.toArray(origin);
        forward.toArray(direction);
        quat.toArray(rotation);
        grip(hand, source.gamepad?.buttons[1]?.pressed === true, dt);
        if (hand === 0) {
          leftFound = true;
          stickForward = (source.gamepad?.axes[3] ?? 0) < -0.65;
          if (stickForward) {
            aiming = true;
            const end = teleportArc(points, origin, direction, options.floor.y);
            valid = false;
            if (end >= 0) {
              for (let k = 0; k < 3; k++) landing[k] = points[end * 3 + k];
              valid = teleportValid(landing, options.floor, clear);
            }
            geometry.setDrawRange(0, end >= 0 ? end + 1 : points.length / 3);
            attribute.needsUpdate = true;
            material.color.setHex(valid ? 0x74ecc6 : 0xff7ab8);
            arc.visible = true;
          }
        }
      }
      for (let hand = 0; hand < 2; hand++) if (!tracked[hand]) drop(hand, true);
      if (!leftFound) {
        aiming = valid = arc.visible = false;
      } else if (!stickForward && aiming) {
        if (valid && teleportValid(landing, options.floor, clear)) {
          cancel();
          xr.teleportTo(landing);
        }
        aiming = valid = arc.visible = false;
      }
    },
    cancel,
    dispose(): void {
      cancel();
      arc.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
