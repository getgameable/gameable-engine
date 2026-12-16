import {
  Velocity,
  applyVehicleImpulse,
  endPhase,
  gameState,
  resetVehicle,
  vehicleStateOf,
  type GameContext,
} from 'gameable';
import { classNames, driftTiers, kartClasses, rules } from './content';
import {
  boost,
  brains,
  cars,
  charge,
  gateSeen,
  itemClock,
  race,
  run,
  stalled,
  startAt,
  wrongWay,
} from './state';
import { useItem } from './items';
import { pads } from './pads';
import { resumeBot } from './grid';

const thrust = { x: 0, y: 0, z: 0 };
const tierKeys = driftTiers.keys();
const finishSpots = Array.from({ length: 6 }, (_, i) => ({ x: 46, y: 0.8, z: -15 + i * 5 }));

export function driving(ctx: GameContext): void {
  const state = gameState();
  run.countdown = state?.props.phaseTimeRemaining ?? 3;
  const throttle = ctx.input.isDown('W');
  if (run.phase === 'countdown' && throttle && !run.wasThrottle) startAt[0] = run.countdown;
  run.wasThrottle = throttle;
  if (run.phase === 'results' && ctx.input.pressed('R')) endPhase(ctx);
  if (run.phase !== 'racing') {
    for (let i = 0; i < cars.length; i++) cars[i].state.frozen = true;
    return;
  }
  if (run.seconds === 0 && throttle && startAt[0] >= 0 && startAt[0] <= rules.startWindow)
    boost[0] = rules.startBoost;
  run.seconds += ctx.dt;
  pads.step(ctx);
  let finished = 0;
  for (let i = 0; i < cars.length; i++) {
    const car = cars[i],
      progress = race.progress(i + 1);
    const done = progress?.status === 'finished';
    car.state.frozen = done;
    if (done) {
      finished++;
      if (car.state.parked !== true) {
        // Clear the finish gate so later drivers can cross without parked traffic.
        resetVehicle(ctx, car, finishSpots[i], 0);
        car.state.parked = true;
      }
      continue;
    }
    const telemetry = vehicleStateOf(car),
      speed = Math.hypot(Velocity.x[car.entity], Velocity.z[car.entity]);
    const steer =
      i === 0
        ? ctx.input.isDown('A') || ctx.input.isDown('D')
        : Math.abs(telemetry?.steer ?? 0) > 0.08;
    const drifting = i === 0 ? ctx.input.isDown('Space') : steer && speed > 7 && i % 2 === 1;
    if (drifting && steer && speed > 4 && telemetry?.supportBits) charge[i] += ctx.dt;
    else if (!drifting && charge[i] > 0) {
      let seconds = 0;
      for (let tier = 0; tier < tierKeys.length; tier++) {
        const row = driftTiers.get(tierKeys[tier])!;
        if (charge[i] + 0.0001 >= row.charge) seconds = Math.max(seconds, row.seconds);
      }
      boost[i] = Math.max(boost[i], seconds);
      charge[i] = 0;
    }
    const p = car.position;
    const stats = kartClasses.get(classNames[i])!;
    const radius = Math.hypot(p.x, p.z),
      offroad = radius < 22 || radius > 38;
    // Grip volumes own traction; this terrain policy also limits straight-line pace.
    if (offroad && speed > rules.offroadSpeed) {
      const slow = Math.min(1, ctx.dt * 4) * stats.weight;
      thrust.x = -Velocity.x[car.entity] * slow;
      thrust.y = 0;
      thrust.z = -Velocity.z[car.entity] * slow;
      applyVehicleImpulse(ctx, car, thrust, p);
    }
    if (boost[i] > 0) {
      const impulse = stats.weight * rules.boostAcceleration * ctx.dt;
      const direction = (telemetry?.speed ?? 0) < 0 ? -1 : 1;
      thrust.x = speed > 0.1 ? (Velocity.x[car.entity] / speed) * direction * impulse : 0;
      thrust.y = 0;
      thrust.z = speed > 0.1 ? (Velocity.z[car.entity] / speed) * direction * impulse : impulse;
      applyVehicleImpulse(ctx, car, thrust, p);
      boost[i] = Math.max(0, boost[i] - ctx.dt);
    }
    // CCW circuit's forward tangent is (-z, x); no camera/yaw manipulation.
    wrongWay[i] = Number(
      speed > 2 && -p.z * Velocity.x[car.entity] + p.x * Velocity.z[car.entity] < -radius,
    );
    if (i > 0) {
      const brain = brains[i - 1].state.aiMovement as { moving: boolean };
      const accepted = (progress?.completedLaps ?? 0) * 4 + (progress?.lastGate ?? 0);
      if (gateSeen[i] !== accepted) {
        gateSeen[i] = accepted;
        stalled[i] = 0;
      } else stalled[i] += ctx.dt;
      // A missed gate can leave a moving bot orbiting without valid progress.
      if ((!brain.moving || stalled[i] >= rules.botRescueSeconds) && race.respawn(ctx, i + 1)) {
        resumeBot(ctx, i);
        stalled[i] = 0;
      }
      itemClock[i] += ctx.dt;
      if (itemClock[i] > 2 + i * 0.3) {
        useItem(ctx, i);
        itemClock[i] = 0;
      }
    }
  }
  if (ctx.input.pressed('E')) useItem(ctx, 0);
  if (finished === cars.length) endPhase(ctx);
}
