/**
 * `createVfx`: particles and the post stack bound to a booted engine, as the one sink the engine adapter forwards
 * `effect` and `set-post` commands to.
 */
import type { Engine } from '@gameable/core';
import { Vector3 } from 'three/webgpu';

import { createParticles, type Particles } from './particles/index.js';
import { createPostStack, type PostCommand, type PostStack } from './post/index.js';
import type { EffectCommand } from './particles/index.js';

/** Options for {@link createVfx}. */
export interface VfxOptions {
  /** Particles per pool (additive and alpha each). Default 4096. */
  readonly capacity?: number;
  /** The host particle RNG's seed. Presentation only: it never reaches the guest. */
  readonly seed?: number;
  /** The base look, applied before the first frame (the game's declared `features.vfx.post`). */
  readonly post?: Omit<PostCommand, 'reset'>;
}

/** The engine's effects: what the adapter's `vfx` option takes, plus the per-frame step. */
export interface Vfx {
  /** Play, move or stop an effect. The command is the guest's pooled payload: it is copied, never kept. */
  effect(command: EffectCommand): void;
  /** Change the post settings (partial; `reset` starts from neutral). */
  setPost(command: PostCommand): void;
  /**
   * Advance the particles one rendered frame.
   *
   * @param dt Seconds since the previous frame.
   * @returns Nothing.
   */
  update(dt: number): void;
  /** The particle system. */
  readonly particles: Particles;
  /** The post stack, installed on the engine with `setPost`. */
  readonly post: PostStack;
  /** Take the particles off the scene and the post stack off the engine. */
  dispose(): void;
}

/**
 * Bind particles and the post stack to a booted engine.
 *
 * @param engine A booted engine with a renderer.
 * @param options Pool capacity, RNG seed and the base look.
 * @returns The sink to hand the engine adapter as `vfx`, with `update` to call once per rendered frame.
 *
 * @example
 * ```ts
 * import { createVfx } from 'gameable/vfx';
 *
 * const vfx = createVfx(engine, { post: { bloom: 0.6 } });
 * const adapter = createEngineAdapter(engine, { vfx });
 * ```
 */
export function createVfx(engine: Engine, options: VfxOptions = {}): Vfx {
  const world = new Vector3();
  const particles = createParticles(engine.scene, {
    capacity: Math.max(1, Math.floor((options.capacity ?? 4096) * engine.quality.vfxCapacityScale)),
    seed: options.seed,
    resolveEntity: (entity, out) => {
      const object = engine.graph.get(entity);
      if (object === undefined) return false;
      object.getWorldPosition(world);
      out.x = world.x;
      out.y = world.y;
      out.z = world.z;
      return true;
    },
  });
  const unsubscribe = engine.quality.subscribe(() => {
    particles.setCapacity(
      Math.max(1, Math.floor((options.capacity ?? 4096) * engine.quality.vfxCapacityScale)),
    );
  });
  const post = createPostStack(engine.renderer, engine.scene);
  if (options.post !== undefined) post.set({ ...options.post, reset: false });
  engine.setPost(post);
  let now = 0;
  return {
    effect: (command) => {
      particles.handle(command);
    },
    setPost: (command) => {
      post.set(command);
    },
    update: (dt) => {
      now += dt;
      particles.update(now, dt);
    },
    get particles() {
      return particles;
    },
    post,
    dispose: () => {
      unsubscribe();
      engine.setPost(null);
      post.dispose();
      particles.dispose();
    },
  };
}
