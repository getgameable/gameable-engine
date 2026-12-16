import { createCameraFacade, makeCameraState } from '../../camera';
import type { GameContext } from '../../defineGame';
import { createInputFacade } from '../../input';
import { makeLanes } from '../../inputLanes';

/**
 * Real input/camera facades without a running guest.
 *
 * @returns Mutable input lanes, output record and context.
 * @example const { ctx } = cameraFixture();
 */
export function cameraFixture() {
  const lanes = makeLanes();
  lanes.focused = true;
  const output = makeCameraState();
  const camera = createCameraFacade({
    camera: () => output,
    look: () => ({ yaw: 0, pitch: 0, sensitivity: 0.001 }),
    touch() {},
  });
  const ctx = {
    input: createInputFacade(() => lanes),
    camera,
    events: [],
    config: { viewportWidth: 1280, viewportHeight: 720 },
  } as unknown as GameContext;
  return { lanes, output, ctx };
}
