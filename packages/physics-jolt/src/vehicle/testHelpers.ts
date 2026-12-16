import { createVehicleStepOutput } from './handlingTypes';
import type { VehicleContact, VehicleInput } from './handlingTypes';
import { resolveVehicleSettings } from './handlingSettings';

export const DT = 1 / 120; // Deterministic, no random input/seed required.

/**
 * Create independent settings, contacts and storage for a handling test.
 *
 * @param preset - Handling preset to exercise.
 * @returns Fresh test fixtures.
 * @example
 * const { settings, contacts, output, input } = setup('arcade');
 */
export function setup(preset: 'arcade' | 'grippy' | 'drift' = 'arcade') {
  const settings = resolveVehicleSettings(preset);
  const output = createVehicleStepOutput();
  const contacts: VehicleContact[] = Array.from({ length: 4 }, () => ({
    supported: true,
    compression: 9.81 / (2 * Math.PI * 2) ** 2,
    compressionVelocity: 0,
    forwardSpeed: 0,
    lateralSpeed: 0,
    forwardSlip: 0,
  }));
  const input: VehicleInput = { throttle: 0, steer: 0, brake: 0, handbrake: 0 };
  return { settings, output, contacts, input };
}

/**
 * Sum the four wheel forces for the test's simple force integration.
 *
 * @param output - Reusable handling output.
 * @returns Total forward force in newtons.
 * @example
 * const force = totalForward(setup().output);
 */
export function totalForward(output: ReturnType<typeof createVehicleStepOutput>): number {
  return (
    output.wheels[0].forward +
    output.wheels[1].forward +
    output.wheels[2].forward +
    output.wheels[3].forward
  );
}
