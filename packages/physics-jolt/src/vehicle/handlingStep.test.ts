import { describe, expect, it } from 'vitest';

import { stepVehicleHandling } from './handlingStep';
import { DT, setup, totalForward } from './testHelpers';

describe('pure handling', () => {
  it.each([1, -1])('brakes before changing direction from %s', (direction) => {
    const t = setup();
    t.input.throttle = -direction;
    let speed = 10 * direction;
    let reversed = false;
    for (let i = 0; i < 600; i++) {
      for (const contact of t.contacts) contact.forwardSpeed = speed;
      stepVehicleHandling(t.settings, t.input, t.contacts, speed, 0, DT, t.output.state, t.output);
      if (Math.abs(speed) >= 0.5 && speed * direction > 0) {
        expect(t.output.state.braking).toBe(true);
        expect(t.output.state.reversing).toBe(direction < 0);
      }
      speed += (totalForward(t.output) / t.settings.mass) * DT;
      if (speed * direction < -1) {
        reversed = true;
        break;
      }
    }
    expect(reversed).toBe(true);
  });

  it('honors reverseAsBrake false and explicit brake', () => {
    const t = setup();
    t.input.throttle = -1;
    stepVehicleHandling(
      { ...t.settings, reverseAsBrake: false },
      t.input,
      t.contacts,
      10,
      0,
      DT,
      t.output.state,
      t.output,
    );
    expect(t.output.state.reversing).toBe(true);
    expect(t.output.state.braking).toBe(false);
    t.input.brake = 1;
    stepVehicleHandling(t.settings, t.input, t.contacts, 0, 0, DT, t.output.state, t.output);
    expect(t.output.state.braking).toBe(true);
  });

  it.each([0, 1])('coasting/braking %s never reverses a stopped car', (brake) => {
    const t = setup();
    t.input.brake = brake;
    let speed = 0.001;
    for (let i = 0; i < 100; i++) {
      for (const c of t.contacts) c.forwardSpeed = speed;
      stepVehicleHandling(t.settings, t.input, t.contacts, speed, 0, DT, t.output.state, t.output);
      speed += (totalForward(t.output) / t.settings.mass) * DT;
      expect(speed).toBeGreaterThanOrEqual(0);
    }
    expect(speed).toBe(0);
  });

  it.each([1, -1])('regulates flat-road speed within 5%% in direction %s', (direction) => {
    const t = setup();
    t.input.throttle = direction;
    let speed = 0;
    for (let i = 0; i < 30 / DT; i++) {
      for (const c of t.contacts) c.forwardSpeed = speed;
      stepVehicleHandling(t.settings, t.input, t.contacts, speed, 0, DT, t.output.state, t.output);
      speed += (totalForward(t.output) / t.settings.mass) * DT;
    }
    const cap = direction > 0 ? t.settings.maxSpeed : t.settings.reverseSpeed;
    expect(Math.abs(speed)).toBeGreaterThan(cap * 0.95);
    expect(Math.abs(speed)).toBeLessThan(cap * 1.05);
    // Impact overspeed is dissipated by bounded force, never a velocity clamp.
    const impactSpeed = direction * cap * 2;
    for (const c of t.contacts) c.forwardSpeed = impactSpeed;
    stepVehicleHandling(
      t.settings,
      t.input,
      t.contacts,
      impactSpeed,
      0,
      DT,
      t.output.state,
      t.output,
    );
    expect(Math.abs(impactSpeed + (totalForward(t.output) / t.settings.mass) * DT)).toBeGreaterThan(
      cap * 1.9,
    );
  });

  it('handbrake increases rear slip and rear grip recovers after release', () => {
    const a = setup();
    const b = setup();
    a.input.handbrake = 1;
    let aLateral = 5;
    let bLateral = 5;
    for (let i = 0; i < 60; i++) {
      for (const c of a.contacts) {
        c.forwardSpeed = 12;
        c.lateralSpeed = aLateral;
      }
      for (const c of b.contacts) {
        c.forwardSpeed = 12;
        c.lateralSpeed = bLateral;
      }
      stepVehicleHandling(a.settings, a.input, a.contacts, 12, 0, DT, a.output.state, a.output);
      stepVehicleHandling(b.settings, b.input, b.contacts, 12, 0, DT, b.output.state, b.output);
      // Rear-quarter sprung mass approximation, identical lateral impulse/start.
      aLateral += (a.output.wheels[2].lateral / (a.settings.mass / 4)) * DT;
      bLateral += (b.output.wheels[2].lateral / (b.settings.mass / 4)) * DT;
    }
    expect(a.output.state.wheels[2].slip).toBeGreaterThan(b.output.state.wheels[2].slip);
    expect(a.output.state.wheels[0].grip).toBe(1);
    expect(a.output.state.wheels[2].grip).toBeCloseTo(a.settings.rearHandbrakeGrip);
    a.input.handbrake = 0;
    const before = a.output.state.wheels[2].grip;
    stepVehicleHandling(a.settings, a.input, a.contacts, 12, 0, DT, a.output.state, a.output);
    expect(a.output.state.wheels[2].grip).toBeGreaterThan(before);
    expect(a.output.state.wheels[2].grip).toBeLessThan(1);
    for (let i = 0; i < 1 / DT; i++)
      stepVehicleHandling(a.settings, a.input, a.contacts, 12, 0, DT, a.output.state, a.output);
    expect(a.output.state.wheels[2].grip).toBe(1);
  });

  it('limits steering rate and reduces steering with speed, using radians internally', () => {
    const t = setup();
    t.input.steer = 1;
    stepVehicleHandling(t.settings, t.input, t.contacts, 0, 0, DT, t.output.state, t.output);
    expect(t.output.state.steer).toBeCloseTo(((t.settings.steerRate * Math.PI) / 180) * DT);
    for (let i = 0; i < 100; i++)
      stepVehicleHandling(t.settings, t.input, t.contacts, 0, 0, DT, t.output.state, t.output);
    expect(t.output.state.steer).toBeCloseTo((t.settings.steerAngle * Math.PI) / 180);
    for (let i = 0; i < 100; i++)
      stepVehicleHandling(t.settings, t.input, t.contacts, 40, 0, DT, t.output.state, t.output);
    expect(t.output.state.steer).toBeCloseTo(((t.settings.steerAngle * Math.PI) / 180) * 0.3);
  });

  it('removes airborne drive/grip/downforce and bounds support-scaled assists', () => {
    const t = setup();
    t.input.throttle = 1;
    stepVehicleHandling(t.settings, t.input, t.contacts, 1000, 20, DT, t.output.state, t.output);
    expect(t.output.downforce).toBe(t.settings.mass * 9.81 * 2);
    expect(t.output.uprightTorque).toBe(t.settings.uprightAssist);
    for (const c of t.contacts) {
      c.supported = false;
      c.lateralSpeed = 10;
      c.forwardSlip = 100;
    }
    stepVehicleHandling(t.settings, t.input, t.contacts, 20, 20, DT, t.output.state, t.output);
    expect(t.output.state.supportBits).toBe(0);
    expect(t.output.downforce).toBe(0);
    expect(t.output.uprightTorque).toBe(0);
    for (const force of t.output.wheels)
      expect(force).toEqual({ normal: 0, forward: 0, lateral: -0 });
    const air = { ...t.settings, airControl: 0.2 };
    stepVehicleHandling(air, t.input, t.contacts, 20, -20, DT, t.output.state, t.output);
    expect(t.output.uprightTorque).toBe(-air.uprightAssist * 0.2);
    t.contacts[1].supported = true;
    stepVehicleHandling(t.settings, t.input, t.contacts, 20, 1, DT, t.output.state, t.output);
    expect(t.output.state.supportBits).toBe(2);
    expect(t.output.uprightTorque).toBe(t.settings.uprightAssist / 4);
  });

  it('reuses all output storage in a 10k-step loop with no retained heap growth', () => {
    // Same warmed, GC-collected median-window pattern as sdk/input.alloc.test.ts.
    const t = setup();
    const state = t.output.state;
    const wheelStates = [...state.wheels];
    const forces = [...t.output.wheels];
    const gc = globalThis.gc;
    const heap = () => {
      gc?.();
      return process.memoryUsage().heapUsed;
    };
    const run = () => {
      for (let i = 0; i < 10_000; i++) {
        t.input.steer = i % 2 ? 1 : -1;
        stepVehicleHandling(t.settings, t.input, t.contacts, 10, 0.2, DT, state, t.output);
      }
    };
    run();
    const growth: number[] = [];
    for (let window = 0; window < 5; window++) {
      const before = heap();
      run();
      growth.push(heap() - before);
    }
    growth.sort((a, b) => a - b);
    expect(growth[2]).toBeLessThan(100_000);
    expect(t.output.state).toBe(state);
    for (let i = 0; i < 4; i++) {
      expect(t.output.state.wheels[i]).toBe(wheelStates[i]);
      expect(t.output.wheels[i]).toBe(forces[i]);
    }
  });
});
