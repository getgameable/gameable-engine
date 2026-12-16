/** Shared attachment ownership for page and authority adapters. */
import type { PhysicsService } from '@gameable/physics-jolt';
import type { AddVehicleCmd, ResetVehicleCmd, SetVehicleInputCmd } from '@gameable/sdk';

type ArcadeVehicle = ReturnType<PhysicsService['createArcadeVehicle']>;

const bridges = new WeakMap<PhysicsService, VehicleBridge>();
/**
 * One bridge per physics world; both adapters and the post-step reader share it.
 *
 * @param world
 * @example const bridge = vehicleBridge(physics);
 */
export function vehicleBridge(world: PhysicsService): VehicleBridge {
  let bridge = bridges.get(world);
  if (!bridge) {
    bridge = new VehicleBridge(world);
    bridges.set(world, bridge);
  }
  return bridge;
}
/**
 * Handles never survive body removal/recycling. Repeated add is idempotent.
 *
 * @example vehicleBridge(world).add(command);
 */
export class VehicleBridge {
  private readonly cars: ArcadeVehicle[] = [];
  private readonly pose = {
    position: [0, 0, 0] as [number, number, number],
    rotation: [0, 0, 0, 1] as [number, number, number, number],
  };
  private rows = new Float32Array(2);
  private readonly views: (Float32Array | undefined)[] = [];
  constructor(private readonly world: PhysicsService) {}
  /**
   * Attach lazily after add-body; an existing live attachment is preserved.
   *
   * @param c
   */
  add(c: AddVehicleCmd): void {
    if (this.find(c.body)) return;
    this.cars.push(this.world.createArcadeVehicle(c.body, c.settings, c.initialState));
  }
  /**
   * Forward transient normalized controls.
   *
   * @param c
   */
  input(c: SetVehicleInputCmd): void {
    const car = this.find(c.body);
    if (car) this.world.setVehicleInput(car, c.controls, c.gripScale);
  }
  /**
   * Reset clears the solver's controls and modifier history as well as pose.
   *
   * @param c
   */
  reset(c: ResetVehicleCmd): void {
    const car = this.find(c.body);
    if (!car) return;
    const p = this.pose.position,
      q = this.pose.rotation;
    p[0] = c.position.x;
    p[1] = c.position.y;
    p[2] = c.position.z;
    q[0] = c.rotation.x;
    q[1] = c.rotation.y;
    q[2] = c.rotation.z;
    q[3] = c.rotation.w;
    this.world.resetVehicle(car, this.pose);
  }
  /**
   * Release handling before body removal; repeat-safe.
   *
   * @param body
   */
  remove(body: number): void {
    for (let i = this.cars.length - 1; i >= 0; i--)
      if (this.cars[i].body === body) {
        this.world.removeVehicle(this.cars[i]);
        this.cars.splice(i, 1);
      }
  }
  /** Capture beside readBodies, after physics:stepped. Memoized views allocate only on growth. */
  read(): Float32Array {
    for (let i = this.cars.length - 1; i >= 0; i--) if (!this.cars[i].live) this.cars.splice(i, 1);
    const size = 2 + this.cars.length * 22;
    if (this.rows.length < size) {
      this.rows = new Float32Array(Math.max(size, this.rows.length * 2));
      this.views.length = 0;
    }
    const rows = this.rows;
    rows[0] = 1;
    rows[1] = 22;
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i],
        s = this.world.vehicleState(car),
        k = 2 + i * 22;
      rows[k] = car.body;
      rows[k + 1] = s.speed;
      rows[k + 2] = s.supportBits;
      rows[k + 3] = s.steer;
      rows[k + 4] = Number(s.reversing);
      rows[k + 5] = Number(s.braking);
      for (let j = 0; j < 4; j++) {
        const w = s.wheels[j],
          n = k + 6 + j * 4;
        rows[n] = w.compression;
        rows[n + 1] = w.spin;
        rows[n + 2] = w.slip;
        rows[n + 3] = w.grip;
      }
    }
    return this.views[this.cars.length] ?? (this.views[this.cars.length] = rows.subarray(0, size));
  }
  private find(body: number): ArcadeVehicle | undefined {
    for (let i = 0; i < this.cars.length; i++)
      if (this.cars[i].body === body && this.cars[i].live) return this.cars[i];
    return undefined;
  }
}
