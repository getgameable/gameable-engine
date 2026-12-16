/** Browser-only wiring. Reusable locomotion and grips live in gameable/xr. */
import type { Engine } from 'gameable/core';
import { isDown, keyIndex } from 'gameable/input';
import type { EngineAdapterHandle } from 'gameable/host';
import { createRoomControls, type XrService } from 'gameable/xr';
import { Vector3 } from 'three/webgpu';

/** Bind controller and desktop grips to physics; discrete room actions go to the guest.
 * @example const room = bindRoom(engine, adapter, xr); room.update(1 / 60);
 */
export function bindRoom(
  engine: Engine,
  adapter: EngineAdapterHandle,
  xr: XrService,
  tell: (text: string) => void,
) {
  const physics = engine.get('physics');
  const at: [number, number, number] = [0, 0, 0];
  const aim: [number, number, number] = [0, 0, -1];
  const zero: [number, number, number] = [0, 0, 0];
  const objectAt = new Vector3();
  const forward = new Vector3();
  const propBodies = new Set<number>();
  const gripStart = [false, false];
  const grabKey = keyIndex('G');
  // GRAB is the second touch action declared in game.ts (USE, GRAB, RESTART).
  const touchGrabKey = keyIndex('TouchButton1');
  let desktopHeld = false;
  function isProp(body: number): boolean {
    // Resolve with the body's entity instead of assuming a body id equals an entity.
    const entity = adapter.entityOfBody(body);
    return propBodies.has(entity);
  }
  const controls = createRoomControls({
    context: engine.ctx,
    xr,
    floor: { minX: -3, maxX: 3, minZ: -3, maxZ: 3, y: 0, clearance: 0.35 },
    clear(point) {
      // Keep away from the host, pedestal, switches and the doorway panels.
      return (
        Math.hypot(point[0], point[2] + 1.5) > 0.65 &&
        !(Math.abs(point[0]) < 1 && Math.abs(point[2] - 0.5) < 0.65) &&
        !(Math.abs(point[0]) > 1 && Math.abs(point[2] + 0.5) < 0.55)
      );
    },
    pick(origin, direction) {
      const hit = physics.raycast(origin, direction, 2, 0xffff);
      return hit && isProp(hit.body) ? hit.body : 0;
    },
    move(body, position, rotation) {
      physics.setTransform(body, position, rotation, true);
    },
    release(body, velocity) {
      physics.setVelocity(body, velocity, zero);
    },
    pull(hand, start, position) {
      if (Math.abs(position[2] - start[2]) < 0.05) gripStart[hand] = false;
      if (Math.hypot(start[0] - 1.4, start[1] - 1.1, start[2] + 0.5) < 0.4) {
        if (!gripStart[hand] && position[2] - start[2] > 0.18) {
          gripStart[hand] = true;
          tell('pull:lever');
        }
      } else gripStart[hand] = false;
    },
  });
  const offPress = xr.on('press', (event) => {
    const o = event.origin,
      d = event.direction;
    for (const x of [-1.4, 1.4]) {
      const t = (-0.5 - o[2]) / d[2];
      if (t > 0 && t < 3 && Math.hypot(o[0] + d[0] * t - x, o[1] + d[1] * t - 1.1) < 0.35) {
        tell(x < 0 ? 'press:button' : 'pull:lever');
        event.handled = true;
        return;
      }
    }
  });
  const down = (e: KeyboardEvent): void => {
    if (e.code === 'KeyG') desktopHeld = true;
  };
  const up = (e: KeyboardEvent): void => {
    if (e.code === 'KeyG') desktopHeld = false;
  };
  const blur = (): void => {
    desktopHeld = false;
    controls.cancel();
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
  return {
    /** Register authored prop root entities after their first guest tick. */
    props(entities: readonly number[]): void {
      for (const entity of entities) propBodies.add(entity);
    },
    update(dt: number): void {
      if (xr.presenting) controls.update(dt);
      else {
        engine.camera.getWorldPosition(objectAt);
        engine.camera.getWorldDirection(forward);
        objectAt.addScaledVector(forward, 1);
        objectAt.toArray(at);
        forward.toArray(aim);
        const pad = engine.get('input').state.gamepads[0];
        controls.desktop(
          desktopHeld ||
            isDown(engine.get('input').state, grabKey) ||
            isDown(engine.get('input').state, touchGrabKey) ||
            (pad?.connected === true && (pad.buttons & (1 << 6)) !== 0),
          at,
          aim,
          dt,
        );
      }
    },
    cancel(): void {
      controls.cancel();
      gripStart.fill(false);
    },
    restart(): void {
      controls.cancel();
      gripStart.fill(false);
      tell('restart');
    },
    dispose(): void {
      controls.dispose();
      offPress();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    },
  };
}
