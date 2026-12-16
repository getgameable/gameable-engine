/**
 * Persistent effects and one-shot bursts.
 *
 * @example const emitter = particleEffect('fire');
 */
export {
  particleEffect,
  activateEffect,
  deactivateEffect,
  spawnEmitterAtLocation,
  type ParticleEffectOptions,
} from './particleEffect';

/** @deprecated use particleEffect */
export { particleEffect as niagaraComponent } from './particleEffect';

/** @deprecated use ParticleEffectOptions */
export type { ParticleEffectOptions as NiagaraOptions } from './particleEffect';

/**
 * Dynamic arcade vehicle root and borrowed state.
 *
 * @example const root = vehicleMovement();
 */
export { vehicleMovement, vehicleStateOf, setVehicleInput, resetVehicle } from './vehicleMovement';
/**
 * Preset handling overrides.
 *
 * @example const options: VehicleOptions = { handling: 'grippy' };
 */
export type { VehicleOptions } from './vehicleSettings';
