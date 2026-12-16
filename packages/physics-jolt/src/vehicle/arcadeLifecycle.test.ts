import { describe, expect, it } from 'vitest';
import { createVehicleStepOutput } from './handlingTypes';
import { BRAKE, DRIVE, DT, car, ground, pose, run, settings, setup } from './arcadeTestHelpers';

describe('arcade ownership and airborne contacts', () => {
  it('drives off a ledge with no airborne tire forces, lands and recovers', async () => {
    const w = await setup(false);
    ground(w, 1, [0, -1, -10], [20, 1, 15]);
    ground(w, 4, [0, -5, 0], [1000, 1, 1000]);
    const c = car(w);
    run(w, c, 120);
    let airborne = false,
      landed = false,
      unsupportedSteps = 0;
    for (let i = 0; i < 360; i++) {
      run(w, c, 1, DRIVE);
      if (w.vehicleState(c).supportBits === 0) {
        airborne = true;
        unsupportedSteps++;
        if (unsupportedSteps > 1) {
          for (const force of c.output.wheels) {
            expect(force.normal).toBe(0);
            expect(force.forward).toBe(0);
            expect(Math.abs(force.lateral)).toBe(0);
          }
        }
      } else unsupportedSteps = 0;
      if (airborne && w.vehicleState(c).supportBits === 15) landed = true;
    }
    expect(airborne).toBe(true);
    expect(landed).toBe(true);
    expect(w.vehicleState(c).speed).toBeGreaterThan(5);
    expect(pose(w, c)[1]).toBeGreaterThan(-3.6);
    w.dispose();
  });

  it('resets all history and marks both vehicle resets and body teleports', async () => {
    const w = await setup();
    const c = car(w);
    run(w, c, 120, DRIVE);
    w.setVehicleInput(c, { ...DRIVE, steer: 1, handbrake: 1 }, 0.1);
    w.resetVehicle(c, { position: [5, 3, 2], rotation: [0, 0, 0, 1] });
    expect(c.teleport).toBe(1);
    expect(c.gripScale).toBe(1);
    expect(w.vehicleState(c)).toEqual(createVehicleStepOutput().state);
    expect(c.input).toEqual(BRAKE);
    w.setTransform(c.body, [0, 1, 0], [0, 0, 0, 1], true);
    expect(c.teleport).toBe(2);
    w.dispose();
  });

  it('releases removed/recycled body ids and rejects foreign/stale handles', async () => {
    const w = await setup();
    const c = car(w);
    expect(() => w.createArcadeVehicle(c.body, settings)).toThrow(/already/);
    expect(() => w.createArcadeVehicle(999, settings)).toThrow(/dynamic/);
    expect(() => w.createArcadeVehicle(1, settings)).toThrow(/dynamic/);
    w.removeBody(c.body);
    expect(c.live).toBe(false);
    const replacement = car(w);
    expect(() => {
      w.setVehicleInput(c, DRIVE);
    }).toThrow(/Invalid/);
    w.removeVehicle(c);
    run(w, replacement, 60);
    expect(w.vehicleState(replacement).supportBits).toBe(15);
    const other = await setup();
    expect(() => {
      other.setVehicleInput(replacement, DRIVE);
    }).toThrow(/Invalid/);
    other.dispose();
    replacement.dispose();
    expect(replacement.live).toBe(false);
    w.step(DT);
    w.dispose();
  });

  it('restores integrator history into owned borrowed state', async () => {
    const w = await setup();
    const c = car(w);
    run(w, c, 60, { ...DRIVE, steer: 1 });
    const saved = structuredClone(w.vehicleState(c));
    w.removeVehicle(c);
    const restored = w.createArcadeVehicle(c.body, settings, saved);
    expect(w.vehicleState(restored)).toEqual(saved);
    expect(w.vehicleState(restored).wheels).not.toBe(saved.wheels);
    w.dispose();
  });
});
