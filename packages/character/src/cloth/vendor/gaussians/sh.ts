/**
 * The spherical-harmonics sidecar of a captured splat file: `GGSH0001` (tools/build_garment.py write_sh,
 * tools/export_character.py --all): u32 count, u32 coefficients (48), then per gaussian 48 float16: the SH DC (3),
 * then the 45 higher coefficients channel-major as the ply stores them (r1..r15, g1..g15, b1..b15).
 *
 * Repacked here COEFFICIENT-major, 16 RGBA texels per gaussian (texel k = r_k, g_k, b_k, 0), the layout the shader
 * walks (capturedSplats.ts): k = 0 is the DC, 1..3 degree 1, 4..8 degree 2, 9..15 degree 3. The values stay float16
 * bit patterns (Uint16Array) and go straight into a HalfFloat data texture.
 */

export const GGSH_MAGIC = 'GGSH0001';
/** Texels per gaussian in the packed SH texture. */
export const SH_TEXELS = 16;

export interface ShData {
  count: number;
  /** count x 16 x 4 float16 bit patterns, coefficient-major. */
  packed: Uint16Array;
}

export function parseSh(buf: ArrayBuffer): ShData {
  const dv = new DataView(buf);
  let magic = '';
  for (let i = 0; i < 8 && i < buf.byteLength; i++) magic += String.fromCharCode(dv.getUint8(i));
  if (magic !== GGSH_MAGIC) throw new Error(`not a ${GGSH_MAGIC} file (magic "${magic}")`);
  const n = dv.getUint32(8, true);
  const nc = dv.getUint32(12, true);
  const want = 16 + n * nc * 2;
  if (buf.byteLength !== want) throw new Error(`${GGSH_MAGIC}: ${buf.byteLength} bytes, expected ${want} for ${n} x ${nc}`);
  const src = new Uint16Array(buf, 16, n * nc);
  const packed = new Uint16Array(n * SH_TEXELS * 4);
  const bands = Math.min(15, Math.floor((nc - 3) / 3));
  for (let i = 0; i < n; i++) {
    const s = i * nc, d = i * SH_TEXELS * 4;
    packed[d] = src[s]; packed[d + 1] = src[s + 1]; packed[d + 2] = src[s + 2];
    for (let k = 0; k < bands; k++) {
      const o = d + (k + 1) * 4;
      packed[o] = src[s + 3 + k];
      packed[o + 1] = src[s + 3 + bands + k];
      packed[o + 2] = src[s + 3 + 2 * bands + k];
    }
  }
  return { count: n, packed };
}

export async function loadSh(url: string): Promise<ShData> {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return parseSh(await res.arrayBuffer());
}

/** float16 bit pattern of a float (round to nearest even); for tests and for the few values packed on the CPU. */
export function toHalf(v: number): number {
  const f = new Float32Array(1), u = new Uint32Array(f.buffer);
  f[0] = v;
  const x = u[0];
  const sign = (x >>> 16) & 0x8000;
  let exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);
  exp = exp - 127 + 15;
  if (exp >= 0x1f) return sign | 0x7c00;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - exp;
    let h = mant >> shift;
    if ((mant >> (shift - 1)) & 1) h++;
    return sign | h;
  }
  let h = sign | (exp << 10) | (mant >> 13);
  if (mant & 0x1000) h++;
  return h;
}

export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * Math.pow(2, -14) * (mant / 1024);
  if (exp === 0x1f) return mant ? NaN : sign * Infinity;
  return sign * Math.pow(2, exp - 15) * (1 + mant / 1024);
}
