import { actorState } from '../../../state';
import { stepActorAttachments } from '../../../attachment';
import { activeRuntime } from '../../../../runtime';
import type { ActorHandle } from '../../../types';

/**
 * Paint a draw-only switch component once during construction.
 *
 * @param self Signal source.
 * @param part Component name.
 * @example paintSwitch(self, 'handle');
 */
export function paintSwitch(
  self: ActorHandle<{ colour: [number, number, number] }>,
  part: string,
): void {
  const rgb = self.props.colour;
  activeRuntime().commands.setMaterialParam(self.component(part), 'color', {
    tag: 'color',
    val: { r: rgb[0], g: rgb[1], b: rgb[2], a: 1 },
  });
}

/**
 * Move the lever about its local X pivot, preserving the actor's authored frame.
 *
 * @param self Lever instance.
 * @param fraction Saved animation fraction.
 * @example poseLever(self, 1);
 */
export function poseLever(self: ActorHandle, fraction: number): void {
  const link = actorState().links.get(self.component('handle'));
  if (!link) throw new Error('Lever handle attachment is missing');
  const angle = ((fraction - 0.5) * Math.PI) / 2;
  link.position[1] = Math.cos(angle) * 0.15;
  link.position[2] = 0.08 + Math.sin(angle) * 0.15;
  link.rotation[0] = Math.sin(angle / 2);
  link.rotation[3] = Math.cos(angle / 2);
  stepActorAttachments();
}

/**
 * Sink the visible plate three centimetres while pressed.
 *
 * @param self Plate instance.
 * @param on Current signal.
 * @example posePlate(self, true);
 */
export function posePlate(self: ActorHandle, on: boolean): void {
  const link = actorState().links.get(self.component('plate'));
  if (!link) throw new Error('PressurePlate attachment is missing');
  link.position[1] = on ? 0.01 : 0.04;
  stepActorAttachments();
}
