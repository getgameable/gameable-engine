/**
 * A physics world of boxes standing upright, for the playtest tests: enough
 * of `raycastBatch` to scan a level and cast the observation's rays, without
 * Jolt. Test-only: nothing in the package imports this, and no build entry
 * reaches it.
 */
import type { RayWorld } from '../playtest/observe';

/** An upright box: a platform, a step, a wall. */
export interface Box {
  /** Its extent along x. */
  x: [number, number];
  /** Its extent along z. */
  z: [number, number];
  /** Its top. */
  top: number;
  /** Its bottom; 1 m below the top by default. */
  bottom?: number;
  /** Its body id; its index + 1 by default. */
  body?: number;
  /** A mesh whose triangles face down: a ray from above hits it from behind, normal down. */
  facesDown?: boolean;
}

/**
 * A world of boxes. A ray straight down hits the highest top below it (or the
 * box it starts inside, at once); a sideways ray hits the nearest face it
 * crosses at its height.
 *
 * @param boxes The boxes.
 * @returns The world.
 */
export function boxWorld(boxes: readonly Box[]): RayWorld {
  const solid = boxes.map((b, i) => ({
    ...b,
    bottom: b.bottom ?? b.top - 1,
    body: b.body ?? i + 1,
  }));
  return {
    raycastBatch(rays, _mask, out) {
      const count = Math.min(Math.floor(rays.length / 7), Math.floor(out.length / 9));
      for (let r = 0; r < count; r += 1) {
        const [ox, oy, oz, dx, dy, dz, max] = Array.from(rays.subarray(r * 7, r * 7 + 7));
        let best = Number.POSITIVE_INFINITY;
        let body = 0;
        let ny = 0;
        for (const b of solid) {
          const inside =
            ox >= b.x[0] && ox <= b.x[1] && oz >= b.z[0] && oz <= b.z[1] && oy > b.bottom && oy < b.top;
          if (inside) {
            best = 0;
            body = b.body;
            ny = 1;
            break;
          }
          if (dy < -0.5) {
            if (ox < b.x[0] || ox > b.x[1] || oz < b.z[0] || oz > b.z[1] || oy < b.top) continue;
            const d = oy - b.top;
            if (d <= max && d < best) {
              best = d;
              body = b.body;
              ny = b.facesDown === true ? -1 : 1;
            }
          } else {
            // Sideways: step along the ray.
            for (let t = 0; t <= max; t += 0.05) {
              const x = ox + dx * t;
              const y = oy + dy * t;
              const z = oz + dz * t;
              if (x >= b.x[0] && x <= b.x[1] && z >= b.z[0] && z <= b.z[1] && y > b.bottom && y < b.top) {
                if (t < best) {
                  best = t;
                  body = b.body;
                  ny = 0;
                }
                break;
              }
            }
          }
        }
        const o = r * 9;
        if (!Number.isFinite(best)) {
          out.fill(0, o, o + 9);
          continue;
        }
        out[o] = 1;
        out[o + 1] = body;
        out[o + 2] = ox + dx * best;
        out[o + 3] = oy + dy * best;
        out[o + 4] = oz + dz * best;
        out[o + 5] = 0;
        out[o + 6] = ny;
        out[o + 7] = 0;
        out[o + 8] = best;
      }
      return count;
    },
  };
}
