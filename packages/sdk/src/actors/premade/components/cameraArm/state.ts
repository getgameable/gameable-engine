import type { ActorComponent } from '../../../components';
import { actorState } from '../../../state';
import type { CameraArmOptions } from './types';

export type Settings = Required<
  Omit<CameraArmOptions, 'probeMask' | 'attach' | 'offset' | 'rotation' | 'scale'>
> &
  Pick<CameraArmOptions, 'probeMask' | 'rotation'> & { length: number };
export const arms = new WeakMap<ActorComponent, Settings>();
export const STATE = 'camera:spring-arms';

// JSON-safe layout: socket xyz/xyzw/initialized [0..7], frame baseline origin
// [8..10], frame [11], baseline initialized [12], lagged origin [13..15],
// lagged rotation [16..19], baseline rotation [20..23], desired [24..27],
// target [28..31], unfixed xyz [32..34], collision flag [35], raw origin
// [36..38], baseline raw origin [39..41], baseline target [42..45],
// previous target [46..49], target arm length [50].

/**
 * Locate an arm's persisted socket.
 *
 * @param entity Arm component entity.
 * @param declaration Optional declaring component identity.
 * @returns Persisted socket storage or null before stepping.
 *
 * @example const record = armRecord(entity);
 */
export function armRecord(entity: number, declaration?: ActorComponent): number[] | null {
  const self = actorState(false)?.byEntity.get(entity);
  if (!self) return null;
  for (let i = 0; i < self.class.order.length; i++) {
    const name = self.class.order[i];
    const component = self.class.spec.components[name];
    if (
      self.components[name] !== entity ||
      !arms.has(component) ||
      (declaration && declaration !== component)
    )
      continue;
    const socket = (self.state[STATE] as Record<string, number[]> | undefined)?.[name];
    return socket?.[7] ? socket : null;
  }
  return null;
}
