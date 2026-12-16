import { expect, it, vi } from 'vitest';
import { Group, Scene } from 'three/webgpu';
import type { EngineContext } from '@gameable/core';
import type { XrService } from './module';
import { createRoomControls } from './roomControls';

function boot(clear = true) {
  const controllers = [new Group(), new Group()];
  controllers[0].position.set(0, 1, 0);
  controllers[1].position.set(0.5, 1, 0);
  const source = (handedness: string) => ({
    handedness,
    gamepad: { axes: [0, 0, 0, 0], buttons: [{ pressed: false }, { pressed: false }] },
  });
  const sources = [source('left'), source('right')];
  const session = { inputSources: sources };
  let live = true;
  const scene = new Scene();
  scene.add(...controllers);
  const xr = { mode: 'vr', presenting: true, teleportTo: vi.fn() } as unknown as XrService;
  const context = {
    scene,
    renderer: {
      xr: {
        getSession: () => (live ? session : null),
        getController: (i: number) => controllers[i],
      },
    },
  } as unknown as EngineContext;
  const release = vi.fn(),
    move = vi.fn();
  const controls = createRoomControls({
    context,
    xr,
    floor: { minX: -5, maxX: 5, minZ: -5, maxZ: 5, clearance: 0.3, y: 0 },
    clear: () => clear,
    pick: (origin) => (origin[0] < 0.25 ? 10 : 11),
    move,
    release,
  });
  return {
    controls,
    controllers,
    sources,
    xr,
    release,
    move,
    scene,
    disconnect: () => {
      live = false;
    },
  };
}
it('commits one valid arc landing only on stick release and shows validity', () => {
  const h = boot();
  h.sources[0].gamepad.axes[3] = -1;
  h.controls.update(0.01);
  h.controls.update(0.01);
  expect(h.xr.teleportTo).not.toHaveBeenCalled();
  expect(h.scene.children.at(-1)?.visible).toBe(true);
  h.sources[0].gamepad.axes[3] = 0;
  h.controls.update(0.01);
  h.controls.update(0.01);
  expect(h.xr.teleportTo).toHaveBeenCalledTimes(1);
  h.controls.dispose();
});
it('rejects invalid landings and cancels an aim on tracking loss', () => {
  const h = boot(false);
  h.sources[0].gamepad.axes[3] = -1;
  h.controls.update(0.01);
  h.sources[0].gamepad.axes[3] = 0;
  h.controls.update(0.01);
  expect(h.xr.teleportTo).not.toHaveBeenCalled();
  h.sources[0].gamepad.axes[3] = -1;
  h.controls.update(0.01);
  h.disconnect();
  h.controls.update(0.01);
  expect(h.scene.children.at(-1)?.visible).toBe(false);
  expect(h.xr.teleportTo).not.toHaveBeenCalled();
  h.controls.dispose();
});
it('grabs with both hands, moves held bodies and throws on grip release', () => {
  const h = boot();
  h.sources[0].gamepad.buttons[1].pressed = true;
  h.sources[1].gamepad.buttons[1].pressed = true;
  h.controls.update(0.01);
  expect(h.move).toHaveBeenCalledTimes(2);
  h.controllers[0].position.x += 0.02;
  h.controllers[1].position.x += 0.03;
  h.controls.update(0.01);
  h.sources[0].gamepad.buttons[1].pressed = false;
  h.sources[1].gamepad.buttons[1].pressed = false;
  h.controls.update(0.01);
  expect(h.release).toHaveBeenCalledTimes(2);
  expect(h.release.mock.calls.map((call) => call[0] as number)).toEqual([10, 11]);
  h.controls.dispose();
});

it('drops without stale throw velocity on tracking loss or restart', () => {
  const h = boot();
  h.sources[0].gamepad.buttons[1].pressed = true;
  h.controls.update(0.01);
  h.controllers[0].position.x += 0.1;
  h.controls.update(0.01);
  h.disconnect();
  h.controls.update(0.01);
  expect(h.release).toHaveBeenCalledWith(10, [0, 0, 0]);
  h.controls.dispose();
});
it('shares the grab and throw path with a desktop hold', () => {
  const h = boot();
  Object.assign(h.xr, { presenting: false });
  h.controls.desktop(true, [0, 1, 0], [0, 0, -1], 0.01);
  h.controls.desktop(true, [0.02, 1, 0], [0, 0, -1], 0.01);
  h.controls.desktop(false, [0.02, 1, 0], [0, 0, -1], 0.01);
  expect(h.release).toHaveBeenCalledWith(10, [2, 0, 0]);
  h.controls.dispose();
});

it('requires grip release after restart before acquiring another prop', () => {
  const h = boot();
  h.sources[0].gamepad.buttons[1].pressed = true;
  h.controls.update(0.01);
  h.controls.cancel();
  h.move.mockClear();
  h.controls.update(0.01);
  expect(h.move).not.toHaveBeenCalled();
  h.sources[0].gamepad.buttons[1].pressed = false;
  h.controls.update(0.01);
  h.sources[0].gamepad.buttons[1].pressed = true;
  h.controls.update(0.01);
  expect(h.move).toHaveBeenCalledOnce();
  h.controls.dispose();
});
