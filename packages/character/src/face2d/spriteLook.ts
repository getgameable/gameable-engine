/**
 * The look of a drawn 2D face element: a user can fine-tune the look and blending of the 2D elements onto the 3D
 * model (brightness, saturation, hue, contrast) and the fading of the edge of each element's alpha, so that, for
 * example, the outside edges of Reading Monster's mouth have a less clear edge and blend more into the 3D model.
 *
 * A look belongs to an ELEMENT (the mouth, the eye) and applies to every pose of it. Colour is one matrix over the
 * picture's own (un-premultiplied) colours. The edge fade works from the alpha: the element's SILHOUETTE is its
 * opaque area with every enclosed hole filled (so a gap inside the drawing keeps its hard edge and only the outside
 * melts), each pixel's distance to the outside of that silhouette is measured once per picture, and the alpha is
 * eased from 0 at the edge to its own value `fade` deep (a fraction of the picture's smaller side, so it is the same
 * look at any resolution). Pictures are processed once per look and kept: drawing a frame costs nothing extra.
 *
 * The math is plain (tested); the cache at the bottom needs a canvas.
 */

export interface SpriteLook {
  /** -1..1: darker, brighter (0 = as drawn) */
  brightness: number;
  /** -1..1 */
  contrast: number;
  /** -1..1: grey, vivid */
  saturation: number;
  /** degrees, -180..180 */
  hue: number;
  /** 0..0.25: how deep the outside edge fades, as a fraction of the picture's smaller side */
  edgeFade: number;
}
export const LOOK_DEFAULT: SpriteLook = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  hue: 0,
  edgeFade: 0,
};
export const LOOK_LIMITS = { tone: 1, hue: 180, edgeFade: 0.25 };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export function spriteLook(raw: unknown): SpriteLook {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    brightness: clamp(num(r.brightness, 0), -LOOK_LIMITS.tone, LOOK_LIMITS.tone),
    contrast: clamp(num(r.contrast, 0), -LOOK_LIMITS.tone, LOOK_LIMITS.tone),
    saturation: clamp(num(r.saturation, 0), -LOOK_LIMITS.tone, LOOK_LIMITS.tone),
    hue: clamp(num(r.hue, 0), -LOOK_LIMITS.hue, LOOK_LIMITS.hue),
    edgeFade: clamp(num(r.edgeFade, 0), 0, LOOK_LIMITS.edgeFade),
  };
}
export const isDefaultLook = (l: SpriteLook) =>
  l.brightness === 0 && l.contrast === 0 && l.saturation === 0 && l.hue === 0 && l.edgeFade === 0;
export const lookKey = (l: SpriteLook) =>
  [l.brightness, l.contrast, l.saturation, l.hue, l.edgeFade].join('|');

// ------------------------------------------------------------------------------------------------------- the colour
/**
 * The look's colour as one 3 x 4 matrix on colours in 0..1 (rows r, g, b; the fourth column is the offset): hue
 * (a turn about the grey axis), then saturation (away from or towards the pixel's own grey), then contrast about
 * mid grey, then brightness.
 */
export function colorMatrix(l: SpriteLook): number[] {
  const LR = 0.2126,
    LG = 0.7152,
    LB = 0.0722;
  const a = (l.hue * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a);
  // the hue turn (the matrix CSS hue-rotate uses)
  let m = [
    LR + c * (1 - LR) - s * LR,
    LG - c * LG - s * LG,
    LB - c * LB + s * (1 - LB),
    0,
    LR - c * LR + s * 0.143,
    LG + c * (1 - LG) + s * 0.14,
    LB - c * LB - s * 0.283,
    0,
    LR - c * LR - s * (1 - LR),
    LG - c * LG + s * LG,
    LB + c * (1 - LB) + s * LB,
    0,
  ];
  const mul = (n: number[]) => {
    const o = new Array<number>(12);
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < 3; k++)
        o[r * 4 + k] = n[r * 4] * m[k] + n[r * 4 + 1] * m[4 + k] + n[r * 4 + 2] * m[8 + k];
      o[r * 4 + 3] = n[r * 4] * m[3] + n[r * 4 + 1] * m[7] + n[r * 4 + 2] * m[11] + n[r * 4 + 3];
    }
    m = o;
  };
  const sat = 1 + l.saturation;
  mul([
    LR * (1 - sat) + sat,
    LG * (1 - sat),
    LB * (1 - sat),
    0,
    LR * (1 - sat),
    LG * (1 - sat) + sat,
    LB * (1 - sat),
    0,
    LR * (1 - sat),
    LG * (1 - sat),
    LB * (1 - sat) + sat,
    0,
  ]);
  const con = 1 + l.contrast;
  mul([con, 0, 0, 0.5 * (1 - con), 0, con, 0, 0.5 * (1 - con), 0, 0, con, 0.5 * (1 - con)]);
  const bri = 1 + l.brightness;
  mul([bri, 0, 0, 0, 0, bri, 0, 0, 0, 0, bri, 0]);
  return m;
}

