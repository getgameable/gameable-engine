/** Low-level guest attachment lifecycle. Body handles, not entity handles. */
import { copyVehicleSettings } from './commands';
import { requireRuntime } from './state';
import { makeVehicleState, copyVehicleState } from './vehicleTypes';
import type { VehicleSettings, VehicleState, VehicleInput } from './vehicleTypes';
import type { Vec3, Quat } from './types';

/**
 * Snapshot-safe attachment record.
 *
 * @example
 * const records: VehicleRecord[] = [];
 */
export interface VehicleRecord {
  body: number;
  settings: VehicleSettings;
  state: VehicleState;
  bound: boolean;
}
/** The guest's low-level vehicle API. */
export const vehicle = {
  /**
   * Attach once to an existing dynamic body. State is borrowed until removal.
   *
   * @example
   * physics.vehicle.create(body, settings);
   */
  create(
    body: number,
    settings: VehicleSettings,
    initialState?: Readonly<VehicleState>,
  ): Readonly<VehicleState> {
    const rt = requireRuntime();
    const old = rt.vehicles.get(body);
    if (old) return old.state;
    const state = makeVehicleState();
    const ownedSettings = {} as VehicleSettings;
    copyVehicleSettings(ownedSettings, settings);
    if (initialState) copyVehicleState(state, initialState);
    // Structural setup only: own the settings so callers can reuse their input records.
    const record: VehicleRecord = {
      body,
      settings: ownedSettings,
      state,
      bound: true,
    };
    rt.vehicles.set(body, record);
    rt.vehicleList.push(record);
    rt.commands.addVehicle(body, record.settings, state);
    return state;
  },
  /**
   * Submit transient controls; omitted steps use the host parking brake.
   *
   * @example
   * physics.vehicle.setInput(body, controls, 0.5);
   */
  setInput(body: number, controls: Readonly<VehicleInput>, gripScale = 1): void {
    if (!requireRuntime().vehicles.has(body)) throw new Error('Unknown guest vehicle');
    if (
      !Number.isFinite(controls.throttle) ||
      !Number.isFinite(controls.steer) ||
      !Number.isFinite(controls.brake) ||
      !Number.isFinite(controls.handbrake) ||
      !Number.isFinite(gripScale)
    )
      throw new Error('Vehicle controls must be finite');
    requireRuntime().commands.setVehicleInput(body, controls, gripScale);
  },
  /**
   * Teleport and clear motion, controls and handling history.
   *
   * @example
   * physics.vehicle.reset(body, position, rotation);
   */
  reset(body: number, position: Vec3, rotation: Quat): void {
    const rt = requireRuntime(),
      record = rt.vehicles.get(body);
    if (!record) throw new Error('Unknown guest vehicle');
    rt.commands.resetVehicle(body, position, rotation);
    record.state.speed = 0;
    record.state.steer = 0;
    record.state.supportBits = 0;
    record.state.reversing = false;
    record.state.braking = false;
    for (let i = 0; i < 4; i++) {
      const w = record.state.wheels[i];
      w.compression = 0;
      w.spin = 0;
      w.slip = 0;
      w.grip = 1;
    }
  },
  /**
   * Remove handling; the chassis remains alive. Safe to repeat.
   *
   * @example
   * physics.vehicle.remove(body);
   */
  remove(body: number): void {
    const rt = requireRuntime();
    if (forgetVehicle(rt, body)) rt.commands.removeVehicle(body);
  },
  /**
   * Borrow the last post-step state without allocating.
   *
   * @example
   * const speed = physics.vehicle.state(body)?.speed;
   */
  state(body: number): Readonly<VehicleState> | undefined {
    return requireRuntime().vehicles.get(body)?.state;
  },
};

/**
 * Forget attachment ownership when its body disappears.
 *
 * @param rt
 * @param body
 */
export function forgetVehicle(rt: import('./state').RuntimeState, body: number): boolean {
  const record = rt.vehicles.get(body);
  if (!record) return false;
  rt.vehicles.delete(body);
  const index = rt.vehicleList.indexOf(record);
  if (index >= 0) rt.vehicleList.splice(index, 1);
  return true;
}
