import { afterEach, beforeAll, expect, it } from 'vitest';
import { DT, report, RIGHT, body, cleanup, init, mover, world } from './world.js';
beforeAll(init);
afterEach(cleanup);
it.each([0.3, 0.6])('steps onto a %s m obstacle only below MaxStepHeight', (height) => {
  const w = world();
  w.addBody(body({ id: 2, dims: [1, height / 2, 2], position: [2, height / 2, 0] }));
  const m = mover(w);
  let maxY = 0;
  for (let i = 0; i < 35; i++) {
    m.tick(RIGHT);
    maxY = Math.max(maxY, m.p.y);
  }
  if (height === 0.3) {
    expect(m.p.x).toBeGreaterThan(1.5);
    expect(maxY).toBeCloseTo(1.2215, 2);
  } else {
    expect(m.p.x).toBeLessThan(0.68);
    expect(maxY).toBeLessThan(1.0);
  }
  report('step', { height, maxY, end: m.p });
});
it.each([30, 50])('handles a %s degree ramp according to walkability', (degrees) => {
  const w = world();
  const angle = (degrees * Math.PI) / 180;
  w.addBody(
    body({
      id: 2,
      dims: [3, 0.1, 2],
      position: [3 * Math.cos(angle) + 0.5, 3 * Math.sin(angle) - 0.1 * Math.cos(angle), 0],
      rotation: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)],
    }),
  );
  const m = mover(w, { x: -1, y: 0.9215, z: 0 });
  let maxY = m.p.y;
  for (let i = 0; i < 60; i++) {
    m.tick(RIGHT);
    maxY = Math.max(maxY, m.p.y);
  }
  if (degrees === 30) {
    expect(maxY).toBeGreaterThan(2);
    expect(m.cm.mode).toBe('walking');
  } else {
    expect(maxY).toBeLessThan(1.4);
    expect(m.p.x).toBeLessThan(1.5);
  }
  report('ramp', { degrees, maxY, end: m.p, mode: m.cm.mode });
});
it('walks off a ledge, falls and lands on the lower floor', () => {
  const w = world();
  w.addBody(body({ id: 2, dims: [2, 0.5, 3], position: [0, 1.5, 0] }));
  const m = mover(w, { x: 0, y: 2.9215, z: 0 });
  let fell = false;
  for (let i = 0; i < 100; i++) {
    m.tick(RIGHT);
    fell ||= m.cm.mode === 'falling';
  }
  expect(fell).toBe(true);
  expect(m.cm.mode).toBe('walking');
  expect(m.p.y).toBeCloseTo(0.9215, 2);
  report('ledge', { fell, end: m.p });
});
it('jumps with midpoint gravity and lands again', () => {
  const m = mover(world());
  m.tick(undefined, true);
  let maxY = m.p.y;
  for (let i = 0; i < 90; i++) {
    m.tick();
    maxY = Math.max(maxY, m.p.y);
  }
  expect(maxY - 0.9215).toBeCloseTo(4.2 ** 2 / (2 * 9.81), 2);
  expect(m.cm.mode).toBe('walking');
  report('jump', { height: maxY - 0.9215, expected: 4.2 ** 2 / (2 * 9.81) });
});
it('stops two kinematic mover capsules head-on without passing through', () => {
  const w = world();
  const a = mover(w, { x: -2, y: 0.9215, z: 0 }, undefined, 100),
    b = mover(w, { x: 2, y: 0.9215, z: 0 }, undefined, 101);
  for (const [id, m] of [
    [100, a],
    [101, b],
  ] as const)
    w.addBody(
      body({
        id,
        shape: 'capsule',
        dims: [0.35, 0.55],
        kind: 'kinematic',
        mass: 70,
        layer: 4,
        position: [m.p.x, m.p.y, m.p.z],
      }),
    );
  let closest = Infinity;
  for (let i = 0; i < 120; i++) {
    a.tick(RIGHT);
    w.setTransform(100, [a.p.x, a.p.y, a.p.z], [0, 0, 0, 1]);
    b.tick({ x: -1, y: 0, z: 0 });
    w.setTransform(101, [b.p.x, b.p.y, b.p.z], [0, 0, 0, 1]);
    closest = Math.min(closest, b.p.x - a.p.x);
  }
  expect(closest).toBeGreaterThanOrEqual(0.7);
  expect(closest).toBeLessThan(0.73);
  expect(a.p.x).toBeLessThan(b.p.x);
  report('two movers', { closest, a: a.p, b: b.p });
});
it('consumes a long frame within the configured substep budget', () => {
  const m = mover(world());
  let casts = 0;
  const original = m.query.sweep;
  m.query.sweep = (p, d) => {
    casts++;
    return original(p, d);
  };
  m.tick(RIGHT, false, 0.5);
  expect(m.p.x).toBeGreaterThan(0);
  expect(m.p.x).toBeLessThanOrEqual(6 * 0.5);
  expect(casts).toBeLessThanOrEqual(8);
  report('substeps', { casts, distance: m.p.x, dt: 0.5, normalDt: DT });
});

it('rolls a blocked step transaction back under a low ceiling', () => {
  const w = world();
  w.addBody(body({ id: 2, dims: [1, 0.15, 2], position: [2, 0.15, 0] }));
  w.addBody(body({ id: 3, dims: [2, 0.1, 2], position: [1.5, 2.05, 0] }));
  const m = mover(w);
  m.run(60, RIGHT);
  expect(m.p.x).toBeLessThan(1);
  expect(m.p.y).toBeLessThan(1.05);
  expect(m.query.overlap(m.p)).toHaveLength(0);
  report('low ceiling', { end: m.p });
});
it('finds support with flat-base and nonzero perch checks enabled', () => {
  const m = mover(world());
  m.cm.settings.useFlatBaseForFloorChecks = true;
  m.cm.settings.perchRadiusThreshold = 0.1;
  m.run(60, RIGHT);
  expect(m.cm.mode).toBe('walking');
  expect(m.cm.currentFloor.walkableFloor).toBe(true);
  expect(m.p.y).toBeCloseTo(0.9215, 2);
});
