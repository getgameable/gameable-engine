/**
 * SOG decoding: the images' bytes to the gaussians three's `GaussianSplat` draws.
 *
 * A SOG ("spatially ordered gaussians", PlayCanvas's format, written by `splat-transform`) is a
 * `meta.json` plus lossless webp images with one texel per gaussian in row order:
 *
 * | Image | Texel | Means |
 * | --- | --- | --- |
 * | `means_l`, `means_u` | low and high byte of x, y, z | 16-bit, lerped between `mins` and `maxs`, then `sign(v) * (exp(abs(v)) - 1)` |
 * | `quats` | a, b, c and 252 + the index of the dropped (largest) component | the three smallest, `(byte / 255 - 0.5) * sqrt(2)` |
 * | `scales` | three codebook indices | log scales: `exp(codebook[i])` |
 * | `sh0` | three codebook indices and the opacity byte | the DC term: `0.5 + codebook[i] * SH_C0` |
 * | `shN_labels` | a 16-bit centroid index (r + g << 8) | |
 * | `shN_centroids` | 64 centroids per row, `coeffs` texels each, rgb codebook indices | higher bands, by label |
 *
 * Ported from PlayCanvas 2.22.2 (`scene/gsplat/gsplat-sog-data.js`, `GSplatSogIterator`, and its
 * `gsplatSog` shader chunks), the decoder that is known to be right. The output is what three r186's
 * loaders produce (`GaussianSplatUtils.createGaussianSplatGeometry`): centres, the six covariance
 * floats in `writeCovariance` order (`c00 c01 c02 c11 c12 c22`), colour bytes `(0.5 + dc * SH_C0) * 255`
 * with opacity, and the higher bands as clamped bytes `value * 128 + 128`, packed four to a word,
 * coefficient-major with rgb inside (three's `sphericalHarmonics1..3`).
 *
 * Every function in this file is self-contained (no import, no closure, nothing but its arguments
 * and the language): the decode worker's code is their text (`worker.ts`), so the worker and the
 * main thread run the very same lines.
 */

/** One decoded image: RGBA bytes, row-major, unpremultiplied. */
export interface SogImage {
  /** Texels across. */
  readonly width: number;
  /** Texels down. */
  readonly height: number;
  /** `width * height * 4` bytes. */
  readonly data: Uint8Array;
}

/** A codebook as `meta.json` stores it; the first entry can be `null` (PlayCanvas patches it). */
export type SogCodebook = readonly (number | null)[];

/** `meta.json` of a SOG, version 2 (what `splat-transform` 3.x writes). */
export interface SogMeta {
  /** Format version; 2 is the codebook version, the one read here. */
  readonly version: number;
  /** Gaussians in the file. */
  readonly count: number;
  /** Who wrote it. */
  readonly asset?: { readonly generator?: string };
  /** Positions: two images (low and high bytes) and the log-space range. */
  readonly means: {
    readonly mins: readonly number[];
    readonly maxs: readonly number[];
    readonly files: readonly string[];
  };
  /** Log scales through a 256-entry codebook. */
  readonly scales: { readonly codebook: SogCodebook; readonly files: readonly string[] };
  /** Packed rotations. */
  readonly quats: { readonly files: readonly string[] };
  /** The DC colour through a 256-entry codebook, opacity in alpha. */
  readonly sh0: { readonly codebook: SogCodebook; readonly files: readonly string[] };
  /** Higher bands: a centroid table and per-gaussian labels. Optional. */
  readonly shN?: {
    readonly count?: number;
    readonly bands?: number;
    readonly codebook: SogCodebook;
    readonly files: readonly string[];
  };
}

/** The images a SOG decode needs, by role. */
export interface SogImages {
  /** `means_l`: the low bytes of x, y, z. */
  readonly meansL: SogImage;
  /** `means_u`: the high bytes. */
  readonly meansU: SogImage;
  /** `quats`. */
  readonly quats: SogImage;
  /** `scales`. */
  readonly scales: SogImage;
  /** `sh0`. */
  readonly sh0: SogImage;
  /** `shN_centroids`, when the file has higher bands. */
  readonly centroids?: SogImage;
  /** `shN_labels`, when the file has higher bands. */
  readonly labels?: SogImage;
}

