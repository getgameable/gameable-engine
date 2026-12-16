import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { stepActorAttachments } from '../../attachment';
import { runWorld } from '../world/testHelpers';
import { spline, splineOf } from './spline';

const origin = { x: 0, y: 0, z: 0 };
const line = defineActor('SplineTestLine', {
  components: {
    root: scene(),
    path: spline(
      [
        [0, 0, 0],
        [3, 0, 0],
        [3, 4, 0],
      ],
      { curve: 'linear', offset: [0, 0, 2] },
    ),
  },
});
it('linear lengths sum segments and queries follow rotation, offset and parent movement', () => {
  const run = runWorld({
    init(ctx) {
      const actor = spawnActor(ctx, line, { position: { x: 10, y: 0, z: 0 }, yaw: 90 });
      const path = splineOf(actor, 'path'),
        out = { ...origin };
      expect(path.length).toBeCloseTo(7);
      path.pointAt(0, out);
      expect(out.x).toBeCloseTo(12);
      expect(out.z).toBeCloseTo(0);
      path.pointAt(path.length, out);
      expect(out.x).toBeCloseTo(12);
      expect(out.y).toBeCloseTo(4);
      expect(out.z).toBeCloseTo(-3);
      for (const d of [0, 0.5, 2.99, 3.5, 6.99, 7]) {
        path.pointAt(d, out);
        expect(path.closestDistance(out)).toBeCloseTo(d, 2);
        path.directionAt(d, out);
        expect(Math.hypot(out.x, out.y, out.z)).toBeCloseTo(1);
      }
      actor.setPosition(ctx, { x: 20, y: 0, z: 0 });
      stepActorAttachments();
      expect(path.pointAt(-1, out).x).toBeCloseTo(22);
      expect(path.pointAt(100, out).y).toBeCloseTo(4);
      expect(() => splineOf(actor, 'root')).toThrow(/Not a spline/);
    },
  });
  expect(run.host.log_).toEqual([]);
});

const closed = defineActor('SplineTestClosed', {
  components: {
    root: spline(
      [
        [0, 0, 0],
        [3, 0, 0],
        [3, 4, 0],
      ],
      { curve: 'linear', closed: true },
    ),
  },
});
it('closed paths include the closing segment and wrap positive and negative distances', () => {
  runWorld({
    init(ctx) {
      const actor = spawnActor(ctx, closed, { position: origin });
      const path = splineOf(actor, 'root'),
        a = { ...origin },
        b = { ...origin };
      expect(path.length).toBeCloseTo(12);
      expect(path.pointAt(12, a)).toEqual(origin);
      path.pointAt(-1, a);
      path.pointAt(11, b);
      expect(a).toEqual(b);
      path.pointAt(13, a);
      path.pointAt(1, b);
      expect(a).toEqual(b);
    },
  });
});

const controls = [
  [0, 0, 0],
  [2, 1, 0],
  [4, -1, 2],
  [6, 0, 0],
] as const;
const curve = defineActor('SplineTestCurve', { components: { root: spline(controls) } });
it('Catmull-Rom passes through every authored point and distance queries invert within a centimetre', () => {
  runWorld({
    init(ctx) {
      const path = splineOf(spawnActor(ctx, curve, { position: origin }), 'root');
      const out = { ...origin };
      for (const [x, y, z] of controls) {
        path.pointAt(path.closestDistance({ x, y, z }), out);
        expect(out.x).toBeCloseTo(x, 5);
        expect(out.y).toBeCloseTo(y, 5);
        expect(out.z).toBeCloseTo(z, 5);
      }
      for (let d = 0.1; d < path.length; d += 0.13) {
        path.pointAt(d, out);
        expect(Math.abs(path.closestDistance(out) - d)).toBeLessThan(0.01);
      }
    },
  });
});

const scaled = defineActor('SplineTestScale', {
  components: {
    root: scene({ scale: [2, 3, 1] }),
    path: spline(
      [
        [0, 0, 0],
        [3, 4, 0],
      ],
      { curve: 'linear' },
    ),
  },
});
it('length uses world scale and degenerate segments return finite queries', () => {
  const repeated = defineActor('SplineTestRepeated', {
    components: {
      root: spline([
        [0, 0, 0],
        [0, 0, 0],
      ]),
    },
  });
  runWorld({
    init(ctx) {
      const path = splineOf(spawnActor(ctx, scaled, { position: origin }), 'path');
      expect(path.length).toBeCloseTo(Math.hypot(6, 12));
      const empty = splineOf(spawnActor(ctx, repeated, { position: origin }), 'root');
      expect(empty.length).toBe(0);
      expect(empty.pointAt(5, { ...origin })).toEqual(origin);
      const direction = empty.directionAt(0, { ...origin });
      expect(Math.hypot(direction.x, direction.y, direction.z)).toBeCloseTo(1);
    },
  });
  expect(() => spline([])).toThrow();
  expect(() =>
    spline([
      [0, 0, 0],
      [NaN, 1, 2],
    ]),
  ).toThrow();
});
it('snapshot restore preserves transformed spline queries in a fresh guest', () => {
  function boot() {
    return runWorld(
      {
        init(ctx) {
          spawnActor(ctx, line, { position: { x: 4, y: 2, z: 1 }, yaw: 30, name: 'spline' });
        },
        systems: [
          (ctx) => {
            const out = { ...origin };
            splineOf(actors.named('spline')!, 'path').pointAt(2.3, out);
            ctx.hud.set({ x: out.x, y: out.y, z: out.z });
          },
        ],
      },
      1,
    );
  }
  const first = boot(),
    saved = first.guest.snapshot();
  const expected = first.guest.tick(createFrameInput({ frame: 1 }));
  const second = boot();
  second.guest.restore(saved);
  expect(second.guest.tick(createFrameInput({ frame: 1 }))).toEqual(expected);
  expect(second.host.log_).toEqual([]);
});
