import { expect, it } from 'vitest';
import { createTopDownCamera } from './index';
import { cameraFixture } from './testSupport';

const nodeEnv = globalThis as unknown as {
  gc?: () => void;
  process?: { memoryUsage: () => { heapUsed: number } };
};
function heapUsed(): number {
  nodeEnv.gc?.();
  return nodeEnv.process?.memoryUsage().heapUsed ?? 0;
}

it('updates through real camera/input facades without per-tick allocation', () => {
  const { ctx, lanes } = cameraFixture();
  const rig = createTopDownCamera({ edgePan: true });
  lanes.mouse.buttons = 4;
  lanes.mouse.dx = 1;
  lanes.mouse.dy = 1;
  for (let i = 0; i < 20_000; i++) rig.update(ctx, 1 / 60);
  const growth: number[] = [];
  for (let w = 0; w < 5; w++) {
    const before = heapUsed();
    for (let i = 0; i < 20_000; i++) rig.update(ctx, 1 / 60);
    growth.push(heapUsed() - before);
  }
  growth.sort((a, b) => a - b);
  expect(growth[2]).toBeLessThan(100_000);
});