/** the matrix over RGBA bytes, in place (alpha untouched) */
export function applyColor(data: Uint8ClampedArray, m: number[]): void {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const r = data[i] / 255,
      g = data[i + 1] / 255,
      b = data[i + 2] / 255;
    data[i] = 255 * (m[0] * r + m[1] * g + m[2] * b + m[3]);
    data[i + 1] = 255 * (m[4] * r + m[5] * g + m[6] * b + m[7]);
    data[i + 2] = 255 * (m[8] * r + m[9] * g + m[10] * b + m[11]);
  }
}

// ---------------------------------------------------------------------------------------------------- the edge fade
/**
 * For every pixel, how far inside the element's silhouette it is, in pixels (0 outside, capped at 255). The
 * silhouette is what is not reachable from the picture's border through see-through pixels: an enclosed hole counts
 * as inside, so its rim is never an "edge". Two chamfer passes (3 for a step, 4 for a diagonal): within a few per
 * cent of the true distance, in one sweep each way.
 */
export function edgeDistance(
  alpha: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  threshold = 8,
): Uint8Array {
  const n = w * h;
  // 1 = outside (see-through and connected to the border)
  const outside = new Uint8Array(n);
  const stack = new Int32Array(n);
  let top = 0;
  const push = (i: number) => {
    if (outside[i] || alpha[i] > threshold) return;
    outside[i] = 1;
    stack[top++] = i;
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (top > 0) {
    const i = stack[--top];
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < n - w) push(i + w);
  }
  const BIG = 60000;
  const d = new Uint16Array(n);
  // the picture's border counts as outside too: a drawing cut by its own frame fades there as well
  for (let i = 0; i < n; i++) d[i] = outside[i] ? 0 : BIG;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : d[y * w + x]);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i],
        at(x - 1, y) + 3,
        at(x, y - 1) + 3,
        at(x - 1, y - 1) + 4,
        at(x + 1, y - 1) + 4,
      );
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i] === 0) continue;
      d[i] = Math.min(
        d[i],
        at(x + 1, y) + 3,
        at(x, y + 1) + 3,
        at(x + 1, y + 1) + 4,
        at(x - 1, y + 1) + 4,
      );
    }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.min(255, Math.round(d[i] / 3));
  return out;
}

/** the alpha eased from 0 at the silhouette's edge to its own value `px` pixels deep, in place */
export function fadeEdge(data: Uint8ClampedArray, dist: Uint8Array, px: number): void {
  if (px <= 0) return;
  for (let i = 0, p = 0; i < dist.length; i++, p += 4) {
    if (data[p + 3] === 0) continue;
    const t = clamp((dist[i] - 0.5) / px, 0, 1);
    data[p + 3] = data[p + 3] * t * t * (3 - 2 * t);
  }
}

/** the fade in pixels for a picture of this size: the same look at any resolution */
export const fadePx = (l: SpriteLook, w: number, h: number) => l.edgeFade * Math.min(w, h);

// ------------------------------------------------------------------------------------------------------ match a body
/** a colour as hue (degrees), saturation and lightness (0..1) */
export function toHsl(rgb: [number, number, number]): [number, number, number] {
  const r = rgb[0] / 255,
    g = rgb[1] / 255,
    b = rgb[2] / 255;
  const mx = Math.max(r, g, b),
    mn = Math.min(r, g, b),
    l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const dd = mx - mn;
  const s = l > 0.5 ? dd / (2 - mx - mn) : dd / (mx + mn);
  const hh =
    mx === r ? (g - b) / dd + (g < b ? 6 : 0) : mx === g ? (b - r) / dd + 2 : (r - g) / dd + 4;
  return [hh * 60, s, l];
}

