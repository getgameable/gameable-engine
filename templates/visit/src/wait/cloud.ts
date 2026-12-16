/**
 * The cloud itself (every particle's home and its four seeds): the studio's own, carried over unchanged
 * (its stage's `stream`, `makeHomes`, `cloudOf`). The same cloud every
 * time, from the same fixed stream of numbers as the stage's, so a character's wait here is the cloud a person saw
 * in the studio.
 */
import { MATERIALISE } from './numbers';

const M = MATERIALISE;

/**
 * A fixed stream of numbers 0..1.
 *
 * @param seed Where it starts.
 * @returns The next number, each call.
 */
export function stream(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * The particles' homes, in units of the figure's half extents: a ball (nucleus, halo, far dust).
 *
 * @param count How many.
 * @param rand The stream they are drawn from.
 * @returns Their places, xyz.
 */
export function makeHomes(count: number, rand: () => number): Float32Array {
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1;
    const az = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    const k = rand();
    const [sn, sh] = M.cloud.shares;
    const band = k < sn ? M.cloud.nucleus : k < sn + sh ? M.cloud.halo : M.cloud.dust;
    const r =
      band[0] + (band[1] - band[0]) * Math.pow(rand(), k < sn ? 0.55 : k < sn + sh ? 1.4 : 1);
    arr[i * 3] = s * Math.cos(az) * r;
    arr[i * 3 + 1] = u * r * (k < sn ? 1 : M.cloud.tall);
    arr[i * 3 + 2] = s * Math.sin(az) * r;
  }
  return arr;
}

/** The cloud as the drawer takes it. */
export interface Cloud {
  /** How many particles there are at most. */
  max: number;
  homes: Float32Array;
  seeds: Float32Array;
}

/**
 * The character's cloud: the stage's own (its stream starts at 4242, the homes first, then the seeds).
 *
 * @returns The cloud.
 */
export function makeCloud(): Cloud {
  const max = M.count.max;
  const rand = stream(4242);
  const homes = makeHomes(max, rand);
  const seeds = new Float32Array(max * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
  return { max, homes, seeds };
}
