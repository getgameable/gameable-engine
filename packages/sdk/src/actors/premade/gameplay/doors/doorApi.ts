import type { ActorHandle } from '../../../types';
import type { GameContext } from '../../../../defineGame';
import { kitState, type DoorCoreProps, type DoorStatus, type DoorRuntime } from './doorState';

const statusViews = new WeakMap<DoorRuntime, Readonly<DoorStatus>>();
/**
 * Allocate a frozen, live status view during construction or restore.
 *
 * @param door Kit door instance.
 * @example prepareDoorStatus(self);
 */
export function prepareDoorStatus(door: ActorHandle<DoorCoreProps>): void {
  const s = kitState(door);
  statusViews.set(
    s,
    Object.freeze({
      get phase() {
        return s.phase;
      },
      get fraction() {
        return s.fraction;
      },
      get locked() {
        return !!door.props.lockedBy;
      },
    }),
  );
}

/**
 * Request opening; a locked door must be unlocked first.
 *
 * @param ctx Current guest context.
 * @param door Kit door instance.
 * @example openDoor(ctx, door);
 */
export function openDoor(ctx: GameContext, door: ActorHandle<DoorCoreProps>): void {
  const s = kitState(door);
  if (door.props.lockedBy || s.target || !door.props.enabled) return;
  if (s.fraction === 0) s.direction = 1;
  s.target = true;
  s.opened = true;
  s.wait = 0;
  s.phase = 'opening';
  if (door.props.openSound) ctx.audio.play(door.props.openSound, s.audio);
}
/**
 * Request closing unless stayOpen has latched.
 *
 * @param ctx Current guest context.
 * @param door Kit door instance.
 * @example closeDoor(ctx, door);
 */
export function closeDoor(ctx: GameContext, door: ActorHandle<DoorCoreProps>): void {
  const s = kitState(door);
  if (!s.target || (door.props.stayOpen && s.opened) || !door.props.enabled) return;
  s.target = false;
  s.wait = 0;
  s.phase = 'closing';
  if (door.props.closeSound) ctx.audio.play(door.props.closeSound, s.audio);
}
/**
 * Lock future opening requests with an inventory item.
 *
 * @param door Kit door instance.
 * @param item Required inventory item id.
 * @example lockDoor(door, 'key');
 */
export function lockDoor(door: ActorHandle<DoorCoreProps>, item: string): void {
  door.props.lockedBy = item;
  kitState(door).locked = !!item;
}
/**
 * Clear the required key. Player unlocks additionally fire onUnlocked.
 *
 * @param door Kit door instance.
 * @example unlockDoor(door);
 */
export function unlockDoor(door: ActorHandle<DoorCoreProps>): void {
  door.props.lockedBy = '';
  kitState(door).locked = false;
}
/**
 * Whether the door is fully open.
 *
 * @param door Kit or legacy door instance.
 * @returns Whether the panel is fully open.
 * @example if (isDoorOpen(door)) leave();
 */
export function isDoorOpen(door: ActorHandle): boolean {
  const kit = door.state.doorKit as DoorStatus | undefined;
  if (kit) return kit.fraction === 1;
  return (door.state.door as { fraction?: number } | undefined)?.fraction === 1;
}
/**
 * Marker-based identification, including legacy Door and derived specs.
 *
 * @param actor Candidate actor instance.
 * @returns Whether the actor carries the door marker.
 * @example if (isDoor(actor)) console.log(actor.name);
 */
export function isDoor(actor: ActorHandle | null | undefined): boolean {
  return actor?.hasTag('gameable:door') === true;
}
/**
 * Borrow a read-only status view; do not retain it across restore.
 *
 * @param door Kit door instance.
 * @returns Frozen live view of phase, fraction and lock status.
 * @example console.log(doorState(door).locked);
 */
export function doorState(door: ActorHandle<DoorCoreProps>): Readonly<DoorStatus> {
  const s = kitState(door);
  const view = statusViews.get(s);
  if (!view) throw new Error('Door status was not initialized');
  return view;
}
