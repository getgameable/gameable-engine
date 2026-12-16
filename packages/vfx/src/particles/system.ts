import { InstancedBufferGeometry, Mesh, PlaneGeometry } from 'three/webgpu';
import type { Object3D, Scene } from 'three/webgpu';
import { Emitters } from './emitters';
import { createParticleMaterial } from './material';
import { ParticlePool } from './pool';
import type { EffectCommand, ResolveEntity } from './types';

/**
 * Fixed capacities and optional entity lookup; RNG state is private to this system.
 *
 * @example
 * ```ts
 * import { Scene } from 'three/webgpu';
 * import { createParticles, type ParticlesOptions } from 'gameable/vfx';
 * const options: ParticlesOptions = { capacity: 64, seed: 42 };
 * const particles = createParticles(new Scene(), options);
 * particles.dispose();
 * ```
 */
export interface ParticlesOptions {
  capacity?: number;
  seed?: number;
  resolveEntity?: ResolveEntity;
}

/**
 * Host particle service. Reading stats.alive explicitly scans the two pools.
 *
 * @example
 * ```ts
 * import { Scene } from 'three/webgpu';
 * import { createParticles, type Particles } from 'gameable/vfx';
 * const particles: Particles = createParticles(new Scene());
 * particles.update(0, 0);
 * console.log(particles.stats.alive); // 0
 * particles.dispose();
 * ```
 */
export interface Particles {
  handle(cmd: EffectCommand): void;
  /**
   * Resize both pools at a quality change, preserving running emitters.
   * Existing particles are released; subsequent births use the new capacity.
   *
   * @param capacity Particles per blend pool.
   */
  setCapacity(capacity: number): void;
  update(now: number, dt: number): void;
  readonly stats: {
    readonly alive: number;
    readonly emitters: number;
    /** Births in the last update. */
    readonly births: number;
    /** Births since the system was made. */
    readonly total: number;
  };
  readonly objects: readonly Object3D[];
  dispose(): void;
}

/** The particles' `renderOrder`: one after the splats'. */
export const PARTICLE_RENDER_ORDER = 1001;

/**
 * Creates two scene-owned instanced billboard meshes without requiring a renderer.
 *
 * @param scene - Scene that owns the particle meshes.
 * @param options - Pool capacity, seed and entity resolver.
 * @returns A particle service with idempotent disposal.
 * @example
 * ```ts
 * import { Scene } from 'three/webgpu';
 * import { createParticles } from 'gameable/vfx';
 * const particles = createParticles(new Scene(), { seed: 42 });
 * particles.update(0, 0);
 * particles.dispose();
 * ```
 */
export function createParticles(scene: Scene, options: ParticlesOptions = {}): Particles {
  let additive = new ParticlePool(options.capacity);
  let alpha = new ParticlePool(options.capacity);
  const emitters = new Emitters(additive, alpha, options.seed, options.resolveEntity);
  let additiveShader = createParticleMaterial(additive, true);
  let alphaShader = createParticleMaterial(alpha, false);
  const quad = new PlaneGeometry(1, 1);
  const additiveGeometry = new InstancedBufferGeometry();
  const alphaGeometry = new InstancedBufferGeometry();
  // Share immutable quad attributes; each geometry owns its particle attributes.
  additiveGeometry.setIndex(quad.index);
  alphaGeometry.setIndex(quad.index);
  additiveGeometry.setAttribute('position', quad.getAttribute('position'));
  alphaGeometry.setAttribute('position', quad.getAttribute('position'));
  additiveGeometry.setAttribute('uv', quad.getAttribute('uv'));
  alphaGeometry.setAttribute('uv', quad.getAttribute('uv'));
  for (let i = 0; i < 6; i++) {
    additiveGeometry.setAttribute(`a${String(i)}`, additive.attributes[i]);
    alphaGeometry.setAttribute(`a${String(i)}`, alpha.attributes[i]);
  }
  additiveGeometry.instanceCount = additive.capacity;
  alphaGeometry.instanceCount = alpha.capacity;
  const additiveMesh = new Mesh(additiveGeometry, additiveShader.material);
  const alphaMesh = new Mesh(alphaGeometry, alphaShader.material);
  additiveMesh.frustumCulled = false;
  alphaMesh.frustumCulled = false;
  // After the world's splats (`SPLAT_RENDER_ORDER`, 1000, in gameable/splat): a splat writes no depth,
  // so drawn before it the particles would be painted over wherever the cloud is, even in front of
  // it. Drawn after, they show in front of a splat surface (sparks on a wall, fire in a room) and,
  // the cost, through a splat wall they are behind. A character on the splat layer still hides
  // them by its own depth.
  additiveMesh.renderOrder = PARTICLE_RENDER_ORDER;
  alphaMesh.renderOrder = PARTICLE_RENDER_ORDER;
  scene.add(additiveMesh, alphaMesh);
  let now = 0;
  let disposed = false;
  const stats = {
    get alive() {
      return additive.alive(now) + alpha.alive(now);
    },
    get emitters() {
      return emitters.count;
    },
    get births() {
      return emitters.births;
    },
    get total() {
      return emitters.total;
    },
  };
  return {
    objects: [additiveMesh, alphaMesh],
    stats,
    setCapacity(capacity) {
      if (disposed || capacity === additive.capacity) return;
      const nextAdditive = new ParticlePool(capacity);
      const nextAlpha = new ParticlePool(capacity);
      additiveGeometry.dispose();
      alphaGeometry.dispose();
      additiveShader.material.dispose();
      alphaShader.material.dispose();
      additive = nextAdditive;
      alpha = nextAlpha;
      emitters.setPools(additive, alpha);
      additiveShader = createParticleMaterial(additive, true);
      alphaShader = createParticleMaterial(alpha, false);
      additiveMesh.material = additiveShader.material;
      alphaMesh.material = alphaShader.material;
      for (let i = 0; i < 6; i++) {
        additiveGeometry.setAttribute(`a${String(i)}`, additive.attributes[i]);
        alphaGeometry.setAttribute(`a${String(i)}`, alpha.attributes[i]);
      }
      additiveGeometry.instanceCount = additive.capacity;
      alphaGeometry.instanceCount = alpha.capacity;
      additiveShader.time.value = now;
      alphaShader.time.value = now;
    },
    handle(cmd) {
      if (!disposed) emitters.handle(cmd);
    },
    update(time, dt) {
      if (disposed) return;
      now = time;
      emitters.update(time, dt);
      additive.flush();
      alpha.flush();
      additiveShader.time.value = time;
      alphaShader.time.value = time;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      scene.remove(additiveMesh, alphaMesh);
      additiveGeometry.dispose();
      alphaGeometry.dispose();
      quad.dispose();
      additiveShader.material.dispose();
      alphaShader.material.dispose();
    },
  };
}
