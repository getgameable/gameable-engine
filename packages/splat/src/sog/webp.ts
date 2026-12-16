/**
 * A lossless WebP (VP8L) decoder in plain JavaScript, exact to the byte, with no GPU and no DOM.
 *
 * Why not the browser's: a 2D canvas and WebCodecs' `ImageDecoder` hand back premultiplied colour
 * (wrong for SOG, whose rgb are codebook indices under an opacity alpha), and the WebGL2 readback
 * that is exact stalls behind the page's own frames: measured with the frame rate uncapped, a street
 * tile's images took 16 to 17 s to come back from a worker's WebGL2 context. This decoder runs in the
 * decode workers at about the speed of the image format itself, whatever the GPU is doing.
 *
 * Written from the format's specification (RFC 9649, "WebP Image Format", section 3: the lossless
 * bitstream): the transforms (predictor, cross-colour, subtract-green, colour indexing with pixel
 * bundling), the colour cache, meta prefix codes, canonical prefix codes read through two-level
 * tables, LZ77 backward references with the 120-entry distance map. Checked byte for byte against
 * libwebp (Pillow) on every image of a SOG tile and on synthetic images that exercise each path.
 *
 * Self-contained (worker code): no import, no closure, nothing but its argument and the language.
 */

/** A decoded image: RGBA bytes, row-major, unpremultiplied. */
export interface DecodedWebp {
  /** Texels across. */
  readonly width: number;
  /** Texels down. */
  readonly height: number;
  /** `width * height * 4` bytes. */
  readonly data: Uint8Array;
}

/**
 * Whether the bytes are a lossless WebP this decoder reads (`RIFF....WEBPVP8L`).
 *
 * @param bytes The file.
 * @returns True for a simple-format lossless WebP.
 */
export function isLosslessWebp(bytes: Uint8Array): boolean {
  return (
    bytes.length > 21 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50 &&
    bytes[12] === 0x56 &&
    bytes[13] === 0x50 &&
    bytes[14] === 0x38 &&
    bytes[15] === 0x4c
  );
}

/**
 * Decode a lossless WebP. Self-contained (worker code).
 *
 * @param file The `.webp` file (`RIFF` / `WEBP` / `VP8L`).
 * @returns Its RGBA texels.
 * @throws {Error} When the file is not a lossless WebP or its bitstream is malformed.
 */
