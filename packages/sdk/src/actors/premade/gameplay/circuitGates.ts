import { actorState } from '../../state';
import { afterGameplayInit } from '../../../gameplay/hooks';
import type { CircuitOptions } from '../../../gameplay/circuit/types';
import type { CheckpointProps } from './checkpointVolume';
import type { ActorHandle } from '../../types';

/**
 * Resolve and validate lap actors against the named circuit gates during init.
 *
 * @param options Circuit configuration.
 * @example validateCircuitGates(options);
 */
export function validateCircuitGates(options: CircuitOptions): void {
  const gates = actorState().list.filter(
    (a) =>
      a.alive &&
      a.class.name === 'CheckpointVolume' &&
      (a.props as CheckpointProps).mode === 'lap' &&
      (a.props as CheckpointProps).raceId === options.id,
  ) as ActorHandle<CheckpointProps>[];
  for (let i = 0; i < options.gates.length; i++) {
    const name = options.gates[i];
    if (typeof name !== 'string') continue;
    const actor = actorState().list.find((a) => a.alive && a.name === name);
    if (actor?.class.name !== 'CheckpointVolume') continue;
    const props = actor.props as CheckpointProps;
    if (props.mode !== 'lap') continue;
    if (props.raceId !== options.id)
      throw new Error(`Lap gate ${name}: raceId must match circuit ${options.id}`);
  }
  if (!gates.length) return;
  if (gates.length < 2) throw new Error(`Circuit ${options.id}: lap mode needs at least 2 gates`);
  if (gates.length !== options.gates.length)
    throw new Error(`Circuit ${options.id}: gates must list every lap gate exactly once`);
  const seen = new Set<number>();
  for (const a of gates) {
    const order = a.props.order;
    if (!Number.isInteger(order) || order < 0 || order >= gates.length || seen.has(order))
      throw new Error(
        `Circuit ${options.id}: lap gate order must be unique and dense 0..${String(gates.length - 1)}`,
      );
    seen.add(order);
  }
  for (const a of gates) {
    const order = a.props.order;
    if (options.gates[order] !== a.name)
      throw new Error(
        `Circuit ${options.id}: gate ${a.name} must be listed at order ${String(order)}`,
      );
  }
}

afterGameplayInit.push(() => {
  const state = actorState(false);
  if (!state) return;
  for (const a of state.list) {
    if (!a.alive || a.class.name !== 'CheckpointVolume') continue;
    const p = a.props as CheckpointProps;
    if (p.mode === 'lap' && (!p.raceId || !state.parts.has(`circuit:${p.raceId}`)))
      throw new Error(`Lap gate ${a.name}: no initialized circuit matching raceId '${p.raceId}'`);
  }
});