/** Everything one decode needs, built once per file by {@link prepareSogTables}. */
export interface SogTables {
  /** Gaussians in the file. */
  readonly count: number;
  /** Spherical-harmonics degree of the output, 0 to 3. */
  readonly shDegree: number;
  /** `means_l` texels. */
  readonly meansL: Uint8Array;
  /** `means_u` texels. */
  readonly meansU: Uint8Array;
  /** `quats` texels. */
  readonly quats: Uint8Array;
  /** `scales` texels. */
  readonly scales: Uint8Array;
  /** `sh0` texels. */
  readonly sh0: Uint8Array;
  /** `shN_labels` texels, or null. */
  readonly labels: Uint8Array | null;
  /** 16-bit position to coordinate, per axis: `3 * 65536` floats. */
  readonly means: Float32Array;
  /** Byte to quaternion component. */
  readonly quat: Float64Array;
  /** Codebook index to linear scale. */
  readonly scale: Float64Array;
  /** Codebook index to colour byte. */
  readonly color: Uint8Array;
  /** Per centroid, band 1 packed words (3 a centroid), or null. */
  readonly sh1: Uint32Array | null;
  /** Per centroid, band 2 packed words (4 a centroid), or null. */
  readonly sh2: Uint32Array | null;
  /** Per centroid, band 3 packed words (6 a centroid), or null. */
  readonly sh3: Uint32Array | null;
  /** Centroids in the table. */
  readonly shCentroids: number;
}

/**
 * Where {@link decodeSogRange} writes. One loop serves both layouts: three's source geometry
 * (`position` 3 floats, `covariance` 6 floats: A = the first four, B = the last two) and its
 * storage buffers (`center` vec4, `covarianceA` vec4, `covarianceB` vec4).
 */
export interface SogDecodeTarget {
  /** Centres, `centerStride` floats apart. */
  readonly center: Float32Array;
  /** 3 for geometry, 4 for storage. */
  readonly centerStride: number;
  /** `c00 c01 c02 c11`, `covAStride` floats apart. */
  readonly covA: Float32Array;
  /** 6 for geometry, 4 for storage. */
  readonly covAStride: number;
  /** `c12 c22`, `covBStride` floats apart from `covBOffset`. */
  readonly covB: Float32Array;
  /** 6 for geometry, 4 for storage. */
  readonly covBStride: number;
  /** 4 for geometry (inside the six), 0 for storage. */
  readonly covBOffset: number;
  /** One word a gaussian: `r | g << 8 | b << 16 | a << 24`. */
  readonly color: Uint32Array;
  /** Band 1 words, 3 a gaussian, when wanted. */
  readonly sh1?: Uint32Array | null;
  /** Band 2 words, 4 a gaussian, when wanted. */
  readonly sh2?: Uint32Array | null;
  /** Band 3 words, 6 a gaussian, when wanted. */
  readonly sh3?: Uint32Array | null;
}

/**
 * Build the lookup tables one SOG file needs. Self-contained (worker code).
 *
 * @param meta The file's `meta.json`.
 * @param images Its decoded images.
 * @param maxShDegree Highest band to keep (0 to 3); the file's own is used when lower.
 * @returns The tables.
 * @throws {Error} When the meta is not version 2 or an image is too small for `count`.
 */
