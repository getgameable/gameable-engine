export { PickupActor } from './pickup';
export type { PickupProps, PickupGive } from './pickup';
export * from './interactable';
export * from './door';
export * from './spawner';
export * from './checkpointVolume';
export * from './jumpPad';
export * from './movingPlatform';
export * from './projectile';
export { configureGameplayActors, score } from './services';
export { registerActorPart } from '../../state';
export * from './movement/rotatingMovement';
export * from './movement/waypointMovement';
export * from './movement/projectileMovement';

export { HingedDoor, type HingedDoorProps } from './doors/HingedDoor';
export { SlidingDoor, type SlidingDoorProps } from './doors/SlidingDoor';
export {
  openDoor,
  closeDoor,
  lockDoor,
  unlockDoor,
  isDoorOpen,
  isDoor,
  doorState,
} from './doors/doorApi';
export type { DoorCoreProps, DoorStatus } from './doors/doorState';
export { isSignalOn, setSignal } from './doors/signals';
export { DoubleDoor, type DoubleDoorProps } from './doors/DoubleDoor';
export { AutomaticDoor, type AutomaticDoorProps } from './doors/AutomaticDoor';
export { Gate, type GateProps } from './doors/Gate';
export { TrapDoor, type TrapDoorProps } from './doors/TrapDoor';
export { Lever, type LeverProps } from './switches/Lever';
export { PressurePlate, type PressurePlateProps } from './switches/PressurePlate';
export { LevelDoor, type LevelDoorProps } from './doors/LevelDoor';
export { arriveAtLevelStart } from './doors/levelArrival';

export { VehicleGripVolume, type VehicleGripVolumeProps } from './VehicleGripVolume';
export { SoftPlatform, dropThroughPlatform } from './softPlatform';
