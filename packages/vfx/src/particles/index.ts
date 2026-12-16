/**
 * Creates the host's two GPU particle pools in a scene.
 *
 * @param scene - Scene that owns the meshes.
 * @param options - Capacity, seed and entity lookup.
 * @returns A particle service.
 * @example
 * ```ts
 * import { Scene } from 'three/webgpu';
 * import { createParticles } from 'gameable/vfx';
 * const particles = createParticles(new Scene(), { seed: 42 });
 * particles.update(0, 0);
 * particles.dispose();
 * ```
 */
export { createParticles } from './system';

/**
 * Particle service, including lazy alive statistics and scene objects.
 *
 * @example
 * ```ts
 * import { Scene } from 'three/webgpu';
 * import { createParticles, type Particles } from 'gameable/vfx';
 * const particles: Particles = createParticles(new Scene());
 * console.log(particles.objects.length); // 2
 * particles.dispose();
 * ```
 */
export type { Particles } from './system';

/**
 * Pool capacity, presentation seed and optional entity resolver.
 *
 * @example
 * ```ts
 * import { Scene } from 'three/webgpu';
 * import { createParticles, type ParticlesOptions } from 'gameable/vfx';
 * const options: ParticlesOptions = { capacity: 1024, seed: 7 };
 * const particles = createParticles(new Scene(), options);
 * particles.dispose();
 * ```
 */
export type { ParticlesOptions } from './system';

/**
 * Reusable structural copy of the effect WIT command.
 *
 * @example
 * ```ts
 * import type { EffectCommand } from 'gameable/vfx';
 * const command: EffectCommand = {
 *   action: 'play', effect: 0, preset: 'hit-sparks',
 *   position: { x: 0, y: 1, z: 0 }, direction: { x: 0, y: 1, z: 0 },
 *   scale: 1, intensity: 1,
 * };
 * console.log(command.preset);
 * ```
 */
export type { EffectCommand } from './types';

/**
 * Built-in parameters in metres, seconds, and linear RGB.
 *
 * @example
 * ```ts
 * import { PRESETS } from 'gameable/vfx';
 * console.log(PRESETS.trail.rate); // 120
 * ```
 */
export { PRESETS } from './presets';

/**
 * Union of built-in names.
 *
 * @example
 * ```ts
 * import { PRESETS, type VfxPresetName } from 'gameable/vfx';
 * const name: VfxPresetName = 'fire';
 * console.log(PRESETS[name].pool); // additive
 * ```
 */
export type { VfxPresetName } from './presets';

/**
 * Narrows a string to a built-in name.
 *
 * @param name - Name to check.
 * @returns Whether the preset exists.
 * @example
 * ```ts
 * import { isPreset, PRESETS } from 'gameable/vfx';
 * const name: string = 'smoke';
 * if (isPreset(name)) console.log(PRESETS[name].rate);
 * ```
 */
export { isPreset } from './presets';

/**
 * CPU reference for the shader, writing into caller-owned output.
 *
 * @param row - Flat 24-float birth record.
 * @param age - Seconds since birth.
 * @param out - Caller-owned output sample.
 * @returns Nothing; populates the sample.
 * @example
 * ```ts
 * import { particleAt } from 'gameable/vfx';
 * const row = new Float32Array(24);
 * row[7] = 1; row[16] = 0.1;
 * const sample = { position: { x: 0, y: 0, z: 0 }, colour: { x: 0, y: 0, z: 0 },
 *   size: 0, alpha: 0, rotation: 0 };
 * particleAt(row, 0.5, sample);
 * console.log(sample.size); // 0.05
 * ```
 */
export { particleAt } from './motion';

/**
 * Fixed ring of six instanced vec4 attributes, written once at birth.
 *
 * @example
 * ```ts
 * import { ParticlePool } from 'gameable/vfx';
 * const pool = new ParticlePool(64);
 * const row = new Float32Array(24);
 * row[7] = 1;
 * pool.spawn(row);
 * pool.flush();
 * console.log(pool.alive(0)); // 1
 * ```
 */
export { ParticlePool } from './pool';
