/**
 * A point file whose every number is a float, read straight into the geometry.
 *
 * three's PLY reader takes any PLY there is: each number through a reader of its own, each point as an object, each value
 * pushed onto a list, the lists made into arrays, the arrays into the geometry. For a character's points that was 0.8 s of
 * a page's own time in one go, nothing drawn meanwhile (a published character's page). What a trained splat or
 * a character's package holds is one block of floats, read here by its place in the row. The geometry is the same, number
 * for number (`floatPly.test.ts` holds the two side by side); any other PLY is left to three's reader.
 */
import type { BufferGeometry } from 'three/webgpu';
import {
  SH_BAND_COMPONENTS,
  SH_BAND_WORDS,
  createGaussianSplatGeometry,
  createPackedSphericalHarmonicsBand,
  sigmoid,
  writeColorBytesFromSH0,
  writeCovariance,
} from 'three/addons/utils/GaussianSplatUtils.js';

/** Where each number of a point is, and how many points there are. */
export interface FloatPlyLayout {
  readonly count: number;
  /** Floats a point. */
  readonly stride: number;
  /** Where the points begin, in bytes. */
  readonly bodyAt: number;
  /** Each property's place in a point. */
  readonly at: ReadonlyMap<string, number>;
  /** 0 to 3. */
  readonly shDegree: number;
}

/** Spherical-harmonics numbers a point, by degree. */
const REST_OF_DEGREE = [0, 9, 24, 45];
/** Where each band's coefficients begin among a channel's. */
const BAND_AT = [0, 0, 3, 8];
const REQUIRED = [
  'x',
  'y',
  'z',
  'scale_0',
  'scale_1',
  'scale_2',
  'rot_0',
  'rot_1',
  'rot_2',
  'rot_3',
  'f_dc_0',
  'f_dc_1',
  'f_dc_2',
  'opacity',
];
/** Points read between two looks at the clock. */
const ROWS = 2048;
/** How long the page is kept at most before it is given back, ms. */
const SLICE_MS = 8;

/**
 * What the header says, when the file is one block of floats this reads.
 *
 * @param buffer The file.
 * @returns The layout, or null for any other PLY (three's reader takes it).
 */
export function floatPlyLayout(buffer: ArrayBuffer): FloatPlyLayout | null {
  const head = new TextDecoder('latin1').decode(
    new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 64 * 1024)),
  );
  // (`end_header` on a line of its own: a comment that ends in the word is not the header's end)
  const end = /^ply\r?\n(?:[^\n]*\n)*?end_header\r?\n/.exec(head);
  if (end === null) return null;
  let count = -1;
  let little = false;
  const at = new Map<string, number>();
  for (const line of end[0].split(/\r?\n/)) {
    const words = line.trim().split(/\s+/);
    if (words[0] === 'format') little = words[1] === 'binary_little_endian';
    else if (words[0] === 'element') {
      // points alone: anything beside them is a mesh's file
      if (words[1] !== 'vertex' || count >= 0) return null;
      count = Number(words[2]);
    } else if (words[0] === 'property') {
      const name = words[2];
      if ((words[1] !== 'float' && words[1] !== 'float32') || words.length !== 3) return null;
      if (at.has(name)) return null;
      at.set(name, at.size);
    }
  }
  if (!little || !Number.isInteger(count) || count < 0) return null;
  if (REQUIRED.some((name) => !at.has(name))) return null;
  let rest = 0;
  while (at.has(`f_rest_${String(rest)}`)) rest += 1;
  const shDegree = REST_OF_DEGREE.indexOf(rest);
  if (shDegree < 0 || [...at.keys()].filter((name) => /^f_rest_\d+$/.test(name)).length !== rest)
    return null;
  const stride = at.size;
  const bodyAt = end[0].length;
  if (bodyAt + count * stride * 4 > buffer.byteLength) return null;
  return { count, stride, bodyAt, at, shDegree };
}

/**
 * The page given back between two slices, never a timer (a hidden tab's timers are held back).
 *
 * @returns The pause, and its closing once the reading is done (an open port keeps a Node process alive).
 */