export function prepareSogTables(meta: SogMeta, images: SogImages, maxShDegree: number): SogTables {
  if (meta.version !== 2) {
    throw new Error(
      `@gameable/splat: SOG meta.json version ${String(meta.version)} is not read; version 2 ` +
        '(splat-transform 1.x and later) is',
    );
  }
  const count = meta.count;
  const need = (name: string, image: SogImage | undefined): Uint8Array => {
    if (image === undefined) throw new Error(`@gameable/splat: SOG image ${name} is missing`);
    if (image.width * image.height < count || image.data.length < image.width * image.height * 4) {
      throw new Error(
        `@gameable/splat: SOG image ${name} is ${String(image.width)} x ${String(image.height)}, ` +
          `too small for ${String(count)} gaussians`,
      );
    }
    return image.data;
  };
  // PlayCanvas's _patchCodebooks: a codebook whose first entry is null (JSON has no -Infinity)
  // gets one extrapolated from its neighbours.
  const patch = (codebook: SogCodebook): Float64Array => {
    const out = new Float64Array(256);
    for (let i = 0; i < 256; i += 1) out[i] = codebook[i] ?? 0;
    if (codebook[0] === null) out[0] = out[1] + (out[1] - out[255]) / 255;
    return out;
  };
  // three writes bytes through Uint8ClampedArray: round half to even, clamped.
  const clamp = new Uint8ClampedArray(1);
  const toByte = (value: number): number => {
    clamp[0] = value;
    return clamp[0];
  };

  const means = new Float32Array(3 * 65536);
  for (let axis = 0; axis < 3; axis += 1) {
    const lo = meta.means.mins[axis];
    const hi = meta.means.maxs[axis];
    const base = axis * 65536;
    for (let v = 0; v < 65536; v += 1) {
      const t = v / 65535;
      const n = lo * (1 - t) + hi * t;
      means[base + v] = Math.sign(n) * (Math.exp(Math.abs(n)) - 1);
    }
  }

  const quat = new Float64Array(256);
  for (let i = 0; i < 256; i += 1) quat[i] = (i / 255 - 0.5) * Math.SQRT2;

  const scaleBook = patch(meta.scales.codebook);
  const scale = new Float64Array(256);
  for (let i = 0; i < 256; i += 1) scale[i] = Math.exp(scaleBook[i]);

  const SH_C0 = 0.28209479177387814;
  const colorBook = patch(meta.sh0.codebook);
  const color = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) color[i] = toByte((0.5 + colorBook[i] * SH_C0) * 255);

  let sh1: Uint32Array | null = null;
  let sh2: Uint32Array | null = null;
  let sh3: Uint32Array | null = null;
  let labels: Uint8Array | null = null;
  let shDegree = 0;
  let shCentroids = 0;
  const shN = meta.shN;
  if (shN !== undefined && maxShDegree > 0 && images.centroids !== undefined) {
    const centroids = images.centroids;
    // PlayCanvas reads the bands from the centroid image's width: 64 centroids a row.
    const fileBands =
      centroids.width === 192 ? 1 : centroids.width === 512 ? 2 : centroids.width === 960 ? 3 : 0;
    const coeffs = fileBands === 1 ? 3 : fileBands === 2 ? 8 : fileBands === 3 ? 15 : 0;
    shDegree = Math.min(fileBands, maxShDegree);
    if (shDegree > 0) {
      labels = need('shN_labels', images.labels);
      shCentroids = Math.min(shN.count ?? centroids.height * 64, centroids.height * 64);
      const book = patch(shN.codebook);
      const bytes = new Uint8Array(256);
      for (let i = 0; i < 256; i += 1) bytes[i] = toByte(book[i] * 128 + 128);
      sh1 = new Uint32Array(shCentroids * 3);
      if (shDegree >= 2) sh2 = new Uint32Array(shCentroids * 4);
      if (shDegree >= 3) sh3 = new Uint32Array(shCentroids * 6);
      const keep = shDegree === 1 ? 3 : shDegree === 2 ? 8 : 15;
      const texels = centroids.data;
      const width = centroids.width;
      for (let n = 0; n < shCentroids; n += 1) {
        const u = (n % 64) * coeffs;
        const v = Math.floor(n / 64);
        for (let k = 0; k < keep; k += 1) {
          const texel = (u + k + v * width) * 4;
          // coefficient k of the file is coefficient kb of band b
          const band = k < 3 ? 1 : k < 8 ? 2 : 3;
          const kb = band === 1 ? k : band === 2 ? k - 3 : k - 8;
          const table = band === 1 ? sh1 : band === 2 ? sh2 : sh3;
          const words = band === 1 ? 3 : band === 2 ? 4 : 6;
          if (table === null) continue;
          for (let j = 0; j < 3; j += 1) {
            const component = kb * 3 + j;
            const word = n * words + (component >> 2);
            table[word] = (table[word] | (bytes[texels[texel + j]] << ((component & 3) * 8))) >>> 0;
          }
        }
      }
    }
  }

  return {
    count,
    shDegree,
    meansL: need('means_l', images.meansL),
    meansU: need('means_u', images.meansU),
    quats: need('quats', images.quats),
    scales: need('scales', images.scales),
    sh0: need('sh0', images.sh0),
    labels,
    means,
    quat,
    scale,
    color,
    sh1,
    sh2,
    sh3,
    shCentroids,
  };
}

/**
 * Decode gaussians `[start, start + count)` of a file into `target` at `targetStart`.
 * Self-contained (worker code); allocation-free.
 *
 * @param tables From {@link prepareSogTables}.
 * @param start First gaussian of the file to decode.
 * @param count How many.
 * @param target Where to write.
 * @param targetStart The gaussian index in `target` the first one lands on.
 * @returns Nothing.
 */
