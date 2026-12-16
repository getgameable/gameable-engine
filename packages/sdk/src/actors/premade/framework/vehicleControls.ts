import type { GameContext } from '../../../defineGame';
import type { KeyName } from '../../../keycodes';
import { inputFor, pawnOf } from '../../framework/possession';
import { actorState } from '../../state';
import { beforeActorSteps } from '../../stepHooks';
import type { ActorHandle } from '../../types';
import { setVehicleInput, vehicleMovementOf } from '../components/vehicleMovement';

/**
 * Key bindings saved with the controller. Set controller.state.frozen or pawn.state.frozen to park.
 *
 * @example bindVehicleInput(controller, { brake: 'Control' });
 */
export interface VehicleBindings {
  left?: KeyName;
  right?: KeyName;
  reverse?: KeyName;
  forward?: KeyName;
  handbrake?: KeyName;
  brake?: KeyName;
}
const KEY = 'vehicle:bindings';
const controls = { throttle: 0, steer: 0, brake: 0, handbrake: 0 };
/**
 * Bind a seated PlayerController; collection precedes all pawn component steps.
 *
 * @param controller Controller actor.
 * @param bindings Optional key overrides.
 * @example bindVehicleInput(controller, { brake: 'Control' });
 */
export function bindVehicleInput(controller: ActorHandle, bindings: VehicleBindings = {}): void {
  controller.state[KEY] = {
    left: 'A',
    right: 'D',
    reverse: 'S',
    forward: 'W',
    handbrake: 'Space',
    ...bindings,
  };
}
/**
 * Collect every bound controller without changing actor traversal order.
 *
 * @param ctx Frame context.
 */
function collect(ctx: GameContext): void {
  const state = actorState(false);
  if (!state) return;
  for (let i = 0; i < state.limit; i++) {
    const controller = state.list[i];
    if (!controller.alive || controller.pending) continue;
    const bindings = controller.state[KEY] as VehicleBindings | undefined;
    if (!bindings) continue;
    const pawn = state.byEntity.get(pawnOf(controller));
    if (!pawn?.alive || pawn.pending || !vehicleMovementOf(pawn)) continue;
    const input = inputFor(ctx, pawn);
    controls.throttle = controls.steer = controls.brake = 0;
    controls.handbrake = 1;
    if (input && controller.state.frozen !== true && pawn.state.frozen !== true) {
      const axis = input.axis2(
        bindings.left ?? 'A',
        bindings.right ?? 'D',
        bindings.reverse ?? 'S',
        bindings.forward ?? 'W',
      );
      controls.throttle = axis.y;
      controls.steer = axis.x;
      controls.handbrake = Number(input.isDown(bindings.handbrake ?? 'Space'));
      controls.brake = bindings.brake ? Number(input.isDown(bindings.brake)) : 0;
    }
    setVehicleInput(pawn, controls);
  }
}
beforeActorSteps.push(collect);
