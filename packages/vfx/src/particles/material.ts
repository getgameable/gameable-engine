import { AdditiveBlending, NormalBlending, SpriteNodeMaterial } from 'three/webgpu';
import {
  float,
  instancedDynamicBufferAttribute,
  mix,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import type { ParticlePool } from './pool';

/**
 * Builds a billboard shader using vertex attributes supported by both renderer backends.
 *
 * @param pool - Pool whose birth attributes drive the shader.
 * @param additive - Whether to use additive blending.
 * @returns The material and its reusable time uniform.
 * @example
 * ```ts
 * import { ParticlePool } from 'gameable/vfx';
 * import { createParticleMaterial } from './material';
 * const shader = createParticleMaterial(new ParticlePool(64), true);
 * shader.time.value = 0.5;
 * shader.material.dispose();
 * ```
 */
export function createParticleMaterial(pool: ParticlePool, additive: boolean) {
  const time = uniform(0);
  const a0 = instancedDynamicBufferAttribute<'vec4'>(pool.attributes[0], 'vec4');
  const a1 = instancedDynamicBufferAttribute<'vec4'>(pool.attributes[1], 'vec4');
  const a2 = instancedDynamicBufferAttribute<'vec4'>(pool.attributes[2], 'vec4');
  const a3 = instancedDynamicBufferAttribute<'vec4'>(pool.attributes[3], 'vec4');
  const a4 = instancedDynamicBufferAttribute<'vec4'>(pool.attributes[4], 'vec4');
  const a5 = instancedDynamicBufferAttribute<'vec4'>(pool.attributes[5], 'vec4');
  const age = time.sub(a0.w);
  const life = a1.w;
  const u = age.div(life.max(1e-8)).clamp(0, 1);
  const live = life.greaterThan(0).and(age.greaterThanEqual(0)).and(age.lessThanEqual(life));
  const drag = a4.w;
  // Safe denominators also keep the unselected expression finite on GLSL implementations
  // that lower select to arithmetic. The ballistic branch still uses the exact age.
  const k = drag.max(1e-4);
  const travelDrag = float(1).sub(k.mul(age).negate().exp()).div(k);
  const fallDrag = age.div(k).sub(travelDrag.div(k));
  const travel = drag.greaterThan(1e-4).select(travelDrag, age);
  const fall = drag.greaterThan(1e-4).select(fallDrag, age.mul(age).mul(0.5));
  const material = new SpriteNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    blending: additive ? AdditiveBlending : NormalBlending,
  });
  material.positionNode = a0.xyz.add(a1.xyz.mul(travel)).add(vec3(0, a4.z.negate().mul(fall), 0));
  material.scaleNode = vec2(live.select(mix(a4.x, a4.y, u), 0));
  material.rotationNode = a5.x.add(a5.y.mul(age));
  material.colorNode = varying(mix(a2.xyz, a3.xyz, u));
  const centered = uv().sub(0.5).mul(2);
  const radial = float(1).sub(centered.dot(centered)).clamp(0, 1);
  material.opacityNode = varying(live.select(mix(a2.w, a3.w, u).mul(u.mul(10).min(1)), 0)).mul(
    radial.mul(radial),
  );
  return { material, time };
}
