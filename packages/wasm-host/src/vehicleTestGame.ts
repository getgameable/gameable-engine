/** Boundary fixture: low-level guest car, with all simulation on the host. */
import { defineGame, physics, prefab, RigidBody } from '@gameable/sdk';

import type { VehicleSettings, VehicleState } from '@gameable/sdk';

export const settings: VehicleSettings = {
  halfExtents: [0.9, 0.4, 1.8],
  mass: 1200,
  wheels: [
    {
      mount: [-0.8, 0, 1.3],
      radius: 0.34,
      restLength: 0.4,
      travel: 0.3,
      springHz: 2,
      dampingRatio: 0.8,
      steer: true,
      driven: true,
      handbrake: false,
    },
    {
      mount: [0.8, 0, 1.3],
      radius: 0.34,
      restLength: 0.4,
      travel: 0.3,
      springHz: 2,
      dampingRatio: 0.8,
      steer: true,
      driven: true,
      handbrake: false,
    },
    {
      mount: [-0.8, 0, -1.3],
      radius: 0.34,
      restLength: 0.4,
      travel: 0.3,
      springHz: 2,
      dampingRatio: 0.8,
      steer: false,
      driven: true,
      handbrake: true,
    },
    {
      mount: [0.8, 0, -1.3],
      radius: 0.34,
      restLength: 0.4,
      travel: 0.3,
      springHz: 2,
      dampingRatio: 0.8,
      steer: false,
      driven: true,
      handbrake: true,
    },
  ],
  maxSpeed: 40,
  reverseSpeed: 12,
  acceleration: 8,
  brakeDeceleration: 14,
  reverseAsBrake: true,
  steerAngle: 32,
  steerRate: 120,
  steeringBySpeed: [
    [0, 1],
    [15, 0.65],
    [40, 0.3],
  ],
  gripBySlip: [
    [0, 1.1],
    [0.2, 1.1],
    [1, 0.77],
  ],
  rearHandbrakeGrip: 0.2,
  driftRecovery: 0.6,
  rollingDrag: 0.2,
  downforce: 2,
  antiRoll: 6000,
  uprightAssist: 1500,
  airControl: 0,
};

export function initialVehicleState(): VehicleState {
  return {
    speed: 0,
    supportBits: 0,
    steer: 0,
    reversing: false,
    braking: false,
    wheels: Array.from({ length: 4 }, () => ({ compression: 0, spin: 0, slip: 0, grip: 1 })),
  };
}

const Chassis = prefab({
  body: { shape: 'box', dims: [0.9, 0.4, 1.8], kind: 'dynamic', mass: 1200 },
});
const controls = { throttle: 1, steer: 0, brake: 0, handbrake: 0 };
const position = { x: 0, y: 0.8, z: 0 };
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const hud = { speed: 0, steer: 0, spin: 0, support: 0 };
let body = 0;
export default defineGame({
  init(ctx) {
    const entity = ctx.spawn(Chassis, position);
    body = RigidBody.handle[entity];
    physics.vehicle.create(body, settings);
  },
  update(ctx) {
    const state = physics.vehicle.state(body);
    if (state) {
      hud.speed = state.speed;
      hud.steer = state.steer;
      hud.spin = state.wheels[0].spin;
      hud.support = state.supportBits;
      ctx.hud.set(hud);
    }
    controls.steer = ctx.frame > 90 ? 0.13 : 0;
    if (ctx.frame === 150) physics.vehicle.reset(body, position, rotation);
    if (ctx.frame === 170) physics.vehicle.remove(body);
    if (ctx.frame < 170)
      physics.vehicle.setInput(body, controls, ctx.frame > 100 && ctx.frame < 130 ? 0.6 : 1);
  },
});