export function decodeWebpLossless(file: Uint8Array): DecodedWebp {
  const fail = (why: string): never => {
    throw new Error(`@gameable/splat: lossless WebP: ${why}`);
  };
  if (
    file.length < 21 ||
    file[0] !== 0x52 ||
    file[1] !== 0x49 ||
    file[8] !== 0x57 ||
    file[12] !== 0x56 ||
    file[15] !== 0x4c
  ) {
    fail('not a RIFF/WEBP/VP8L file');
  }
  const chunkSize = file[16] | (file[17] << 8) | (file[18] << 16) | (file[19] << 24);
  const start = 20;
  const end = Math.min(file.length, start + (chunkSize >>> 0));
  // padded copy: the bit reader may look a few bytes past the end
  const src = new Uint8Array(end - start + 8);
  src.set(file.subarray(start, end));
  const srcLength = end - start;

  // ---- bit reader: least significant bit first ----
  let bitBuffer = 0;
  let bitCount = 0;
  let bytePos = 0;
  const fill = (): void => {
    while (bitCount <= 24) {
      bitBuffer |= (src[bytePos] ?? 0) << bitCount;
      bytePos += 1;
      bitCount += 8;
    }
  };
  const readBits = (n: number): number => {
    if (n === 0) return 0;
    fill();
    const value = bitBuffer & ((1 << n) - 1);
    bitBuffer >>>= n;
    bitCount -= n;
    return value;
  };

  if (readBits(8) !== 0x2f) fail('bad signature');
  const width = readBits(14) + 1;
  const height = readBits(14) + 1;
  readBits(1); // alpha_is_used: a hint only
  if (readBits(3) !== 0) fail('unknown version');

  // ---- prefix codes ----
  // A code is a root table of 2^ROOT entries over the next bits; entries are (length << 16 | symbol),
  // or, for codes longer than ROOT, a pointer to a second-level table: (subBits + 16) << 16 | offset.
  const ROOT = 8;
  interface Code {
    readonly table: Int32Array;
    /** The one symbol of a single-symbol code (read with no bits), or -1. */
    readonly single: number;
  }
  const buildCode = (lengths: Uint8Array, alphabet: number): Code => {
    let nonZero = 0;
    let lastSymbol = 0;
    let maxLength = 0;
    const counts = new Int32Array(16);
    for (let s = 0; s < alphabet; s += 1) {
      const l = lengths[s] ?? 0;
      if (l > 0) {
        nonZero += 1;
        lastSymbol = s;
        counts[l] = (counts[l] ?? 0) + 1;
        if (l > maxLength) maxLength = l;
      }
    }
    if (nonZero <= 1) return { table: new Int32Array(0), single: nonZero === 1 ? lastSymbol : 0 };
    // canonical codes: by length, then by symbol; the first code of each length follows the last of the shorter
    const next = new Int32Array(16);
    let code = 0;
    for (let l = 1; l <= 15; l += 1) {
      next[l] = code;
      code = (code + (counts[l] ?? 0)) << 1;
    }
    const reversed = new Int32Array(alphabet);
    for (let s = 0; s < alphabet; s += 1) {
      const l = lengths[s] ?? 0;
      if (l === 0) continue;
      const c = next[l] ?? 0;
      next[l] = c + 1;
      let r = 0;
      for (let b = 0; b < l; b += 1) r |= ((c >> b) & 1) << (l - 1 - b);
      reversed[s] = r;
    }
    // second-level sizes: per root prefix, the longest code under it
    const rootSize = 1 << ROOT;
    const subMax = new Int32Array(rootSize);
    for (let s = 0; s < alphabet; s += 1) {
      const l = lengths[s] ?? 0;
      if (l > ROOT) {
        const prefix = (reversed[s] ?? 0) & (rootSize - 1);
        if (l - ROOT > (subMax[prefix] ?? 0)) subMax[prefix] = l - ROOT;
      }
    }
    let total = rootSize;
    const subOffset = new Int32Array(rootSize);
    for (let p = 0; p < rootSize; p += 1) {
      const bits = subMax[p] ?? 0;
      if (bits > 0) {
        subOffset[p] = total;
        total += 1 << bits;
      }
    }
    const table = new Int32Array(total).fill(-1);
    for (let p = 0; p < rootSize; p += 1) {
      const bits = subMax[p] ?? 0;
      if (bits > 0) table[p] = ((bits + 16) << 16) | (subOffset[p] ?? 0);
    }
    for (let s = 0; s < alphabet; s += 1) {
      const l = lengths[s] ?? 0;
      if (l === 0) continue;
      const r = reversed[s] ?? 0;
      if (l <= ROOT) {
        for (let k = r; k < rootSize; k += 1 << l) table[k] = (l << 16) | s;
      } else {
        const prefix = r & (rootSize - 1);
        const bits = subMax[prefix] ?? 0;
        const base = subOffset[prefix] ?? 0;
        const rest = r >>> ROOT;
        const restLength = l - ROOT;
        for (let k = rest; k < 1 << bits; k += 1 << restLength)
          table[base + k] = (restLength << 16) | s;
      }
    }
    return { table, single: -1 };
  };
  const readSymbol = (code: Code): number => {
    if (code.single >= 0) return code.single;
    fill();
    const table = code.table;
    let entry = table[bitBuffer & 0xff] ?? -1;
    let length = entry >>> 16;
    if (length > 15) {
      // a pointer: consume the root bits, then look up the rest
      bitBuffer >>>= ROOT;
      bitCount -= ROOT;
      const subBits = length - 16;
      entry = table[(entry & 0xffff) + (bitBuffer & ((1 << subBits) - 1))] ?? -1;
      length = entry >>> 16;
    }
    if (entry < 0) fail('invalid prefix code');
    bitBuffer >>>= length;
    bitCount -= length;
    return entry & 0xffff;
  };
  const CODE_LENGTH_ORDER = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  const readCode = (alphabet: number): Code => {
    const lengths = new Uint8Array(alphabet);
    if (readBits(1) === 1) {
      // simple code: one or two symbols
      const symbols = readBits(1) + 1;
      const first = readBits(readBits(1) === 1 ? 8 : 1);
      lengths[first] = 1;
      if (symbols === 2) lengths[readBits(8)] = 1;
      return buildCode(lengths, alphabet);
    }
    const lengthLengths = new Uint8Array(19);
    const count = readBits(4) + 4;
    for (let i = 0; i < count; i += 1) lengthLengths[CODE_LENGTH_ORDER[i] ?? 0] = readBits(3);
    const lengthCode = buildCode(lengthLengths, 19);
    let maxSymbol = alphabet;
    if (readBits(1) === 1) {
      const nbits = 2 + 2 * readBits(3);
      maxSymbol = 2 + readBits(nbits);
      if (maxSymbol > alphabet) fail('too many code lengths');
    }
    let previous = 8;
    let symbol = 0;
    while (symbol < alphabet) {
      if (maxSymbol === 0) break;
      maxSymbol -= 1;
      const value = readSymbol(lengthCode);
      if (value < 16) {
        lengths[symbol] = value;
        symbol += 1;
        if (value !== 0) previous = value;
      } else {
        const slot = value - 16;
        const extra = slot === 0 ? 2 : slot === 1 ? 3 : 7;
        const offset = slot === 2 ? 11 : 3;
        const repeat = readBits(extra) + offset;
        if (symbol + repeat > alphabet) fail('code lengths run past the alphabet');
        const length = value === 16 ? previous : 0;
        for (let k = 0; k < repeat; k += 1) {
          lengths[symbol] = length;
          symbol += 1;
        }
      }
    }
    return buildCode(lengths, alphabet);
  };

  // the 120 short distances, as (dx, dy) pairs: distance = dx + dy * width
  const DISTANCE_MAP = [
    0, 1, 1, 0, 1, 1, -1, 1, 0, 2, 2, 0, 1, 2, -1, 2, 2, 1, -2, 1, 2, 2, -2, 2, 0, 3, 3, 0, 1, 3,
    -1, 3, 3, 1, -3, 1, 2, 3, -2, 3, 3, 2, -3, 2, 0, 4, 4, 0, 1, 4, -1, 4, 4, 1, -4, 1, 3, 3, -3, 3,
    2, 4, -2, 4, 4, 2, -4, 2, 0, 5, 3, 4, -3, 4, 4, 3, -4, 3, 5, 0, 1, 5, -1, 5, 5, 1, -5, 1, 2, 5,
    -2, 5, 5, 2, -5, 2, 4, 4, -4, 4, 3, 5, -3, 5, 5, 3, -5, 3, 0, 6, 6, 0, 1, 6, -1, 6, 6, 1, -6, 1,
    2, 6, -2, 6, 6, 2, -6, 2, 4, 5, -4, 5, 5, 4, -5, 4, 3, 6, -3, 6, 6, 3, -6, 3, 0, 7, 7, 0, 1, 7,
    -1, 7, 5, 5, -5, 5, 7, 1, -7, 1, 4, 6, -4, 6, 6, 4, -6, 4, 2, 7, -2, 7, 7, 2, -7, 2, 3, 7, -3,
    7, 7, 3, -7, 3, 5, 6, -5, 6, 6, 5, -6, 5, 8, 0, 4, 7, -4, 7, 7, 4, -7, 4, 8, 1, 8, 2, 6, 6, -6,
    6, 8, 3, 5, 7, -5, 7, 7, 5, -7, 5, 8, 4, 6, 7, -6, 7, 7, 6, -7, 6, 8, 5, 7, 7, -7, 7, 8, 6, 8,
    7,
  ];
  const copyValue = (prefix: number): number => {
    if (prefix < 4) return prefix + 1;
    const extra = (prefix - 2) >> 1;
    const offset = (2 + (prefix & 1)) << extra;
    return offset + readBits(extra) + 1;
  };

  // ---- one entropy-coded image (the main image when level0, else a sub-image) ----
  const decodeImage = (w: number, h: number, level0: boolean, out: Uint32Array): void => {
    let cacheBits = 0;
    if (readBits(1) === 1) {
      cacheBits = readBits(4);
      if (cacheBits < 1 || cacheBits > 11) fail('bad colour cache size');
    }
    const cacheSize = cacheBits > 0 ? 1 << cacheBits : 0;
    let prefixBits = 0;
    let entropy: Uint32Array | null = null;
    let entropyWidth = 0;
    let groups = 1;
    if (level0 && readBits(1) === 1) {
      prefixBits = readBits(3) + 2;
      entropyWidth = Math.ceil(w / (1 << prefixBits));
      const entropyHeight = Math.ceil(h / (1 << prefixBits));
      entropy = new Uint32Array(entropyWidth * entropyHeight);
      decodeImage(entropyWidth, entropyHeight, false, entropy);
      for (const pixel of entropy) groups = Math.max(groups, ((pixel >> 8) & 0xffff) + 1);
    }
    const codes: Code[] = [];
    for (let g = 0; g < groups; g += 1) {
      codes.push(readCode(256 + 24 + cacheSize));
      codes.push(readCode(256));
      codes.push(readCode(256));
      codes.push(readCode(256));
      codes.push(readCode(40));
    }
    const cache = cacheSize > 0 ? new Uint32Array(cacheSize) : null;
    const cacheShift = 32 - cacheBits;
    const total = w * h;
    let pos = 0;
    let x = 0;
    let y = 0;
    let lastCached = 0;
    const blockMask = prefixBits > 0 ? (1 << prefixBits) - 1 : 0;
    let group = 0;
    let green = codes[0];
    let red = codes[1];
    let blue = codes[2];
    let alpha = codes[3];
    let distance = codes[4];
    const pickGroup = (): void => {
      if (entropy === null) return;
      const g =
        ((entropy[(y >> prefixBits) * entropyWidth + (x >> prefixBits)] ?? 0) >> 8) & 0xffff;
      if (g === group && pos !== 0) return;
      group = g;
      green = codes[g * 5];
      red = codes[g * 5 + 1];
      blue = codes[g * 5 + 2];
      alpha = codes[g * 5 + 3];
      distance = codes[g * 5 + 4];
    };
    pickGroup();
    while (pos < total) {
      if (entropy !== null && (x & blockMask) === 0) pickGroup();
      const s = readSymbol(green);
      if (s < 256) {
        const r = readSymbol(red);
        const b = readSymbol(blue);
        const a = readSymbol(alpha);
        out[pos] = ((a << 24) | (r << 16) | (s << 8) | b) >>> 0;
        pos += 1;
        x += 1;
        if (x >= w) {
          x = 0;
          y += 1;
        }
      } else if (s < 256 + 24) {
        const length = copyValue(s - 256);
        const distanceSymbol = readSymbol(distance);
        const code = copyValue(distanceSymbol);
        let dist: number;
        if (code > 120) dist = code - 120;
        else {
          const dx = DISTANCE_MAP[(code - 1) * 2] ?? 0;
          const dy = DISTANCE_MAP[(code - 1) * 2 + 1] ?? 0;
          dist = dx + dy * w;
          if (dist < 1) dist = 1;
        }
        if (dist > pos || pos + length > total) fail('backward reference out of range');
        for (let k = 0; k < length; k += 1) {
          out[pos] = out[pos - dist] ?? 0;
          pos += 1;
        }
        x += length;
        while (x >= w) {
          x -= w;
          y += 1;
        }
        if (entropy !== null && pos < total) pickGroup();
      } else {
        if (cache === null) fail('colour cache symbol without a cache');
        // bring the cache up to date before reading it
        while (lastCached < pos) {
          const c = out[lastCached] ?? 0;
          (cache as Uint32Array)[Math.imul(c, 0x1e35a7bd) >>> cacheShift] = c;
          lastCached += 1;
        }
        out[pos] = (cache as Uint32Array)[s - 280] ?? 0;
        pos += 1;
        x += 1;
        if (x >= w) {
          x = 0;
          y += 1;
        }
      }
      if (cache !== null && s < 280) {
        while (lastCached < pos) {
          const c = out[lastCached] ?? 0;
          cache[Math.imul(c, 0x1e35a7bd) >>> cacheShift] = c;
          lastCached += 1;
        }
      }
    }
  };

  // ---- transforms (read in order, undone in reverse) ----
  interface Transform {
    readonly type: number;
    readonly bits: number;
    readonly width: number;
    readonly data: Uint32Array;
  }
  const transforms: Transform[] = [];
  let xsize = width;
  const seen = new Set<number>();
  while (readBits(1) === 1) {
    const type = readBits(2);
    if (seen.has(type)) fail('a transform appears twice');
    seen.add(type);
    if (type === 0 || type === 1) {
      const bits = readBits(3) + 2;
      const bw = Math.ceil(xsize / (1 << bits));
      const bh = Math.ceil(height / (1 << bits));
      const data = new Uint32Array(bw * bh);
      decodeImage(bw, bh, false, data);
      transforms.push({ type, bits, width: xsize, data });
    } else if (type === 2) {
      transforms.push({ type, bits: 0, width: xsize, data: new Uint32Array(0) });
    } else {
      const size = readBits(8) + 1;
      const palette = new Uint32Array(size);
      decodeImage(size, 1, false, palette);
      for (let i = 1; i < size; i += 1) {
        const p = palette[i - 1] ?? 0;
        const c = palette[i] ?? 0;
        palette[i] =
          ((((c >>> 24) + (p >>> 24)) & 0xff) << 24) |
          ((((c >>> 16) + (p >>> 16)) & 0xff) << 16) |
          ((((c >>> 8) + (p >>> 8)) & 0xff) << 8) |
          ((c + p) & 0xff);
      }
      const bits = size <= 2 ? 3 : size <= 4 ? 2 : size <= 16 ? 1 : 0;
      transforms.push({ type, bits, width: xsize, data: palette });
      xsize = Math.ceil(xsize / (1 << bits));
    }
  }
  let pixels = new Uint32Array(xsize * height);
  decodeImage(xsize, height, true, pixels);
  // the reader looks up to four bytes ahead; past that, the stream was short
  if (bytePos - 4 > srcLength) fail('the bitstream ran past its end');

  const add = (a: number, b: number): number =>
    ((((a >>> 24) + (b >>> 24)) & 0xff) << 24) |
    ((((a >>> 16) + (b >>> 16)) & 0xff) << 16) |
    ((((a >>> 8) + (b >>> 8)) & 0xff) << 8) |
    ((a + b) & 0xff);
  const average = (a: number, b: number): number =>
    ((((a >>> 24) + (b >>> 24)) >>> 1) << 24) |
    (((((a >>> 16) & 0xff) + ((b >>> 16) & 0xff)) >>> 1) << 16) |
    (((((a >>> 8) & 0xff) + ((b >>> 8) & 0xff)) >>> 1) << 8) |
    (((a & 0xff) + (b & 0xff)) >>> 1);
  const clamp = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

  for (let t = transforms.length - 1; t >= 0; t -= 1) {
    const transform = transforms[t];
    const w = transform.width;
    if (transform.type === 2) {
      for (let i = 0; i < pixels.length; i += 1) {
        const c = pixels[i] ?? 0;
        const g = (c >>> 8) & 0xff;
        pixels[i] =
          ((c & 0xff00ff00) | ((((c >>> 16) + g) & 0xff) << 16) | (((c & 0xff) + g) & 0xff)) >>> 0;
      }
    } else if (transform.type === 1) {
      const bits = transform.bits;
      const bw = Math.ceil(w / (1 << bits));
      for (let yy = 0; yy < height; yy += 1) {
        for (let xx = 0; xx < w; xx += 1) {
          const i = yy * w + xx;
          const m = transform.data[(yy >> bits) * bw + (xx >> bits)] ?? 0;
          const greenToRed = ((m & 0xff) << 24) >> 24;
          const greenToBlue = (((m >>> 8) & 0xff) << 24) >> 24;
          const redToBlue = (((m >>> 16) & 0xff) << 24) >> 24;
          const c = pixels[i] ?? 0;
          const g = (((c >>> 8) & 0xff) << 24) >> 24;
          let r = (c >>> 16) & 0xff;
          let b = c & 0xff;
          r = (r + ((greenToRed * g) >> 5)) & 0xff;
          b = (b + ((greenToBlue * g) >> 5)) & 0xff;
          b = (b + ((redToBlue * ((r << 24) >> 24)) >> 5)) & 0xff;
          pixels[i] = ((c & 0xff00ff00) | (r << 16) | b) >>> 0;
        }
      }
    } else if (transform.type === 0) {
      const bits = transform.bits;
      const bw = Math.ceil(w / (1 << bits));
      for (let yy = 0; yy < height; yy += 1) {
        for (let xx = 0; xx < w; xx += 1) {
          const i = yy * w + xx;
          let predicted: number;
          if (yy === 0) predicted = xx === 0 ? 0xff000000 : (pixels[i - 1] ?? 0);
          else if (xx === 0) predicted = pixels[i - w] ?? 0;
          else {
            const mode = ((transform.data[(yy >> bits) * bw + (xx >> bits)] ?? 0) >>> 8) & 0xf;
            const L = pixels[i - 1] ?? 0;
            const T = pixels[i - w] ?? 0;
            const TL = pixels[i - w - 1] ?? 0;
            // the rightmost column's top-right is the leftmost pixel of this row: i - w + 1 already is
            const TR = pixels[i - w + 1] ?? 0;
            switch (mode) {
              case 0:
                predicted = 0xff000000;
                break;
              case 1:
                predicted = L;
                break;
              case 2:
                predicted = T;
                break;
              case 3:
                predicted = TR;
                break;
              case 4:
                predicted = TL;
                break;
              case 5:
                predicted = average(average(L, TR), T);
                break;
              case 6:
                predicted = average(L, TL);
                break;
              case 7:
                predicted = average(L, T);
                break;
              case 8:
                predicted = average(TL, T);
                break;
              case 9:
                predicted = average(T, TR);
                break;
              case 10:
                predicted = average(average(L, TL), average(T, TR));
                break;
              case 11: {
                // select: whichever of L and T is nearer (Manhattan, per channel) to L + T - TL
                let pl = 0;
                let pt = 0;
                for (let shift = 0; shift < 32; shift += 8) {
                  const l = (L >>> shift) & 0xff;
                  const tt = (T >>> shift) & 0xff;
                  const tl = (TL >>> shift) & 0xff;
                  pl += Math.abs(tt - tl);
                  pt += Math.abs(l - tl);
                }
                predicted = pl < pt ? L : T;
                break;
              }
              case 12: {
                let v = 0;
                for (let shift = 0; shift < 32; shift += 8) {
                  v |=
                    clamp(
                      ((L >>> shift) & 0xff) + ((T >>> shift) & 0xff) - ((TL >>> shift) & 0xff),
                    ) << shift;
                }
                predicted = v >>> 0;
                break;
              }
              case 13: {
                const avg = average(L, T);
                let v = 0;
                for (let shift = 0; shift < 32; shift += 8) {
                  const a = (avg >>> shift) & 0xff;
                  const b = (TL >>> shift) & 0xff;
                  v |= clamp(a + (((a - b) / 2) | 0)) << shift;
                }
                predicted = v >>> 0;
                break;
              }
              default:
                predicted = 0xff000000;
            }
          }
          pixels[i] = add(pixels[i] ?? 0, predicted) >>> 0;
        }
      }
    } else {
      // colour indexing: indices in green, several to a pixel when bundled
      const bits = transform.bits;
      const palette = transform.data;
      const outWidth = w;
      const packedWidth = Math.ceil(outWidth / (1 << bits));
      const unpacked = new Uint32Array(outWidth * height);
      const bitsPerIndex = 8 >> bits;
      const indexMask = (1 << bitsPerIndex) - 1;
      const perPixelMask = (1 << bits) - 1;
      for (let yy = 0; yy < height; yy += 1) {
        for (let xx = 0; xx < outWidth; xx += 1) {
          const packed = pixels[yy * packedWidth + (xx >> bits)] ?? 0;
          const index =
            (((packed >>> 8) & 0xff) >> ((xx & perPixelMask) * bitsPerIndex)) & indexMask;
          unpacked[yy * outWidth + xx] = index < palette.length ? (palette[index] ?? 0) : 0;
        }
      }
      pixels = unpacked;
    }
  }

  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const c = pixels[i] ?? 0;
    const o = i * 4;
    data[o] = (c >>> 16) & 0xff;
    data[o + 1] = (c >>> 8) & 0xff;
    data[o + 2] = c & 0xff;
    data[o + 3] = c >>> 24;
  }
  return { width, height, data };
}
