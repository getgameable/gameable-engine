/**
 * What the particles fly onto: a sample of a studio character's own points, read from its `character.ply`, the way the
 * studio takes it (Gameable CC webapp/src/viewer/materialise/sample.ts and assign.ts): three times as many points
 * looked at as are wanted, evenly through the file, the more opaque ones kept (each point's chance grows with its
 * opacity squared, so the haze round a character is mostly skipped), their base colours, and the character's bounds
 * without its floaters (2 % to 98 % of the points on each axis). The sample is put in the order particles are paired
 * with it: which wedge round the vertical axis, then how high, so neighbours in the cloud land on neighbours of the
 * character and the flights are short and never cross.
 */
import { Vector3 } from 'three/webgpu';

const SH_C0 = 0.28209479177387814;
/** How many points are looked at for each one wanted. */
const OVERSAMPLE = 3;
/** The pairing order's wedges round the vertical axis and its levels (assign.ts). */
export const SECTORS = 24;
export const LEVELS = 32;

export interface PointSample {
  /** Rest centres (x y z a point, the character's own space), in the pairing order. */
  targets: Float32Array;
  /** Their base colours, the file's own (sRGB) values, 0..1. */
  colours: Float32Array;
  centre: Vector3;
  half: Vector3;
}

/**
 * A fixed stream of numbers 0..1 (the studio's): the same sample every load.
 *
 * @param seed The seed.
 * @returns The stream.
 */
export function stream(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Which wedge round the vertical axis, and how high (x, y, z in units of the half extents, centred).
 *
 * @param x Across.
 * @param y Up.
 * @param z Front to back.
 * @returns The cell.
 */
export function cellOf(x: number, y: number, z: number): number {
  const a = Math.min(
    SECTORS - 1,
    Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * SECTORS),
  );
  const h = Math.min(LEVELS - 1, Math.max(0, Math.floor((y * 0.5 + 0.5) * LEVELS)));
  return a * LEVELS + h;
}

/**
 * The indices of `n` things ordered by cell (a counting sort).
 *
 * @param n How many.
 * @param at Each one's cell.
 * @returns The order.
 */
export function byCell(n: number, at: (i: number) => number): Uint32Array {
  const counts = new Uint32Array(SECTORS * LEVELS + 1);
  const cells = new Uint16Array(n);
  for (let i = 0; i < n; i += 1) counts[(cells[i] = at(i)) + 1] += 1;
  for (let c = 0; c < SECTORS * LEVELS; c += 1) counts[c + 1] += counts[c];
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i += 1) order[counts[cells[i]]++] = i;
  return order;
}

/**
 * Read the sample.
 *
 * @param bytes The PLY's bytes.
 * @param shift `plyToCharacter`'s translation (x y z).
 * @param want How many points to keep (0: only the bounds).
 * @returns The sample, in the pairing order, and the bounds.
 */
export function samplePoints(
  bytes: ArrayBuffer,
  shift: [number, number, number],
  want: number,
): PointSample {
  const head = new TextDecoder('ascii').decode(
    new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 16384)),
  );
  const end = head.indexOf('end_header\n');
  if (end < 0) throw new Error('forming: not a PLY');
  const names = head
    .slice(0, end)
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((t) => t[0] === 'property')
    .map((t) => t[2]);
  const count = Number(/element vertex (\d+)/.exec(head)?.[1] ?? 0);
  const stride = names.length;
  const data = new Float32Array(bytes.slice(end + 11, end + 11 + count * stride * 4));
  const at = (n: string): number => {
    const i = names.indexOf(n);
    if (i < 0) throw new Error(`forming: the PLY has no ${n}`);
    return i;
  };
  const [x, y, z, r, g, b, o] = ['x', 'y', 'z', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity'].map(at);

  // the bounds from all the points (up to 4,096 of them, evenly, as the studio reads them)
  const centre = new Vector3();
  const half = new Vector3();
  const axis = new Float32Array(Math.min(4096, count));
  for (let a = 0; a < 3; a += 1) {
    const col = [x, y, z][a];
    for (let k = 0; k < axis.length; k += 1)
      axis[k] =
        data[Math.min(count - 1, Math.floor((k * count) / axis.length)) * stride + col] + shift[a];
    axis.sort();
    const lo = axis[Math.floor(0.02 * (axis.length - 1))];
    const hi = axis[Math.ceil(0.98 * (axis.length - 1))];
    centre.setComponent(a, (lo + hi) / 2);
    half.setComponent(a, Math.max(1e-4, (hi - lo) / 2));
  }

  // the more opaque points kept: key = u^(1 / opacity^2), the largest keys (weighted sampling without replacement)
  const rand = stream(7);
  const look = Math.min(count, Math.max(want, 1) * OVERSAMPLE);
  const index = new Uint32Array(look);
  const keys = new Float32Array(look);
  const step = count / look;
  for (let k = 0; k < look; k += 1) {
    const i = Math.min(count - 1, Math.floor((k + rand()) * step));
    index[k] = i;
    const sig = 1 / (1 + Math.exp(-data[i * stride + o]));
    keys[k] = Math.pow(rand(), 1 / Math.max(1e-4, sig * sig));
  }
  const n = Math.min(want, look);
  const best = Array.from({ length: look }, (_, k) => k)
    .sort((p, q) => keys[q] - keys[p])
    .slice(0, n);
  // in the pairing order, against the bounds
  const cell = (k: number): number => {
    const i = index[best[k]] * stride;
    return cellOf(
      (data[i + x] + shift[0] - centre.x) / half.x,
      (data[i + y] + shift[1] - centre.y) / half.y,
      (data[i + z] + shift[2] - centre.z) / half.z,
    );
  };
  const order = byCell(n, cell);
  const targets = new Float32Array(n * 3);
  const colours = new Float32Array(n * 3);
  const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
  for (let k = 0; k < n; k += 1) {
    const i = index[best[order[k]]] * stride;
    targets[k * 3] = data[i + x] + shift[0];
    targets[k * 3 + 1] = data[i + y] + shift[1];
    targets[k * 3 + 2] = data[i + z] + shift[2];
    colours[k * 3] = clamp01(0.5 + SH_C0 * data[i + r]);
    colours[k * 3 + 1] = clamp01(0.5 + SH_C0 * data[i + g]);
    colours[k * 3 + 2] = clamp01(0.5 + SH_C0 * data[i + b]);
  }
  return { targets, colours, centre, half };
}
