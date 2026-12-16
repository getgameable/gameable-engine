import { afterEach, expect, it, vi } from 'vitest';
import { hostMoveQuery } from './hostQuery';
import { physics } from '../physics';
const capsule = { radius: 0.35, halfHeight: 0.55 };
const origin = { x: 0, y: 1, z: 0 };
afterEach(() => vi.restoreAllMocks());
it.each([
  [
    { x: 0.3, y: 1.2, z: 0 },
    { x: -1, y: 0, z: 0 },
  ],
  [
    { x: 0, y: 0.2, z: 0 },
    { x: 0, y: 1, z: 0 },
  ],
  [
    { x: 0, y: 1, z: 0 },
    { x: 1, y: 0, z: 0 },
  ],
])('derives a finite push-out normal for contact %j', (point, normal) => {
  const overlap = vi
    .spyOn(physics, 'overlapCapsule')
    .mockReturnValue([{ entity: 2, body: 2, point, depth: 0.1 }]);
  const mask = { staticGeometry: true };
  const q = hostMoveQuery(1, capsule, mask);
  expect(q.overlap(origin)[0]).toMatchObject({ entity: 2, depth: 0.1, normal });
  expect(overlap.mock.calls[0].slice(4)).toEqual([64, mask, 1]);
});
it('copies borrowed sweep records, normalizes time and excludes self on all probes', () => {
  const raw = {
    body: 2,
    entity: 2,
    distance: 1,
    point: { x: 0, y: 0, z: 1 },
    normal: { x: 0, y: 0, z: -1 },
  };
  const cast = vi.spyOn(physics, 'capsuleCast').mockReturnValue(raw);
  const ray = vi.spyOn(physics, 'raycast').mockReturnValue(raw);
  const box = vi.spyOn(physics, 'boxCast').mockReturnValue(raw);
  const q = hostMoveQuery(1, capsule),
    delta = { x: 0, y: 0, z: 2 };
  const hit = q.sweep(origin, delta)!;
  expect(hit.time).toBe(0.5);
  raw.normal.z = 1;
  expect(hit.normal.z).toBe(-1);
  q.sweepCapsule!(origin, delta, { radius: 0.2, halfHeight: 0.1 });
  expect(cast.mock.calls.at(-1)?.slice(1, 3)).toEqual([0.2, 0.1]);
  q.raycast!(origin, delta);
  q.sweepFloorBox!(origin, delta, 0.3, 0.5, true);
  expect(ray.mock.calls[0].at(-1)).toBe(1);
  expect(box.mock.calls[0].at(-1)).toBe(1);
  cast.mockReturnValue(null);
  expect(q.sweep(origin, delta)).toBeNull();
});
it('reuses contact storage and ignores self and nonpenetrating contacts', () => {
  const raw = [
    { body: 1, entity: 1, point: origin, depth: 1 },
    { body: 2, entity: 2, point: origin, depth: 0.1 },
  ];
  vi.spyOn(physics, 'overlapCapsule').mockReturnValue(raw);
  const q = hostMoveQuery(1, capsule);
  const first = q.overlap(origin),
    contact = first[0];
  expect(first).toHaveLength(1);
  expect(q.overlap(origin)[0]).toBe(contact);
  raw.length = 0;
  expect(q.overlap(origin)).toBe(first);
  expect(first).toHaveLength(0);
});
it.each([0, 1e-4, 1.01e-4])(
  'marks only near-zero sweeps with a matching starting penetration (%s m)',
  (distance) => {
    const raw = { body: 2, entity: 2, distance, point: origin, normal: { x: -1, y: 0, z: 0 } };
    vi.spyOn(physics, 'capsuleCast').mockReturnValue(raw);
    vi.spyOn(physics, 'boxCast').mockReturnValue(raw);
    vi.spyOn(physics, 'overlapCapsule').mockReturnValue([
      { body: 3, entity: 3, point: origin, depth: 0.5 },
      { body: 2, entity: 2, point: origin, depth: 0.15 },
    ]);
    vi.spyOn(physics, 'overlapBox').mockReturnValue([
      { body: 2, entity: 2, point: origin, depth: 0.15 },
    ]);
    const query = hostMoveQuery(1, capsule);
    const expected = { startPenetrating: distance <= 1e-4, depth: distance <= 1e-4 ? 0.15 : 0 };
    expect(query.sweep(origin, { x: 1, y: 0, z: 0 })).toMatchObject(expected);
    expect(query.sweepFloorBox!(origin, { x: 1, y: 0, z: 0 }, 0.3, 0.5, false)).toMatchObject(
      expected,
    );
  },
);
it('leaves a zero-distance touching sweep nonpenetrating', () => {
  vi.spyOn(physics, 'capsuleCast').mockReturnValue({
    body: 2,
    entity: 2,
    distance: 0,
    point: origin,
    normal: { x: -1, y: 0, z: 0 },
  });
  vi.spyOn(physics, 'overlapCapsule').mockReturnValue([
    { body: 2, entity: 2, point: origin, depth: 0 },
  ]);
  expect(hostMoveQuery(1, capsule).sweep(origin, { x: 1, y: 0, z: 0 })).toMatchObject({
    startPenetrating: false,
    depth: 0,
  });
});

it.each([0, 2])('does not merge different bodies sharing entity %s', (entity) => {
  vi.spyOn(physics, 'capsuleCast').mockReturnValue({
    body: 10,
    entity,
    distance: 0,
    point: origin,
    normal: { x: 0, y: 1, z: 0 },
  });
  vi.spyOn(physics, 'overlapCapsule').mockReturnValue([
    { body: 11, entity, point: origin, depth: 0.5 },
  ]);
  const query = hostMoveQuery(1, capsule);
  expect(query.sweep(origin, { x: 1, y: 0, z: 0 })).toMatchObject({
    startPenetrating: false,
    depth: 0,
  });
});
