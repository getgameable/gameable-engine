import type { ParticleVector } from './types';

/**
 * Caller-owned storage for the CPU shader reference.
 *
 * @example
 * ```ts
 * import { particleAt } from 'gameable/vfx';
 * import type { ParticleSample } from './motion';
 * const sample: ParticleSample = {
 *   position: { x: 0, y: 0, z: 0 }, colour: { x: 0, y: 0, z: 0 },
 *   size: 0, alpha: 0, rotation: 0,
 * };
 * particleAt(new Float32Array(24), 0, sample);
 * console.log(sample.size); // 0
 * ```
 */
export interface ParticleSample {
  position: ParticleVector;
  colour: ParticleVector;
  size: number;
  alpha: number;
  rotation: number;
}

/**
 * Evaluates a flat a0..a5 row at age in seconds, matching the vertex shader.
 *
 * @param row - Flat 24-float particle birth record.
 * @param age - Elapsed seconds since birth.
 * @param out - Caller-owned sample to populate.
 * @example
 * ```ts
 * import { particleAt } from 'gameable/vfx';
 * const row = new Float32Array(24);
 * row[7] = 1; row[16] = 0.1;
 * const sample = { position: { x: 0, y: 0, z: 0 }, colour: { x: 0, y: 0, z: 0 },
 *   size: 0, alpha: 0, rotation: 0 };
 * particleAt(row, 0.5, sample);
 * console.log(sample.size); // approximately 0.05
 * ```
 */
export function particleAt(row: ArrayLike<number>, age: number, out: ParticleSample): void {
  const life = row[7];
  const live = life > 0 && age >= 0 && age <= life;
  const u = Math.min(1, Math.max(0, age / Math.max(life, 1e-8)));
  const k = row[19];
  let travel = age;
  let fall = 0.5 * age * age;
  if (k > 1e-4) {
    travel = (1 - Math.exp(-k * age)) / k;
    fall = age / k - travel / k;
  }
  out.position.x = row[0] + row[4] * travel;
  out.position.y = row[1] + row[5] * travel - row[18] * fall;
  out.position.z = row[2] + row[6] * travel;
  out.size = live ? row[16] + (row[17] - row[16]) * u : 0;
  out.colour.x = row[8] + (row[12] - row[8]) * u;
  out.colour.y = row[9] + (row[13] - row[9]) * u;
  out.colour.z = row[10] + (row[14] - row[10]) * u;
  out.alpha = live ? (row[11] + (row[15] - row[11]) * u) * Math.min(1, u * 10) : 0;
  out.rotation = row[20] + row[21] * age;
}
