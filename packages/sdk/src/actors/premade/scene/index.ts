/**
 * MeshActor.
 *
 * @example const cls = MeshActor;
 */
export { MeshActor } from './MeshActor';
/**
 * CharacterActor.
 *
 * @example const cls = CharacterActor;
 */
export { CharacterActor } from './CharacterActor';
/**
 * PointLight.
 *
 * @example const cls = PointLight;
 */
export { PointLight } from './PointLight';
/**
 * SpotLight.
 *
 * @example const cls = SpotLight;
 */
export { SpotLight } from './SpotLight';
/**
 * DirectionalLight.
 *
 * @example const cls = DirectionalLight;
 */
export { DirectionalLight } from './DirectionalLight';
/**
 * WorldText.
 *
 * @example const cls = WorldText;
 */
export { WorldText } from './WorldText';
/**
 * Ambient playback.
 *
 * @example playAmbientSound(ctx, ambient);
 */
export { AmbientSound, playAmbientSound, stopAmbientSound } from './AmbientSound';
/**
 * View targets.
 *
 * @example activateCamera(ctx, view);
 */
export { CameraActor, activateCamera, deactivateCamera } from './CameraActor';
/**
 * Persistent particle actor.
 *
 * @example const cls = ParticleEffect;
 */
export { ParticleEffect } from './ParticleEffect';

/** @deprecated use MeshActor */
export { MeshActor as StaticMeshActor } from './MeshActor';

/** @deprecated use WorldText */
export { WorldText as TextRenderActor } from './WorldText';

/** @deprecated use ParticleEffect */
export { ParticleEffect as NiagaraActor } from './ParticleEffect';

/**
 * Independent scene capture actor.
 *
 * @example const cls = SceneCaptureActor;
 */
export { SceneCaptureActor } from './SceneCaptureActor';

/** Placeable six-face reflection capture with an enabled prop.
 *
 * @example const probe = spawnActor(ctx, SceneCaptureCubeActor);
 */
export { SceneCaptureCubeActor } from './SceneCaptureCubeActor';
