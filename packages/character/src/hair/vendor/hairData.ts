/**
 * HAIR STRANDS on disk (tools/hair_strands.py): hair.json (the guide strands in the bind frame, the rig bones the
 * fading-in hair still blends, a few check centres) and hair.bind.bin (HBND0001: u32 n, i32 gaussian[n], u16 slot[4n],
 * f32 weight[4n], u32 m, u8 hair mask[m]) next to the body splat. Slots: the proxies first (one per rig bone of
 * `proxies`), then every strand's points in order. Absent files: the hair stays skinned as before.
 */

export interface HairStrand {
  /** The rig bone its pinned points ride. */
  root: number;
  /** Its first `pinned` points ride the root bone rigidly. */
  pinned: number;
  /** Bind-frame points, root first (3 each), and each one's distance from the scalp skin, m. */
  points: Float32Array;
  s: Float32Array;
  /** Per point its 4 reference bones and weights (the binding of the hair around it), when the file has them. */
  refJ?: Uint16Array;
  refW?: Float32Array;
  /** A BRANCH (hair splitting off a lock): its root rides this [strand, point] of an earlier strand. */
  parent?: [number, number];
  /** Which rule made it (hair_strands.py): tail, lock, flow, fill, branch, guide, short, hook, mustache. */
  kind?: string;
  /** The share of the body's acceleration it feels (mid-length hair's, from hair_strands.py; absent: 1). */
  inertia?: number;
  /** Per point its stiffness 0..1 (1 near the scalp, easing free with the distance from it). */
  stiff?: Float32Array;
}

export interface HairData {
  character: string;
  bodyCount: number;
  proxies: number[];
  strands: HairStrand[];
  /** The body-splat gaussians on the strands, their 4 slots and weights. */
  idx: Int32Array;
  joints: Uint16Array;
  weights: Float32Array;
  /** Per body gaussian (when the file has it): 0 not hair, 1 hair on its own skinning, 2 on the strands. */
  mask: Uint8Array | null;
  check: number[][];
}

/** hair.json + hair.bind.bin under `dir` (ending in '/'), or null when the character has none. */
export async function loadHair(dir: string): Promise<HairData | null> {
  let doc: { format?: string; character: string; bodyCount: number; proxies: number[]; check: number[][];
    strands: { root: number; pinned: number; points: number[][]; s: number[]; refJ?: number[]; refW?: number[]; stiff?: number[]; parent?: [number, number]; kind?: string; inertia?: number }[] };
  try {
    const r = await fetch(`${dir}hair.json`);
    if (!r.ok) return null;
    doc = await r.json();
  } catch { return null; }
  if (doc.format !== 'garmentTesting-hair') return null;
  const r = await fetch(`${dir}hair.bind.bin`);
  if (!r.ok) return null;
  const buf = await r.arrayBuffer();
  if (new TextDecoder().decode(new Uint8Array(buf, 0, 8)) !== 'HBND0001') return null;
  const n = new DataView(buf).getUint32(8, true);
  let o = 12;
  const idx = new Int32Array(buf.slice(o, o + n * 4)); o += n * 4;
  const joints = new Uint16Array(buf.slice(o, o + n * 8)); o += n * 8;
  const weights = new Float32Array(buf.slice(o, o + n * 16)); o += n * 16;
  let mask: Uint8Array | null = null;
  if (buf.byteLength >= o + 4) { const m = new DataView(buf).getUint32(o, true); mask = new Uint8Array(buf.slice(o + 4, o + 4 + m)); }
  return {
    character: doc.character, bodyCount: doc.bodyCount, proxies: doc.proxies, check: doc.check,
    strands: doc.strands.map((s) => ({
      root: s.root, pinned: s.pinned, points: Float32Array.from(s.points.flat()), s: Float32Array.from(s.s),
      ...(s.refJ && s.refW ? { refJ: Uint16Array.from(s.refJ), refW: Float32Array.from(s.refW) } : {}),
      ...(s.stiff ? { stiff: Float32Array.from(s.stiff) } : {}),
      ...(s.parent ? { parent: [s.parent[0], s.parent[1]] as [number, number] } : {}),
      ...(s.kind ? { kind: s.kind } : {}),
      ...(s.inertia !== undefined ? { inertia: s.inertia } : {}),
    })),
    idx, joints, weights, mask,
  };
}

/** Why `d` does not fit a body splat with these rest centres (a rebuilt splat), or null when it does. */
export function hairMismatch(d: HairData, restCentre: Float32Array, count: number): string | null {
  if (d.bodyCount !== count) return `hair.json is for ${d.bodyCount} body gaussians, the splat has ${count}`;
  for (const [g, x, y, z] of d.check) {
    if (Math.hypot(restCentre[g * 3] - x, restCentre[g * 3 + 1] - y, restCentre[g * 3 + 2] - z) > 1e-4) return `gaussian ${g} moved: rebuild hair_strands.py`;
  }
  return null;
}
