import { afterEach, beforeAll, expect, it } from 'vitest';
import {
  CAPSULE,
  report,
  DT,
  ZERO,
  RIGHT,
  DIAGONAL,
  body,
  cleanup,
  init,
  mover,
  world,
} from './world.js';
beforeAll(init);
afterEach(cleanup);
it('finds flat support and rests without drift', () => {
  const m = mover(world(), { x: 0, y: 2, z: 0 });
  m.run(120);
  const start = { ...m.p };
  m.run(120);
  expect(m.cm.mode).toBe('walking');
  expect(m.cm.currentFloor.walkableFloor).toBe(true);
  expect(m.cm.currentFloor.floorDist).toBeGreaterThanOrEqual(0.019);
  expect(m.cm.currentFloor.floorDist).toBeLessThanOrEqual(0.024);
  expect(m.p).toEqual(start);
  report('flat', {
    height: m.p.y,
    gap: m.cm.currentFloor.floorDist,
    drift: Math.hypot(m.p.x - start.x, m.p.y - start.y, m.p.z - start.z),
  });
});
it('accelerates to max and brakes at the configured rates', () => {
  const m = mover(world());
  const s = m.cm.settings;
  let ticks = 0;
  while (m.cm.velocity.x < s.maxWalkSpeed - 1e-6 && ticks < 120) {
    m.tick(RIGHT);
    ticks++;
  }
  expect(ticks).toBe(Math.ceil(s.maxWalkSpeed / s.maxAcceleration / DT));
  let expected = s.maxWalkSpeed,
    brakeTicks = 0;
  while (expected > 0) {
    expected +=
      (-s.groundFriction * s.brakingFrictionFactor * expected - s.brakingDecelerationWalking) * DT;
    if (expected <= s.brakeToStopVelocity) expected = 0;
    brakeTicks++;
  }
  let actual = 0;
  while (m.cm.velocity.x > 0 && actual < 120) {
    m.tick();
    actual++;
  }
  expect(actual).toBe(brakeTicks);
  expect(m.cm.velocity.x).toBe(0);
  report('velocity', {
    accelerationSeconds: ticks * DT,
    expectedAccelerationSeconds: s.maxWalkSpeed / s.maxAcceleration,
    brakingSeconds: actual * DT,
    brakeTicks,
  });
});
it('stops at a wall with less than 3 cm skin and no penetration', () => {
  const w = world();
  w.addBody(body({ id: 2, dims: [0.5, 2, 5], position: [1.5, 2, 0] }));
  const m = mover(w);
  m.run(120, RIGHT);
  const gap = 1 - m.p.x - CAPSULE.radius;
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(0.03);
  expect(m.query.overlap(m.p)).toHaveLength(0);
  report('wall', { gap, end: m.p });
});
it('slides at 45 degrees over eight abutting one metre wall boxes every contact frame', () => {
  const w = world();
  for (let i = 0; i < 8; i++)
    w.addBody(body({ id: 2 + i, dims: [0.5, 2, 0.5], position: [i, 2, 0.5] }));
  const m = mover(w, { x: -0.25, y: 0.9215, z: -0.8 });
  let contact = false,
    min = Infinity,
    count = 0;
  for (let i = 0; i < 100; i++) {
    const x = m.p.x,
      z = m.p.z;
    m.tick(DIAGONAL);
    if (contact) {
      min = Math.min(min, (m.p.x - x) / DT);
      count++;
    }
    if ((m.p.z - z) / DT < 0.2 && m.p.z > -0.4) contact = true;
  }
  expect(count).toBeGreaterThan(60);
  expect(min).toBeGreaterThanOrEqual(0.6 * Math.SQRT1_2 * 6);
  report('wall seams', {
    minSlideSpeed: min,
    required: 0.6 * Math.SQRT1_2 * 6,
    contactFrames: count,
    end: m.p,
  });
});
it('rests in an inside corner with less than 5 mm/frame jitter', () => {
  const w = world();
  w.addBody(body({ id: 2, dims: [5, 2, 0.5], position: [0, 2, 0.5] }));
  w.addBody(body({ id: 3, dims: [0.5, 2, 5], position: [0.5, 2, 0] }));
  const m = mover(w, { x: -1, y: 0.9215, z: -1 });
  let jitter = 0;
  for (let i = 0; i < 120; i++) {
    const old = { ...m.p };
    m.tick(DIAGONAL);
    if (i >= 90) jitter = Math.max(jitter, Math.hypot(m.p.x - old.x, m.p.y - old.y, m.p.z - old.z));
  }
  expect(jitter).toBeLessThan(0.005);
  expect(m.query.overlap(m.p)).toHaveLength(0);
  report('corner', { jitter, end: m.p });
});
it('crosses abutting floor boxes without a one centimetre seam bump', () => {
  const w = world(false);
  for (let x = -1; x < 17; x++)
    w.addBody(body({ id: x + 2, dims: [0.5, 0.05, 2], position: [x, -0.05, 0] }));
  const m = mover(w);
  m.run(5);
  let bump = 0,
    drift = 0;
  const y = m.p.y;
  for (let i = 0; i < 150; i++) {
    const old = m.p.y;
    m.tick(RIGHT);
    bump = Math.max(bump, Math.abs(m.p.y - old));
    drift = Math.max(drift, Math.abs(m.p.y - y));
  }
  expect(bump).toBeLessThan(0.01);
  expect(drift).toBeLessThan(0.01);
  expect(m.p.x).toBeGreaterThan(10);
  report('floor seams', { bump, drift, end: m.p });
});
it.each([0, 0.2])('passes a 1 m gap with radius 0.4 from offset %s', (offset) => {
  const w = world();
  for (const x of [-1, 1])
    w.addBody(body({ id: x + 4, dims: [0.5, 2, 0.5], position: [x, 2, 0.5] }));
  const m = mover(w, { x: offset, y: 0.9715, z: -1.2 }, { radius: 0.4, halfHeight: 0.55 });
  let penetration = 0,
    clearance = Infinity;
  for (let i = 0; i < 120; i++) {
    m.tick({ x: 0, y: 0, z: 1 });
    for (const x of [-1, 1])
      penetration = Math.max(
        penetration,
        0.4 -
          Math.hypot(
            Math.max(Math.abs(m.p.x - x) - 0.5, 0),
            Math.max(Math.abs(m.p.z - 0.5) - 0.5, 0),
          ),
      );
    if (m.p.z >= 0 && m.p.z <= 1) clearance = Math.min(clearance, 0.5 - Math.abs(m.p.x) - 0.4);
  }
  expect(m.p.z).toBeGreaterThan(1.4);
  expect(penetration).toBeLessThan(0.001);
  expect(clearance).toBeGreaterThanOrEqual(0);
  report('gap', { offset, end: m.p, penetration, clearance });
});
it('resolves a 0.1 metre spawn overlap within three ticks', () => {
  const w = world();
  w.addBody(body({ id: 2, dims: [0.5, 2, 3], position: [0.5, 2, 0] }));
  const m = mover(w, { x: -0.25, y: 0.9215, z: 0 });
  m.run(3, ZERO);
  expect(m.query.overlap(m.p)).toHaveLength(0);
  expect(m.p.x).toBeLessThanOrEqual(-0.35);
  report('depenetration', { end: m.p });
});