/**
 * The look that takes an element's own edge colour (its fur fringe) to the body's colour around it: a hue turn, more
 * or less saturation, brighter or darker. Contrast and the edge fade stay as they are. A proposal: the person sees it
 * applied and can undo it.
 */
export function matchLook(
  element: [number, number, number],
  body: [number, number, number],
  cur: SpriteLook = LOOK_DEFAULT,
): SpriteLook {
  const [h0, s0, l0] = toHsl(element),
    [h1, s1, l1] = toHsl(body);
  let dh = h1 - h0;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  // a grey has no hue worth turning to
  if (s0 < 0.05 || s1 < 0.05) dh = 0;
  const round = (v: number) => Math.round(v * 100) / 100;
  return spriteLook({
    ...cur,
    hue: Math.round(dh),
    saturation: round(clamp(s0 > 0.02 ? s1 / s0 - 1 : 0, -1, 1)),
    brightness: round(clamp(l0 > 0.02 ? l1 / l0 - 1 : 0, -1, 1)),
  });
}

// --------------------------------------------------------------------------------------------------------- the cache
interface Kept {
  dist?: Uint8Array;
  key?: string;
  canvas?: HTMLCanvasElement;
}
const kept = new WeakMap<HTMLImageElement, Kept>();

/**
 * A pose's picture with its element's look: the picture itself when the look is the default, else a canvas made once
 * and kept until the look changes (the distance map is kept for good: only the easing is redone when the fade moves).
 */
export function lookedSprite(img: HTMLImageElement, look: SpriteLook): CanvasImageSource {
  if (isDefaultLook(look) || typeof document === 'undefined' || !img.naturalWidth) return img;
  let k = kept.get(img);
  if (!k) kept.set(img, (k = {}));
  const key = lookKey(look);
  if (k.key === key && k.canvas) return k.canvas;
  const w = img.naturalWidth,
    h = img.naturalHeight;
  const c = k.canvas ?? document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return img;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0);
  let px: ImageData;
  try {
    px = ctx.getImageData(0, 0, w, h);
  } catch {
    return img; // a picture from another origin without CORS: shown as it is rather than not at all
  }
  if (look.brightness || look.contrast || look.saturation || look.hue)
    applyColor(px.data, colorMatrix(look));
  if (look.edgeFade > 0) {
    if (!k.dist) {
      const alpha = new Uint8Array(w * h);
      for (let i = 0; i < alpha.length; i++) alpha[i] = px.data[i * 4 + 3];
      k.dist = edgeDistance(alpha, w, h);
    }
    fadeEdge(px.data, k.dist, fadePx(look, w, h));
  }
  ctx.putImageData(px, 0, 0);
  k.key = key;
  k.canvas = c;
  return c;
}

/** the mean colour of a picture's outer band (its fringe: what should sit on the body), null if it has none */
export function edgeColor(img: HTMLImageElement, band = 0.08): [number, number, number] | null {
  if (typeof document === 'undefined' || !img.naturalWidth) return null;
  const w = img.naturalWidth,
    h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  let px: ImageData;
  try {
    px = ctx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }
  let k = kept.get(img);
  if (!k) kept.set(img, (k = {}));
  if (!k.dist) {
    const alpha = new Uint8Array(w * h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = px.data[i * 4 + 3];
    k.dist = edgeDistance(alpha, w, h);
  }
  const deep = band * Math.min(w, h);
  let r = 0,
    g = 0,
    b = 0,
    n = 0;
  for (let i = 0; i < k.dist.length; i++) {
    if (k.dist[i] < 2 || k.dist[i] > deep || px.data[i * 4 + 3] < 200) continue;
    r += px.data[i * 4];
    g += px.data[i * 4 + 1];
    b += px.data[i * 4 + 2];
    n++;
  }
  return n > 50 ? [r / n, g / n, b / n] : null;
}