function giveBack(): { pause: () => Promise<void>; close: () => void } {
  if (typeof MessageChannel === 'undefined')
    return { pause: () => Promise.resolve(), close: () => undefined };
  const channel = new MessageChannel();
  let go: (() => void) | null = null;
  channel.port1.onmessage = () => {
    go?.();
  };
  return {
    pause: () =>
      new Promise((resolve) => {
        go = resolve;
        channel.port2.postMessage(0);
      }),
    close: () => {
      channel.port1.close();
      channel.port2.close();
    },
  };
}

/**
 * Read it.
 *
 * @param buffer The file.
 * @returns The geometry three's reader would make of it, or null for a PLY this does not read.
 */
export async function parseFloatPly(buffer: ArrayBuffer): Promise<BufferGeometry | null> {
  const layout = floatPlyLayout(buffer);
  if (layout === null) return null;
  const { count, stride, bodyAt, at, shDegree } = layout;
  const bytes = count * stride * 4;
  const rows =
    bodyAt % 4 === 0
      ? new Float32Array(buffer, bodyAt, count * stride)
      : new Float32Array(buffer.slice(bodyAt, bodyAt + bytes));
  const place = (name: string): number => at.get(name) ?? 0;
  const [x, y, z] = [place('x'), place('y'), place('z')];
  const [s0, s1, s2] = [place('scale_0'), place('scale_1'), place('scale_2')];
  const [r0, r1, r2, r3] = [place('rot_0'), place('rot_1'), place('rot_2'), place('rot_3')];
  const [c0, c1, c2] = [place('f_dc_0'), place('f_dc_1'), place('f_dc_2')];
  const alpha = place('opacity');
  const channel = REST_OF_DEGREE[shDegree] / 3;

  const centers = new Float32Array(count * 3);
  const covariances = new Float32Array(count * 6);
  const colors = new Uint8ClampedArray(count * 4);
  const packed: Record<string, Uint32Array> = {};
  const bands: { bytes: Uint8ClampedArray; stride: number; from: Int32Array }[] = [];
  for (let degree = 1; degree <= shDegree; degree += 1) {
    const band = createPackedSphericalHarmonicsBand(count, degree);
    packed[`sh${String(degree)}`] = band.packed;
    const from = new Int32Array(SH_BAND_COMPONENTS[degree]);
    for (let j = 0; j < from.length; j += 1)
      from[j] = place(`f_rest_${String(BAND_AT[degree] + Math.floor(j / 3) + (j % 3) * channel)}`);
    bands.push({ bytes: band.bytes, stride: SH_BAND_WORDS[degree] * 4, from });
  }

  const { pause, close } = giveBack();
  let since = performance.now();
  try {
    for (let i = 0; i < count; i += 1) {
      const row = i * stride;
      centers[i * 3] = rows[row + x];
      centers[i * 3 + 1] = rows[row + y];
      centers[i * 3 + 2] = rows[row + z];
      writeCovariance(
        covariances,
        i * 6,
        Math.exp(rows[row + s0]),
        Math.exp(rows[row + s1]),
        Math.exp(rows[row + s2]),
        // (stored rot_0 = w)
        rows[row + r1],
        rows[row + r2],
        rows[row + r3],
        rows[row + r0],
      );
      writeColorBytesFromSH0(
        colors,
        i * 4,
        rows[row + c0],
        rows[row + c1],
        rows[row + c2],
        sigmoid(rows[row + alpha]),
      );
      for (const band of bands) {
        const to = i * band.stride;
        for (let j = 0; j < band.from.length; j += 1)
          band.bytes[to + j] = rows[row + band.from[j]] * 128 + 128;
      }
      if ((i + 1) % ROWS === 0 && performance.now() - since > SLICE_MS) {
        await pause();
        since = performance.now();
      }
    }
  } finally {
    close();
  }
  return createGaussianSplatGeometry(centers, covariances, colors, packed);
}
