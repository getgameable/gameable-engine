import type { ArcadeVehicle } from './arcadeVehicle';
import { computeTireForces } from './tires';

/**
 * Apply bounded contact forces and a torque couple without changing pose/velocity.
 *
 * @param car - World-owned attachment and persistent scratch.
 * @param dt - Fixed step duration in seconds.
 * @example
 * applyVehicleForces(vehicle, 1 / 60);
 */
export function applyVehicleForces(car: ArcadeVehicle, dt: number): void {
  // Axle load transfer is bounded by the supported wheel's own load.
  for (let i = 0; i < 4; i += 2) {
    const a = car.contacts[i],
      b = car.contacts[i + 1];
    if (!a.supported || !b.supported) continue;
    const fa = car.output.wheels[i],
      fb = car.output.wheels[i + 1];
    const transfer = Math.max(
      -fa.normal,
      Math.min(fb.normal, (a.compression - b.compression) * car.settings.antiRoll),
    );
    fa.normal += transfer;
    fb.normal -= transfer;
  }
  for (let i = 0; i < 4; i++) {
    const c = car.contacts[i],
      force = car.output.wheels[i];
    if (!c.supported) continue;
    computeTireForces(
      car.settings,
      c.forwardSpeed,
      c.lateralSpeed,
      c.forwardSlip,
      force.forward,
      car.output.state.wheels[i].grip * car.gripScale,
      force,
    );
    for (let k = 0; k < 3; k++)
      car.impulse[k] =
        dt *
        (c.normal[k] * force.normal + c.forward[k] * force.forward + c.lateral[k] * force.lateral);
    car.world.applyImpulse(car.body, car.impulse, c.point);
    const support = car.bodyOf(c.support);
    if (support?.IsDynamic()) {
      for (let k = 0; k < 3; k++) car.impulse[k] = -car.impulse[k];
      car.world.applyImpulse(c.support, car.impulse, c.point);
    }
  }
  for (let k = 0; k < 3; k++) car.impulse[k] = -car.up[k] * car.output.downforce * dt;
  car.world.applyImpulse(car.body, car.impulse);
  // Bounded torque couple aligns chassis up without erasing collision rotation.
  const axisX = -car.up[2],
    axisZ = car.up[0];
  const length = Math.hypot(axisX, axisZ);
  if (length > 1e-6) {
    const impulse = (car.output.uprightTorque * dt * 0.5) / length;
    car.impulse[0] = -axisZ * impulse;
    car.impulse[1] = 0;
    car.impulse[2] = axisX * impulse;
    car.down[0] = car.pose[0];
    car.down[1] = car.pose[1] + 1;
    car.down[2] = car.pose[2];
    car.world.applyImpulse(car.body, car.impulse, car.down);
    for (let k = 0; k < 3; k++) car.impulse[k] = -car.impulse[k];
    car.down[1] -= 2;
    car.world.applyImpulse(car.body, car.impulse, car.down);
  }
}
