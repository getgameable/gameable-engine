import { expect, it } from 'vitest';
import { computeDrive, defaultDriveTuning } from './drivingPolicy';
const origin = { x: 0, y: 0, z: 0 };
const settings = { ...defaultDriveTuning, speed: 12, acceptanceRadius: 1, stopAtTarget: false };
const input = { throttle: 0, steer: 0, brake: 0, handbrake: 0 };
it.each([-1, 1])('steers toward lateral sign %s, including reverse travel', (sign) => {
  computeDrive(
    { position: origin, yaw: 0, speed: 5 },
    { x: sign * 5, y: 0, z: 10 },
    null,
    settings,
    input,
  );
  expect(Math.sign(input.steer)).toBe(-sign);
  computeDrive(
    { position: origin, yaw: 0, speed: -5 },
    { x: sign * 5, y: 0, z: -10 },
    null,
    { ...settings, speed: -8 },
    input,
  );
  // In reverse, positive steering turns toward local -X; reverse travel preserves the lateral sign mapping.
  expect(Math.sign(input.steer)).toBe(-sign);
  expect(input.throttle).toBeLessThan(0);
});
it('uses the chassis local frame and brakes before arrival, then holds the target', () => {
  computeDrive(
    { position: origin, yaw: Math.PI / 2, speed: 12 },
    { x: 4, y: 0, z: -2 },
    null,
    { ...settings, stopAtTarget: true },
    input,
  );
  expect(input.steer).toBeLessThan(0);
  expect(input.throttle).toBe(0);
  expect(input.brake).toBeGreaterThan(0);
  computeDrive(
    { position: origin, yaw: 0, speed: 0 },
    origin,
    null,
    { ...settings, stopAtTarget: true },
    input,
  );
  expect(input).toEqual({ throttle: 0, steer: 0, brake: 1, handbrake: 0 });
});
it('caps speed and brakes before reversing a moving chassis', () => {
  computeDrive(
    { position: origin, yaw: 0, speed: 10 },
    { x: 0, y: 0, z: 20 },
    null,
    { ...settings, maxSpeed: 6 },
    input,
  );
  expect(input.brake).toBe(1);
  computeDrive(
    { position: origin, yaw: 0, speed: 4 },
    { x: 0, y: 0, z: -20 },
    null,
    { ...settings, speed: -8 },
    input,
  );
  expect(input.brake).toBe(1);
  expect(input.throttle).toBe(0);
});
