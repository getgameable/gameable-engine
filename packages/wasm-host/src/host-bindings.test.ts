import { expect, it } from 'vitest';
import { createMockHost } from '@gameable/test-harness';
import { hostBindings } from './host-bindings';

it('lowers new query misses to WIT options and copies overlap lists', () => {
  const host = createMockHost();
  const queries = hostBindings(host)['gameable:engine/physics-query'];
  const shape = { kind: 'sphere' as const, halfExtents: { x: 1, y: 1, z: 1 } };
  const p = { x: 0, y: 0, z: 0 };
  const q = { ...p, w: 1 };
  const filter = { layers: {}, solidOnly: true };
  expect(queries.shapeCast(shape, p, q, p, 1, filter)).toBeUndefined();
  expect(queries.jointValue(1, 0)).toBeUndefined();
  const hits = [{ body: 2, entity: 3, point: p, depth: 0 }];
  host.overlapShape = () => hits;
  host.jointValue = () => 2;
  expect(queries.overlapShape(shape, p, q, filter, 2)).toEqual(hits);
  expect(queries.overlapShape(shape, p, q, filter, 2)).not.toBe(hits);
  expect(queries.jointValue(1, 0)).toBe(2);
});
