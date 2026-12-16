import { expect, it } from 'vitest';
import { createMockHost } from './mock-host';

it('provides shape-query defaults and optional scripted overrides', () => {
  const shape = { kind: 'sphere' as const, halfExtents: { x: 1, y: 1, z: 1 } };
  const position = { x: 0, y: 0, z: 0 };
  const rotation = { ...position, w: 1 };
  const filter = { layers: {}, solidOnly: true };
  const host = createMockHost();
  expect(host.shapeCast(shape, position, rotation, position, 10, filter)).toBeNull();
  expect(host.overlapShape(shape, position, rotation, filter, 16)).toEqual([]);
  expect(host.jointValue(1, 0)).toBeNull();
  const scripted = createMockHost({
    jointValue: (joint, axis) => joint + axis,
    overlapShape: () => [{ body: 1, entity: 2, point: position, depth: 0 }],
  });
  expect(scripted.jointValue(1, 2)).toBe(3);
  expect(scripted.overlapShape(shape, position, rotation, filter, 16)[0].entity).toBe(2);
});