export function decodeSogRange(
  tables: SogTables,
  start: number,
  count: number,
  target: SogDecodeTarget,
  targetStart: number,
): void {
  const { meansL, meansU, quats, scales, sh0, labels, means, quat, scale, color } = tables;
  const { center, centerStride, covA, covAStride, covB, covBStride, covBOffset } = target;
  const colorOut = target.color;
  const sh1Out = tables.sh1 !== null && target.sh1 ? target.sh1 : null;
  const sh2Out = tables.sh2 !== null && target.sh2 ? target.sh2 : null;
  const sh3Out = tables.sh3 !== null && target.sh3 ? target.sh3 : null;
  const sh1 = tables.sh1;
  const sh2 = tables.sh2;
  const sh3 = tables.sh3;
  const lastCentroid = tables.shCentroids - 1;

  for (let i = 0; i < count; i += 1) {
    const t = (start + i) * 4;
    const o = targetStart + i;

    // centre: 16 bits per axis through the per-axis table
    const c = o * centerStride;
    center[c] = means[(meansU[t] << 8) | meansL[t]];
    center[c + 1] = means[65536 + ((meansU[t + 1] << 8) | meansL[t + 1])];
    center[c + 2] = means[131072 + ((meansU[t + 2] << 8) | meansL[t + 2])];

    // rotation: three smallest components and the index of the dropped one (PlayCanvas's
    // GSplatSogIterator: the result is x, y, z, w)
    const a = quat[quats[t]];
    const b = quat[quats[t + 1]];
    const cc = quat[quats[t + 2]];
    const d = Math.sqrt(Math.max(0, 1 - (a * a + b * b + cc * cc)));
    const mode = quats[t + 3] - 252;
    let qx: number;
    let qy: number;
    let qz: number;
    let qw: number;
    if (mode === 1) {
      qx = d;
      qy = b;
      qz = cc;
      qw = a;
    } else if (mode === 2) {
      qx = b;
      qy = d;
      qz = cc;
      qw = a;
    } else if (mode === 3) {
      qx = b;
      qy = cc;
      qz = d;
      qw = a;
    } else {
      qx = a;
      qy = b;
      qz = cc;
      qw = d;
    }
    // three's writeCovariance: Quaternion.normalize, Matrix4.compose, M * M^T, same operations
    // in the same order so the floats agree
    let l = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
    if (l === 0) {
      qx = 0;
      qy = 0;
      qz = 0;
      qw = 1;
    } else {
      l = 1 / l;
      qx = qx * l;
      qy = qy * l;
      qz = qz * l;
      qw = qw * l;
    }
    const sx = scale[scales[t]];
    const sy = scale[scales[t + 1]];
    const sz = scale[scales[t + 2]];
    const x2 = qx + qx;
    const y2 = qy + qy;
    const z2 = qz + qz;
    const xx = qx * x2;
    const xy = qx * y2;
    const xz = qx * z2;
    const yy = qy * y2;
    const yz = qy * z2;
    const zz = qz * z2;
    const wx = qw * x2;
    const wy = qw * y2;
    const wz = qw * z2;
    const m0 = (1 - (yy + zz)) * sx;
    const m1 = (xy + wz) * sx;
    const m2 = (xz - wy) * sx;
    const m4 = (xy - wz) * sy;
    const m5 = (1 - (xx + zz)) * sy;
    const m6 = (yz + wx) * sy;
    const m8 = (xz + wy) * sz;
    const m9 = (yz - wx) * sz;
    const m10 = (1 - (xx + yy)) * sz;
    const ca = o * covAStride;
    covA[ca] = m0 * m0 + m4 * m4 + m8 * m8;
    covA[ca + 1] = m0 * m1 + m4 * m5 + m8 * m9;
    covA[ca + 2] = m0 * m2 + m4 * m6 + m8 * m10;
    covA[ca + 3] = m1 * m1 + m5 * m5 + m9 * m9;
    const cb = o * covBStride + covBOffset;
    covB[cb] = m1 * m2 + m5 * m6 + m9 * m10;
    covB[cb + 1] = m2 * m2 + m6 * m6 + m10 * m10;

    // colour: DC through its codebook, opacity as stored
    colorOut[o] =
      (color[sh0[t]] |
        (color[sh0[t + 1]] << 8) |
        (color[sh0[t + 2]] << 16) |
        (sh0[t + 3] << 24)) >>>
      0;

    if (labels !== null && sh1Out !== null && sh1 !== null) {
      let n = labels[t] | (labels[t + 1] << 8);
      if (n > lastCentroid) n = lastCentroid;
      const s1 = n * 3;
      const o1 = o * 3;
      sh1Out[o1] = sh1[s1];
      sh1Out[o1 + 1] = sh1[s1 + 1];
      sh1Out[o1 + 2] = sh1[s1 + 2];
      if (sh2Out !== null && sh2 !== null) {
        const s2 = n * 4;
        const o2 = o * 4;
        sh2Out[o2] = sh2[s2];
        sh2Out[o2 + 1] = sh2[s2 + 1];
        sh2Out[o2 + 2] = sh2[s2 + 2];
        sh2Out[o2 + 3] = sh2[s2 + 3];
        if (sh3Out !== null && sh3 !== null) {
          const s3 = n * 6;
          const o3 = o * 6;
          sh3Out[o3] = sh3[s3];
          sh3Out[o3 + 1] = sh3[s3 + 1];
          sh3Out[o3 + 2] = sh3[s3 + 2];
          sh3Out[o3 + 3] = sh3[s3 + 3];
          sh3Out[o3 + 4] = sh3[s3 + 4];
          sh3Out[o3 + 5] = sh3[s3 + 5];
        }
      }
    }
  }
}

