import type { ActorComponent } from '../../components';
import { actorState } from '../../state';
import { vehicleMovementOf, vehicleStateOf } from '../components/vehicleMovement';

const names = ['wheel0', 'wheel1', 'wheel2', 'wheel3'];
/**
 * Internal visual component: suspension, steering and spin from borrowed telemetry.
 *
 * @returns Wheel presentation component.
 * @example const wheels = vehicleWheelVisuals();
 */
export function vehicleWheelVisuals(): ActorComponent {
  return {
    kind: 'scene',
    step(pawn) {
      const settings = vehicleMovementOf(pawn)?.settings;
      const state = vehicleStateOf(pawn);
      if (!settings || !state) return;
      const links = actorState().links;
      for (let i = 0; i < 4; i++) {
        const link = links.get(pawn.component(names[i]));
        if (!link) continue;
        const wheel = settings.wheels[i],
          telemetry = state.wheels[i];
        link.position[0] = wheel.mount[0];
        link.position[1] = wheel.mount[1] - wheel.restLength + telemetry.compression;
        link.position[2] = wheel.mount[2];
        const steer = wheel.steer ? -state.steer * 0.5 : 0;
        const spin = telemetry.spin * 0.5;
        link.rotation[0] = Math.cos(steer) * Math.sin(spin);
        link.rotation[1] = Math.sin(steer) * Math.cos(spin);
        link.rotation[2] = -Math.sin(steer) * Math.sin(spin);
        link.rotation[3] = Math.cos(steer) * Math.cos(spin);
      }
    },
  };
}
