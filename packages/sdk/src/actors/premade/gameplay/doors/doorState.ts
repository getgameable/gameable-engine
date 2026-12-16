import type { InteractableProps } from '../interactable';
import type { ActorHandle } from '../../../types';
import type { Quat, Vec3 } from '../../../../types';

/**
 * Shared authored door properties.
 *
 * @example const props: Partial<DoorCoreProps> = { lockedBy: 'key' };
 */
export interface DoorCoreProps extends InteractableProps {
  /** Closed doorway width in metres. */
  width: number;
  /** Closed doorway height in metres. */
  height: number;
  /** Leaf thickness in metres. */
  thickness: number;
  seconds: number;
  startOpen: boolean;
  autoCloseSeconds: number;
  lockedBy: string;
  consumeKey: boolean;
  stayOpen: boolean;
  openPrompt: string;
  closePrompt: string;
  lockedPrompt: string;
  lockedMessage: string;
  openSound: string;
  closeSound: string;
  lockedSound: string;
  colour: [number, number, number];
  look: 'wood' | 'metal' | 'none';
  opensWhen: string[];
  toggledBy: 'interact' | 'signal' | 'proximity';
}
/**
 * Borrowed door status.
 *
 * @example console.log(doorState(door).phase);
 */
export interface DoorStatus {
  readonly phase: 'closed' | 'opening' | 'open' | 'closing';
  readonly fraction: number;
  readonly locked: boolean;
}
/**
 * Serialized runtime state, allocated once on spawn.
 *
 * @example const state = kitState(self);
 */
export interface DoorRuntime {
  phase: DoorStatus['phase'];
  fraction: number;
  locked: boolean;
  target: boolean;
  opened: boolean;
  wait: number;
  lastToggle: number;
  direction: number;
  home: Vec3;
  rotation: Quat;
  xAxis: Vec3;
  yAxis: Vec3;
  normal: Vec3;
  crossings: { entity: number; x: number; y: number; z: number; seen: boolean; inRange: boolean }[];
  audio: { entity: number };
}
/**
 * Borrow the saved kit state.
 *
 * @param self Kit door instance.
 * @returns Borrowed serialized runtime state.
 * @example const fraction = kitState(self).fraction;
 */
export function kitState(self: ActorHandle): DoorRuntime {
  const state = self.state.doorKit as DoorRuntime | undefined;
  if (!state) throw new Error('Expected a kit door');
  return state;
}
