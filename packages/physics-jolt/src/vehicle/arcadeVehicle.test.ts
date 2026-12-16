import { describe, expect, it } from 'vitest';
import { BRAKE, COAST, DRIVE, DT, car, pose, run, setup } from './arcadeTestHelpers';

describe('real Jolt arcade handling (fixed 1/60 s, no randomness)', () => {
  it('settles within suspension travel after ten seconds', async () => {
    const w = await setup();
    const c = car(w);
    run(w, c, 600);
    const p = pose(w, c),
      state = w.vehicleState(c);
    expect(p[1]).toBeGreaterThan(0.44);
    expect(p[1]).toBeLessThan(0.74);
    expect(state.supportBits).toBe(15);
    for (const wheel of state.wheels) {
      expect(wheel.compression).toBeGreaterThan(0.02);
      expect(wheel.compression).toBeLessThan(0.3);
    }
    expect(Math.abs(state.speed)).toBeLessThan(0.01);
    w.dispose();
  });

  it('drives, brakes to rest, then reverses; missing inputs park', async () => {
    const w = await setup();
    const c = car(w);
    run(w, c, 120);
    run(w, c, 180, DRIVE);
    expect(pose(w, c)[2]).toBeGreaterThan(10);
    expect(w.vehicleState(c).speed).toBeGreaterThan(8);
    run(w, c, 180, BRAKE);
    expect(Math.abs(w.vehicleState(c).speed)).toBeLessThan(0.05);
    run(w, c, 120, { ...DRIVE, throttle: -1 });
    expect(w.vehicleState(c).speed).toBeLessThan(-3);
    for (let i = 0; i < 180; i++) w.step(DT);
    expect(Math.abs(w.vehicleState(c).speed)).toBeLessThan(0.05);
    w.dispose();
  });

  it.each([-1, 1])(
    'turns with correct sign for steer %s, preserving chassis roll',
    async (steer) => {
      const w = await setup();
      const c = car(w);
      run(w, c, 120);
      run(w, c, 90, DRIVE);
      run(w, c, 60, { ...DRIVE, steer, throttle: 0.4 });
      const p = pose(w, c);
      expect(p[0] * steer).toBeLessThan(-0.5);
      expect(p[4] * steer).toBeLessThan(-0.01);
      expect(1 - 2 * (p[3] * p[3] + p[5] * p[5])).toBeGreaterThan(0.7);
      w.dispose();
    },
  );

  it('handbrake increases rear slip and recovers grip after release', async () => {
    const slips: number[] = [];
    for (const handbrake of [0, 1]) {
      const w = await setup();
      const c = car(w);
      run(w, c, 120);
      run(w, c, 120, DRIVE);
      w.applyImpulse(c.body, [3000, 0, 0]);
      let slip = 0;
      for (let i = 0; i < 30; i++) {
        run(w, c, 1, { ...COAST, handbrake });
        slip += w.vehicleState(c).wheels[2].slip;
      }
      slips.push(slip);
      run(w, c, 120, COAST);
      expect(w.vehicleState(c).wheels[2].grip).toBe(1);
      w.dispose();
    }
    expect(slips[1]).toBeGreaterThan(slips[0]);
  });

  it('honours zero grip without losing suspension support', async () => {
    const w = await setup();
    const c = car(w);
    run(w, c, 120);
    run(w, c, 120, DRIVE, 0);
    expect(Math.abs(w.vehicleState(c).speed)).toBeLessThan(0.01);
    expect(w.vehicleState(c).supportBits).toBe(15);
    w.dispose();
  });

  it('two cars collide and retain ram momentum', async () => {
    const w = await setup();
    const a = car(w),
      b = car(w, 3, [0, 0.8, 10]);
    for (let i = 0; i < 120; i++) w.step(DT);
    let moved = false;
    for (let i = 0; i < 180; i++) {
      w.setVehicleInput(a, DRIVE);
      w.setVehicleInput(b, COAST);
      w.step(DT);
      if (w.vehicleState(b).speed > 1 && w.vehicleState(a).speed > 1) moved = true;
    }
    expect(moved).toBe(true);
    expect(pose(w, b)[2]).toBeGreaterThan(12);
    w.dispose();
  });
});
