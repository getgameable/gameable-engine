import './save';
export { LevelSettings } from './LevelSettings';
export { PlayerStart } from './PlayerStart';
export { TargetPoint } from './TargetPoint';
export { TriggerBox } from './TriggerBox';
export { TriggerSphere } from './TriggerSphere';
export { TriggerCapsule } from './TriggerCapsule';
export { BlockingVolume } from './BlockingVolume';
export { KillVolume } from './KillVolume';
export { DamageVolume } from './DamageVolume';
export { PhysicsVolume } from './PhysicsVolume';
export { onTrigger, type TriggerHandlers } from './onTrigger';
export { respawnPlayer, setRespawnPoint, choosePlayerStart } from './respawnPlayer';
export { physicsVolumeAt } from './PhysicsVolume';
export { actorContains } from '../../overlaps';
export { ForceField, type ForceFieldProps } from './ForceField';

/** Solo reverb regions. @example const cls = AudioVolume; */
export { AudioVolume, type AudioVolumeProps } from './AudioVolume';
export { PhysicsJoint, type PhysicsJointProps } from './PhysicsJoint';
export { NavigationBounds, type NavigationBoundsProps } from './NavigationBounds';
export { NavigationModifier, type NavigationModifierProps } from './NavigationModifier';
export { NavigationLink, type NavigationLinkProps } from './NavigationLink';
export { PostProcessVolume } from './PostProcessVolume';
export { HeightFog } from './HeightFog';

/** @deprecated use LevelSettings */
export { LevelSettings as WorldSettings } from './LevelSettings';

/** @deprecated use KillVolume */
export { KillVolume as KillZVolume } from './KillVolume';

/** @deprecated use DamageVolume */
export { DamageVolume as PainCausingVolume } from './DamageVolume';

/** @deprecated use ForceField */
export { ForceField as RadialForceActor } from './ForceField';

/** @deprecated use ForceFieldProps */
export type { ForceFieldProps as RadialForceProps } from './ForceField';

/** @deprecated use PhysicsJoint */
export { PhysicsJoint as PhysicsConstraintActor } from './PhysicsJoint';

/** @deprecated use PhysicsJointProps */
export type { PhysicsJointProps as PhysicsConstraintProps } from './PhysicsJoint';

/** @deprecated use NavigationBounds */
export { NavigationBounds as NavMeshBoundsVolume } from './NavigationBounds';

/** @deprecated use NavigationBoundsProps */
export type { NavigationBoundsProps as NavMeshBoundsProps } from './NavigationBounds';

/** @deprecated use NavigationModifier */
export { NavigationModifier as NavModifierVolume } from './NavigationModifier';

/** @deprecated use NavigationModifierProps */
export type { NavigationModifierProps as NavModifierProps } from './NavigationModifier';

/** @deprecated use NavigationLink */
export { NavigationLink as NavLinkProxy } from './NavigationLink';

/** @deprecated use NavigationLinkProps */
export type { NavigationLinkProps as NavLinkProps } from './NavigationLink';

/** @deprecated use HeightFog */
export { HeightFog as ExponentialHeightFog } from './HeightFog';
