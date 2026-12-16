import { expect, it } from 'vitest';
import { car, DRIVE, DT, pose, run, settings, setup } from './arcadeTestHelpers';

it('ignores sensors and nonreciprocal masks before choosing support', async () => {
  const w = await setup();
  const c = car(w);
  for (const [id, sensor, mask] of [
    [3, true, 0xffff],
    [4, false, 2],
  ] as const) {
    w.addBody({
      id,
      shape: 'box',
      dims: [10, 0.02, 10],
      position: [0, 0.2, 0],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: 2,
      mask,
      flags: { sensor },
      friction: 0.5,
      restitution: 0,
    });
  }
  run(w, c, 600);
  expect(w.vehicleState(c).supportBits).toBe(15);
  for (const contact of c.contacts) expect(contact.support).toBe(1);
  w.dispose();
});

it('applies equal and opposite tire impulses to a movable support', async () => {
  const w = await setup(false);
  w.addBody({
    id: 1,
    shape: 'box',
    dims: [20, 1, 20],
    position: [0, -1, 0],
    rotation: [0, 0, 0, 1],
    mass: 10000,
    kind: 'dynamic',
    layer: 2,
    mask: 0xffff,
    friction: 0,
    restitution: 0,
  });
  const c = car(w, 2, [0, 0.6, 0]);
  w.setVehicleInput(c, DRIVE);
  w.step(DT);
  const bodies = new Float32Array(30);
  w.readBodies(bodies);
  // Rows sorted by guest id: velocities begin at float 8.
  const supportMomentum = bodies[10] * 10000;
  const carMomentum = bodies[25] * settings.mass;
  expect(carMomentum).toBeGreaterThan(1);
  expect(supportMomentum).toBeLessThan(-1);
  expect(Math.abs(carMomentum + supportMomentum)).toBeLessThan(0.1);
  w.dispose();
});

it('keeps disabled chassis still and clears pending controls', async () => {
  const w = await setup();
  const c = car(w);
  run(w, c, 120);
  w.setVehicleInput(c, DRIVE);
  w.setEnabled(c.body, false);
  const before = pose(w, c);
  for (let i = 0; i < 60; i++) w.step(DT);
  expect(pose(w, c)).toEqual(before);
  w.setEnabled(c.body, true);
  w.step(DT);
  expect(Math.abs(c.state().speed)).toBeLessThan(0.01);
  expect(() => {
    w.setVehicleInput(c, { ...DRIVE, throttle: NaN });
  }).toThrow();
  expect(() => {
    w.setVehicleInput(c, DRIVE, NaN);
  }).toThrow();
  w.dispose();
});
