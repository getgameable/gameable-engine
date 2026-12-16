import { expect, it } from 'vitest';
import { createMockHost } from '@gameable/test-harness';
import { BOUNDARY_ENABLED, createWasmSandbox, createDirect } from './harness';
import { driveVehicle, driveNativeVehicle } from '../../packages/wasm-host/src/vehicleTestHelpers';

it.runIf(BOUNDARY_ENABLED)(
  'real Wasm guest and direct guest produce identical host car state for a short drive',
  async () => {
    const direct = await driveVehicle(await createDirect(createMockHost(), 'vehicle-game'));
    const wasm = await driveVehicle(await createWasmSandbox(createMockHost(), 'vehicle-game'));
    expect(wasm).toEqual(direct);
    expect(wasm.rows).toEqual(await driveNativeVehicle());
  },
  600_000,
);