/**
 * Decode an image file to exact RGBA bytes. Self-contained (worker code).
 *
 * A lossless WebP (every SOG image `splat-transform` writes) goes through `decodeLossless`, the
 * plain-JavaScript decoder in `webp.ts`: exact, and free of the GPU. Anything else (a png, a lossy or
 * extended WebP) goes through the browser: `createImageBitmap` (`premultiplyAlpha: 'none'`,
 * `colorSpaceConversion: 'none'`), one WebGL2 texture, `readPixels`. Not a 2D canvas, which keeps
 * premultiplied alpha: measured on a street tile in Edge, a 2D canvas and WebCodecs'
 * `ImageDecoder` were both wrong on 410,555 of sh0's 2,119,936 bytes, the WebGL2 readback exact. But
 * that readback waits behind the page's own frames (16 to 17 s for a tile's images in a worker with
 * the frame rate uncapped), which is why WebP never takes it.
 *
 * @param bytes The image file.
 * @param state A holder for the WebGL2 context, reused across calls (`{}` the first time).
 * @param state.gl The context, set on the first call.
 * @param decodeLossless `decodeWebpLossless` (passed in: the worker's code is these functions' text).
 * @returns The decoded image.
 * @throws {Error} When the file is not a lossless WebP and the platform has no WebGL2.
 */
export async function decodeImageRGBA(
  bytes: Uint8Array,
  state: { gl?: WebGL2RenderingContext | null },
  decodeLossless?: (file: Uint8Array) => SogImage,
): Promise<SogImage> {
  if (
    decodeLossless !== undefined &&
    bytes.length > 16 &&
    bytes[0] === 0x52 &&
    bytes[8] === 0x57 &&
    bytes[12] === 0x56 &&
    bytes[13] === 0x50 &&
    bytes[14] === 0x38 &&
    bytes[15] === 0x4c
  ) {
    return decodeLossless(bytes);
  }
  const type =
    bytes[0] === 0x89 && bytes[1] === 0x50
      ? 'image/png'
      : bytes[0] === 0xff
        ? 'image/jpeg'
        : 'image/webp';
  const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  let gl = state.gl ?? null;
  if (gl === null || gl.isContextLost()) {
    const attributes = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    };
    const context: unknown =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(1, 1).getContext('webgl2', attributes)
        : document.createElement('canvas').getContext('webgl2', attributes);
    gl = context instanceof WebGL2RenderingContext ? context : null;
    if (gl === null) {
      bitmap.close();
      throw new Error(
        '@gameable/splat: decoding a SOG image needs WebGL2, which is not available here',
      );
    }
    state.gl = gl;
  }
  const width = bitmap.width;
  const height = bitmap.height;
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
  bitmap.close();
  const framebuffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const data = new Uint8Array(width * height * 4);
  gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(framebuffer);
  gl.deleteTexture(texture);
  return { width, height, data };
}
