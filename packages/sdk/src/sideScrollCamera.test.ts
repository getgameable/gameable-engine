import { expect, it } from 'vitest';
import { sideScrollCamera } from './sideScrollCamera';
import type { GameContext } from './defineGame';

it('holds the vertical dead zone, leads softly, clamps and resets', () => {
  const position = { x: 0, y: 0, z: 0 };
  const ctx = {
    dt: 1 / 60,
    camera: {
      state: { target: undefined },
      set(p: typeof position) {
        Object.assign(position, p);
      },
      lookAt() {},
    },
  } as unknown as GameContext;
  const rig = sideScrollCamera({ minX: 0, maxX: 10, minY: 0, maxY: 5 });
  const point = { x: 2, y: 1, z: 0 },
    velocity = { x: 5, y: 0, z: 0 };
  rig.reset(point);
  rig.update(ctx, point, velocity);
  expect(position.x).toBeGreaterThan(2);
  expect(position.x).toBeLessThan(4);
  expect(position.y).toBe(2);
  point.y = 2;
  rig.update(ctx, point, velocity);
  expect(position.y).toBe(2);
  point.x = 100;
  point.y = 100;
  for (let i = 0; i < 300; i++) rig.update(ctx, point, velocity);
  expect(position.x).toBeLessThanOrEqual(10);
  expect(position.y).toBeLessThanOrEqual(5);
  rig.reset({ x: -100, y: 0, z: 0 });
  rig.update(ctx, { x: -100, y: 0, z: 0 }, velocity);
  expect(position.x).toBe(0);
});
it('rejects reversed bounds and invalid response settings', () => {
  expect(() => sideScrollCamera({ minX: 2, maxX: 1 })).toThrow();
  expect(() => sideScrollCamera({ minX: 0, maxX: 1, deadZone: -1 })).toThrow();
});
