import type { ActorHandle } from '../../../types';

/**
 * Read the shared actor signal contract.
 *
 * @param actor Signal source, or a missing actor.
 * @returns Whether the signal reports on.
 * @example if (isSignalOn(lever)) openDoor(ctx, door);
 */
export function isSignalOn(actor: ActorHandle | null | undefined): boolean {
  return (actor?.state.signal as { on?: boolean } | undefined)?.on === true;
}
/**
 * Set a signal; allocate its record only during actor construction.
 *
 * @param self Signal source actor.
 * @param on Whether the signal reports on.
 * @example setSignal(self, true);
 */
export function setSignal(self: ActorHandle, on: boolean): void {
  const signal = self.state.signal as { on: boolean } | undefined;
  if (signal) signal.on = on;
  else self.state.signal = { on };
}
