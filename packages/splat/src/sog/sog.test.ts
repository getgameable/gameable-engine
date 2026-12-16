/**
 * The SOG reader against a SOG made here: a few hundred known gaussians encoded the way
 * `splat-transform` writes them (log-space 16-bit means, smallest-three quaternions, codebooks for
 * scales, colour and the higher bands, labels into a centroid table), then decoded. The decode must
 * be the encode's inverse to within each field's quantisation, and its covariance must be three's
 * own `writeCovariance` of the decoded rotation and scale, float for float.
 */
import { deflateRawSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';
import { writeCovariance } from 'three/addons/utils/GaussianSplatUtils.js';

import { parseSplat, sniffSplatFormat, SplatLoadError } from '../static.js';
import {
  decodeSogRange,
  prepareSogTables,
  type SogImage,
  type SogImages,
  type SogMeta,
} from './decode.js';
import { decodeSogTables, sogGeometry, type SogImageDecoder } from './parse.js';
import { listZip, readZip } from './zip.js';

/**
 * A seeded generator, so a failure reproduces.
 *
 * @param seed
 */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface Gaussian {
  position: [number, number, number];
  /** x, y, z, w, unit. */
  rotation: [number, number, number, number];
  /** Linear scales. */
  scale: [number, number, number];
  /** DC coefficients (before SH_C0). */
  dc: [number, number, number];
  opacity: number;
  /** Which centroid its higher bands are. */
  label: number;
}

const SH_C0 = 0.28209479177387814;

/**
 * A codebook of 256 values evenly between lo and hi, and the nearest index for a value.
 *
 * @param lo
 * @param hi
 */
function codebook(lo: number, hi: number): { values: number[]; index: (v: number) => number } {
  const values = Array.from({ length: 256 }, (_, i) => lo + ((hi - lo) * i) / 255);
  return {
    values,
    index: (v) => Math.max(0, Math.min(255, Math.round(((v - lo) / (hi - lo)) * 255))),
  };
}

function image(width: number, height: number): SogImage {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

/**
 * Encode gaussians as a SOG, splat-transform's way.
 *
 * @param gaussians
 * @param centroids
 */
function encodeSog(
  gaussians: Gaussian[],
  centroids: number[][],
): { meta: SogMeta; images: SogImages } {
  const count = gaussians.length;
  const width = Math.ceil(Math.sqrt(count));
  const height = Math.ceil(count / width);
  const meansL = image(width, height);
  const meansU = image(width, height);
  const quats = image(width, height);
  const scales = image(width, height);
  const sh0 = image(width, height);
  const labels = image(width, height);

  const logOf = (x: number): number => Math.sign(x) * Math.log(Math.abs(x) + 1);
  const mins = [0, 1, 2].map((a) => Math.min(...gaussians.map((g) => logOf(g.position[a]))));
  const maxs = [0, 1, 2].map((a) => Math.max(...gaussians.map((g) => logOf(g.position[a]))));
  const scaleBook = codebook(-6, 1);
  const colorBook = codebook(-2, 2);
  const shBook = codebook(-0.9, 0.9);

  gaussians.forEach((g, i) => {
    const t = i * 4;
    for (let a = 0; a < 3; a += 1) {
      const q = Math.round(((logOf(g.position[a]) - mins[a]) / (maxs[a] - mins[a])) * 65535);
      meansL.data[t + a] = q & 255;
      meansU.data[t + a] = q >> 8;
    }
    meansL.data[t + 3] = 255;
    meansU.data[t + 3] = 255;

    // rot_0..3 = w, x, y, z; the largest's index is the mode; the other three in order
    const [x, y, z, w] = g.rotation;
    const wxyz = [w, x, y, z];
    let largest = 0;
    for (let k = 1; k < 4; k += 1) if (Math.abs(wxyz[k]) > Math.abs(wxyz[largest])) largest = k;
    const sign = wxyz[largest] < 0 ? -1 : 1;
    const rest = wxyz.filter((_, k) => k !== largest).map((v) => v * sign);
    rest.forEach((v, k) => {
      quats.data[t + k] = Math.max(0, Math.min(255, Math.round((v / Math.SQRT2 + 0.5) * 255)));
    });
    quats.data[t + 3] = 252 + largest;

    for (let a = 0; a < 3; a += 1) scales.data[t + a] = scaleBook.index(Math.log(g.scale[a]));
    scales.data[t + 3] = 255;
    for (let a = 0; a < 3; a += 1) sh0.data[t + a] = colorBook.index(g.dc[a]);
    sh0.data[t + 3] = Math.round(g.opacity * 255);
    labels.data[t] = g.label & 255;
    labels.data[t + 1] = g.label >> 8;
    labels.data[t + 3] = 255;
  });

  // 64 centroids a row, 15 texels (coefficients) each, rgb = codebook indices
  const centroidImage = image(64 * 15, Math.ceil(centroids.length / 64));
  centroids.forEach((coefficients, n) => {
    const u = (n % 64) * 15;
    const v = Math.floor(n / 64);
    for (let k = 0; k < 15; k += 1) {
      const texel = (u + k + v * centroidImage.width) * 4;
      for (let j = 0; j < 3; j += 1) {
        centroidImage.data[texel + j] = shBook.index(coefficients[j * 15 + k]);
      }
      centroidImage.data[texel + 3] = 255;
    }
  });

  const meta: SogMeta = {
    version: 2,
    count,
    means: { mins, maxs, files: ['means_l.webp', 'means_u.webp'] },
    scales: { codebook: scaleBook.values, files: ['scales.webp'] },
    quats: { files: ['quats.webp'] },
    sh0: { codebook: colorBook.values, files: ['sh0.webp'] },
    shN: {
      count: centroids.length,
      bands: 3,
      codebook: shBook.values,
      files: ['shN_centroids.webp', 'shN_labels.webp'],
    },
  };
  return {
    meta,
    images: { meansL, meansU, quats, scales, sh0, centroids: centroidImage, labels },
  };
}

function makeGaussians(count: number, centroidCount: number): Gaussian[] {
  const random = rng(7);
  return Array.from({ length: count }, (_, i) => {
    let q = [random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5];
    const l = Math.hypot(...q);
    q = q.map((v) => v / l);
    return {
      // log-space quantisation is finest near 0 and coarser out to 40 m, like a street
      position: [(random() - 0.5) * 80, (random() - 0.5) * 6, (random() - 0.5) * 30],
      rotation: q as [number, number, number, number],
      scale: [0.002 + random() * 0.5, 0.002 + random() * 0.2, 0.002 + random() * 0.05],
      dc: [(random() - 0.5) * 3.6, (random() - 0.5) * 3.6, (random() - 0.5) * 3.6],
      opacity: random(),
      label: i % centroidCount,
    };
  });
}

function makeCentroids(count: number): number[][] {
  const random = rng(11);
  return Array.from({ length: count }, () =>
    Array.from({ length: 45 }, () => (random() - 0.5) * 1.6),
  );
}

/**
 * Our own trivial image container for the zip tests: "RGBA", width, height, texels.
 *
 * @param img
 */
function rawImageFile(img: SogImage): Uint8Array {
  const out = new Uint8Array(12 + img.data.length);
  const view = new DataView(out.buffer);
  out.set([0x52, 0x47, 0x42, 0x41]);
  view.setUint32(4, img.width, true);
  view.setUint32(8, img.height, true);
  out.set(img.data, 12);
  return out;
}

const decodeRawImage: SogImageDecoder = (bytes) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(4, true);
  const height = view.getUint32(8, true);
  return Promise.resolve({ width, height, data: bytes.slice(12, 12 + width * height * 4) });
};

/**
 * A zip, stored or deflated, written the way the spec lays it out.
 *
 * @param files
 * @param deflate
 */
function zip(files: Record<string, Uint8Array>, deflate: boolean): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, raw] of Object.entries(files)) {
    const nameBytes = encoder.encode(name);
    const data = deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, deflate ? 8 : 0, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, deflate ? 8 : 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const directorySize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, directorySize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + directorySize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function sogZip(meta: SogMeta, images: SogImages, deflate: boolean): Uint8Array {
  return zip(
    {
      'meta.json': new TextEncoder().encode(JSON.stringify(meta)),
      'means_l.webp': rawImageFile(images.meansL),
      'means_u.webp': rawImageFile(images.meansU),
      'quats.webp': rawImageFile(images.quats),
      'scales.webp': rawImageFile(images.scales),
      'sh0.webp': rawImageFile(images.sh0),
      'shN_centroids.webp': rawImageFile(images.centroids!),
      'shN_labels.webp': rawImageFile(images.labels!),
    },
    deflate,
  );
}

const COUNT = 300;
const CENTROIDS = 70;
const gaussians = makeGaussians(COUNT, CENTROIDS);
const centroids = makeCentroids(CENTROIDS);
const encoded = encodeSog(gaussians, centroids);

describe('SOG decode', () => {
  const tables = prepareSogTables(encoded.meta, encoded.images, 3);
  const geometry = sogGeometry(tables);
  const position = geometry.getAttribute('position');
  const covariance = geometry.getAttribute('covariance');
  const color = geometry.getAttribute('color');

  it('keeps every gaussian and all three higher bands', () => {
    expect(position.count).toBe(COUNT);
    expect(tables.shDegree).toBe(3);
    expect(geometry.getAttribute('sphericalHarmonics1').itemSize).toBe(3);
    expect(geometry.getAttribute('sphericalHarmonics2').itemSize).toBe(4);
    expect(geometry.getAttribute('sphericalHarmonics3').itemSize).toBe(6);
    expect(geometry.userData.colorSpace).toBe('srgb');
  });

  it('inverts the log-space 16-bit means to within one step', () => {
    const { mins, maxs } = encoded.meta.means;
    gaussians.forEach((g, i) => {
      for (let a = 0; a < 3; a += 1) {
        const step = (maxs[a] - mins[a]) / 65535;
        const x = g.position[a];
        // one step in log space is at most (|x| + 1) * step in metres, plus float rounding
        const tolerance = (Math.abs(x) + 1) * step * 0.51 + 1e-5;
        expect(Math.abs(position.getComponent(i, a) - x)).toBeLessThanOrEqual(tolerance);
      }
    });
  });

  it('rebuilds the covariance three would from the decoded rotation and scale, float for float', () => {
    const expected = new Float32Array(6);
    const { quat, scale } = tables;
    const q = encoded.images.quats.data;
    const s = encoded.images.scales.data;
    gaussians.forEach((_, i) => {
      const t = i * 4;
      const a = quat[q[t]];
      const b = quat[q[t + 1]];
      const c = quat[q[t + 2]];
      const d = Math.sqrt(Math.max(0, 1 - (a * a + b * b + c * c)));
      const mode = q[t + 3] - 252;
      const xyzw =
        mode === 0
          ? [a, b, c, d]
          : mode === 1
            ? [d, b, c, a]
            : mode === 2
              ? [b, d, c, a]
              : [b, c, d, a];
      writeCovariance(
        expected,
        0,
        scale[s[t]],
        scale[s[t + 1]],
        scale[s[t + 2]],
        xyzw[0],
        xyzw[1],
        xyzw[2],
        xyzw[3],
      );
      for (let k = 0; k < 6; k += 1) expect(covariance.getComponent(i, k)).toBe(expected[k]);
    });
  });

  it('recovers each rotation to within the 8-bit quantisation (up to sign)', () => {
    // the covariance is R S S R^T: compare against the original rotation's own covariance
    const original = new Float32Array(6);
    gaussians.forEach((g, i) => {
      const sx = Math.exp(encoded.meta.scales.codebook[encoded.images.scales.data[i * 4]]!);
      const sy = Math.exp(encoded.meta.scales.codebook[encoded.images.scales.data[i * 4 + 1]]!);
      const sz = Math.exp(encoded.meta.scales.codebook[encoded.images.scales.data[i * 4 + 2]]!);
      writeCovariance(original, 0, sx, sy, sz, ...g.rotation);
      const largest = Math.max(sx, sy, sz) ** 2;
      for (let k = 0; k < 6; k += 1) {
        expect(Math.abs(covariance.getComponent(i, k) - original[k])).toBeLessThan(largest * 0.02);
      }
    });
  });

  it('writes colour bytes as three does from the DC term, and opacity as stored', () => {
    const book = encoded.meta.sh0.codebook;
    const clamp = new Uint8ClampedArray(1);
    gaussians.forEach((g, i) => {
      for (let a = 0; a < 3; a += 1) {
        clamp[0] = (0.5 + book[encoded.images.sh0.data[i * 4 + a]]! * SH_C0) * 255;
        expect(color.getComponent(i, a) * 255).toBeCloseTo(clamp[0], 6);
        // and that is the original colour to within the codebook's step
        expect(Math.abs(color.getComponent(i, a) - (0.5 + g.dc[a] * SH_C0))).toBeLessThan(0.01);
      }
      expect(Math.round(color.getComponent(i, 3) * 255)).toBe(Math.round(g.opacity * 255));
    });
  });

  it('packs the higher bands coefficient-major with rgb inside, as three reads them', () => {
    const bands = [
      geometry.getAttribute('sphericalHarmonics1').array as Uint32Array,
      geometry.getAttribute('sphericalHarmonics2').array as Uint32Array,
      geometry.getAttribute('sphericalHarmonics3').array as Uint32Array,
    ];
    const words = [3, 4, 6];
    const firstCoefficient = [0, 3, 8];
    const coefficients = [3, 5, 7];
    gaussians.forEach((g, i) => {
      const source = centroids[g.label];
      for (let b = 0; b < 3; b += 1) {
        const bytes = new Uint8Array(bands[b].buffer, i * words[b] * 4, words[b] * 4);
        for (let kb = 0; kb < coefficients[b]; kb += 1) {
          for (let j = 0; j < 3; j += 1) {
            const value = (bytes[kb * 3 + j] - 128) / 128;
            const want = source[j * 15 + firstCoefficient[b] + kb];
            // codebook step 1.8 / 255, then the byte's 1 / 128
            expect(Math.abs(value - want)).toBeLessThan(0.0036 + 0.0079);
          }
        }
      }
    });
  });

  it('decodes any range into the storage layout exactly as the whole into the geometry', () => {
    const n = 37;
    const start = 101;
    const target = {
      center: new Float32Array(n * 4),
      centerStride: 4,
      covA: new Float32Array(n * 4),
      covAStride: 4,
      covB: new Float32Array(n * 4),
      covBStride: 4,
      covBOffset: 0,
      color: new Uint32Array(n),
      sh1: new Uint32Array(n * 3),
      sh2: new Uint32Array(n * 4),
      sh3: new Uint32Array(n * 6),
    };
    decodeSogRange(tables, start, n, target, 0);
    const colors = new Uint32Array((color.array as Uint8Array).buffer);
    for (let i = 0; i < n; i += 1) {
      for (let a = 0; a < 3; a += 1) {
        expect(target.center[i * 4 + a]).toBe(position.getComponent(start + i, a));
      }
      for (let k = 0; k < 4; k += 1) {
        expect(target.covA[i * 4 + k]).toBe(covariance.getComponent(start + i, k));
      }
      expect(target.covB[i * 4]).toBe(covariance.getComponent(start + i, 4));
      expect(target.covB[i * 4 + 1]).toBe(covariance.getComponent(start + i, 5));
      expect(target.color[i]).toBe(colors[start + i]);
    }
  });

  it('keeps fewer bands when asked, and none without shN', () => {
    expect(prepareSogTables(encoded.meta, encoded.images, 1).shDegree).toBe(1);
    expect(prepareSogTables(encoded.meta, encoded.images, 0).shDegree).toBe(0);
    const flat: SogMeta = { ...encoded.meta, shN: undefined };
    expect(
      sogGeometry(prepareSogTables(flat, encoded.images, 3)).getAttribute('sphericalHarmonics1'),
    ).toBeUndefined();
  });

  it('patches a null first codebook entry the way PlayCanvas does', () => {
    const scales = [null, ...encoded.meta.scales.codebook.slice(1)];
    const patched = prepareSogTables(
      { ...encoded.meta, scales: { ...encoded.meta.scales, codebook: scales } },
      encoded.images,
      0,
    );
    const book = encoded.meta.scales.codebook as number[];
    expect(patched.scale[0]).toBeCloseTo(Math.exp(book[1] + (book[1] - book[255]) / 255), 12);
  });

  it('refuses other versions and images too small for the count', () => {
    expect(() => prepareSogTables({ ...encoded.meta, version: 1 }, encoded.images, 3)).toThrow(
      /version 1/,
    );
    expect(() =>
      prepareSogTables({ ...encoded.meta, count: COUNT * 2 }, encoded.images, 3),
    ).toThrow(/too small/);
  });
});

describe('SOG zip', () => {
  it('lists and reads stored and deflated entries alike', async () => {
    const payload = new Uint8Array(5000).map((_, i) => (i * 7) & 255);
    for (const deflate of [false, true]) {
      const archive = zip({ 'a/b.bin': payload, 'meta.json': new Uint8Array([123, 125]) }, deflate);
      expect(listZip(archive).map((e) => e.name)).toEqual(['a/b.bin', 'meta.json']);
      const files = await readZip(archive);
      expect(files.get('a/b.bin')).toEqual(payload);
      expect(new TextDecoder().decode(files.get('meta.json'))).toBe('{}');
    }
  });

  it('parseSplat reads a .sog, stored or deflated, through an injected image decoder', async () => {
    for (const deflate of [false, true]) {
      const bytes = sogZip(encoded.meta, encoded.images, deflate);
      const asset = await parseSplat(bytes.slice().buffer, '/places/room.sog', 'auto', {
        decodeImage: decodeRawImage,
      });
      expect(asset.format).toBe('sog');
      expect(asset.count).toBe(COUNT);
      expect(asset.shDegree).toBe(3);
      // by content too, with no useful extension
      const sniffed = await parseSplat(bytes.slice().buffer, '/api/asset/9', 'auto', {
        decodeImage: decodeRawImage,
        maxShDegree: 1,
      });
      expect(sniffed.format).toBe('sog');
      expect(sniffed.shDegree).toBe(1);
    }
  });

  it('parseSplat reads a SOG folder from its meta.json, fetching the images beside it', async () => {
    const files: Record<string, Uint8Array> = {
      'means_l.webp': rawImageFile(encoded.images.meansL),
      'means_u.webp': rawImageFile(encoded.images.meansU),
      'quats.webp': rawImageFile(encoded.images.quats),
      'scales.webp': rawImageFile(encoded.images.scales),
      'sh0.webp': rawImageFile(encoded.images.sh0),
      'shN_centroids.webp': rawImageFile(encoded.images.centroids!),
      'shN_labels.webp': rawImageFile(encoded.images.labels!),
    };
    const fetched: string[] = [];
    const fakeFetch: typeof fetch = (input) => {
      const url = input instanceof Request ? input.url : input.toString();
      fetched.push(url);
      const name = url.split('/').pop()!;
      return Promise.resolve(
        name in files
          ? new Response(files[name] as Uint8Array<ArrayBuffer>)
          : new Response(null, { status: 404 }),
      );
    };
    const meta = new TextEncoder().encode(JSON.stringify(encoded.meta));
    const asset = await parseSplat(meta.buffer, 'http://cdn.test/street/0_0/meta.json', 'auto', {
      decodeImage: decodeRawImage,
      fetch: fakeFetch,
    });
    expect(asset.count).toBe(COUNT);
    expect(fetched.every((u) => u.startsWith('http://cdn.test/street/0_0/'))).toBe(true);
    expect(fetched).not.toContain('http://cdn.test/street/0_0/meta.json');
  });

  it('decodeSogTables asks for each image once', async () => {
    const asked: string[] = [];
    const tables = await decodeSogTables(
      encoded.meta,
      (name) => {
        asked.push(name);
        const role = {
          'means_l.webp': encoded.images.meansL,
          'means_u.webp': encoded.images.meansU,
          'quats.webp': encoded.images.quats,
          'scales.webp': encoded.images.scales,
          'sh0.webp': encoded.images.sh0,
          'shN_centroids.webp': encoded.images.centroids!,
          'shN_labels.webp': encoded.images.labels!,
        }[name]!;
        return Promise.resolve(rawImageFile(role));
      },
      { decodeImage: decodeRawImage },
    );
    expect(tables.count).toBe(COUNT);
    expect(asked.sort()).toEqual([
      'means_l.webp',
      'means_u.webp',
      'quats.webp',
      'scales.webp',
      'sh0.webp',
      'shN_centroids.webp',
      'shN_labels.webp',
    ]);
  });
});

describe('sniffing SOG and streaming places', () => {
  const empty = new Uint8Array(8);
  it('by extension', () => {
    expect(sniffSplatFormat('/places/room.sog', empty)).toBe('sog');
    expect(sniffSplatFormat('/places/street.SSOG?v=2', empty)).toBe('ssog');
    expect(sniffSplatFormat('/places/street/0_0/meta.json', empty)).toBe('sog');
    expect(sniffSplatFormat('/places/street/lod-meta.json', empty)).toBe('ssog');
  });

  it('by content: a zip with meta.json, a zip with lod-meta.json, the JSON files themselves', () => {
    const sog = sogZip(encoded.meta, encoded.images, false);
    expect(sniffSplatFormat('/api/1', sog)).toBe('sog');
    // only the head: the first entry's name
    expect(
      sniffSplatFormat('/api/1', zip({ 'meta.json': new Uint8Array(2) }, false).subarray(0, 64)),
    ).toBe('sog');
    const bundle = zip(
      {
        'license.txt': new Uint8Array(3),
        '0_0/meta.json': new Uint8Array(2),
        'lod-meta.json': new Uint8Array(2),
      },
      false,
    );
    expect(sniffSplatFormat('/api/2', bundle)).toBe('ssog');
    const encoder = new TextEncoder();
    expect(sniffSplatFormat('/api/3', encoder.encode(' {"version":1,"lodLevels":5}'))).toBe('ssog');
    expect(sniffSplatFormat('/api/4', encoder.encode('{"version":2,"count":3,"means":{}}'))).toBe(
      'sog',
    );
  });

  it('parseSplat sends a streaming place to the place loader', async () => {
    const bundle = zip({ 'lod-meta.json': new Uint8Array(2) }, false);
    await expect(parseSplat(bundle.slice().buffer, '/x/street.ssog')).rejects.toThrow(
      SplatLoadError,
    );
    await expect(parseSplat(bundle.slice().buffer, '/x/street.ssog')).rejects.toThrow(
      /loadSplatPlace/,
    );
  });
});
