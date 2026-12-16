/**
 * Procedural garments: a tube skirt, a cape and a poncho, built around whatever body is
 * loaded so the demo stands up without any exported asset. Each returns the raw mesh
 * plus the vertices that should be welded to a bone (the waistband, the shoulder line,
 * the neck hole) — the thing that makes a garment follow a walking body instead of
 * sliding off it.
 */

import { Vector3 } from 'three/webgpu';
import type { Body } from '../body/body';

export interface RawGarment {
  name: string;
  positions: Float32Array;
  indices: Uint32Array;
  uvs: Float32Array;
  /** Vertices welded to a bone from the start (waistband / shoulders / neck). */
  pins: { vertex: number; bone: string }[];
  colour: number;
  /** Vertex mass in kg; heavier cloth swings slower. */
  massPerVertex: number;
}

/** Joint positions the builders need, read from the body in its rest pose. */
export interface BodyAnchors {
  hips: Vector3;
  chest: Vector3;
  neck: Vector3;
  leftShoulder: Vector3;
  rightShoulder: Vector3;
  knee: Vector3;
}

export function readAnchors(body: Body): BodyAnchors {
  const at = (name: string, fallback: [number, number, number]): Vector3 => {
    const m = body.getBoneMatrixWorld(name);
    return m ? new Vector3().setFromMatrixPosition(m) : new Vector3(...fallback);
  };
  return {
    hips: at('Hips', [0, 0.98, 0]),
    chest: at('Chest', [0, 1.3, 0]),
    neck: at('Neck1', [0, 1.46, 0]),
    leftShoulder: at('LeftShoulder', [0.04, 1.42, 0]),
    rightShoulder: at('RightShoulder', [-0.04, 1.42, 0]),
    knee: at('LeftShin', [0.09, 0.52, 0]),
  };
}

/** A closed tube: 64 columns around, 24 rows down, waist at the hips, flaring to the knee. */
export function buildSkirt(a: BodyAnchors): RawGarment {
  const COLS = 64, ROWS = 24;
  const top = a.hips.y + 0.02;
  const bottom = Math.min(a.knee.y, top - 0.2);
  const rTop = 0.17, rBottom = 0.30;
  const n = COLS * ROWS;
  const positions = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const indices = new Uint32Array(COLS * (ROWS - 1) * 6);

  for (let r = 0; r < ROWS; r++) {
    const v = r / (ROWS - 1);
    const y = top + (bottom - top) * v;
    const rad = rTop + (rBottom - rTop) * v * v; // quadratic: hangs straight then flares
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      const ang = (c / COLS) * Math.PI * 2;
      positions[i * 3] = a.hips.x + Math.cos(ang) * rad;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = a.hips.z + Math.sin(ang) * rad * 0.8; // slightly elliptical, like a body
      uvs[i * 2] = c / COLS;
      uvs[i * 2 + 1] = 1 - v;
    }
  }
  let k = 0;
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS; c++) {
      const c1 = (c + 1) % COLS;
      const a0 = r * COLS + c, b0 = r * COLS + c1;
      const a1 = (r + 1) * COLS + c, b1 = (r + 1) * COLS + c1;
      indices[k++] = a0; indices[k++] = a1; indices[k++] = b1;
      indices[k++] = a0; indices[k++] = b1; indices[k++] = b0;
    }
  }
  const pins = Array.from({ length: COLS }, (_, c) => ({ vertex: c, bone: 'Hips' }));
  return { name: 'Skirt', positions, indices, uvs, pins, colour: 0x7a4fd8, massPerVertex: 0.02 };
}

/** A 0.7 x 1.1 m sheet hanging down the back, its top row welded to the shoulder line. */
export function buildCape(a: BodyAnchors): RawGarment {
  const COLS = 29, ROWS = 45;           // ~2.5 cm quads -> 1305 particles
  const W = 0.7, H = 1.1;
  const topY = (a.leftShoulder.y + a.rightShoulder.y) * 0.5 + 0.04;
  const backZ = a.chest.z - 0.13;
  const n = COLS * ROWS;
  const positions = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const indices = new Uint32Array((COLS - 1) * (ROWS - 1) * 6);

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      const u = c / (COLS - 1), v = r / (ROWS - 1);
      const x = (u - 0.5) * W;
      // Curve the top of the sheet round the back so it starts on the shoulders.
      const wrap = (1 - v) * 0.06 * (1 - (x / (W / 2)) ** 2);
      positions[i * 3] = x;
      positions[i * 3 + 1] = topY - v * H;
      positions[i * 3 + 2] = backZ - wrap;
      uvs[i * 2] = u; uvs[i * 2 + 1] = 1 - v;
    }
  }
  let k = 0;
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const a0 = r * COLS + c, b0 = a0 + 1, a1 = (r + 1) * COLS + c, b1 = a1 + 1;
      indices[k++] = a0; indices[k++] = a1; indices[k++] = b1;
      indices[k++] = a0; indices[k++] = b1; indices[k++] = b0;
    }
  }
  // Top row only: the outer thirds ride the shoulders, the middle rides the chest.
  const pins = Array.from({ length: COLS }, (_, c) => {
    const x = positions[c * 3];
    const bone = x > 0.10 ? 'LeftShoulder' : x < -0.10 ? 'RightShoulder' : 'Chest';
    return { vertex: c, bone };
  });
  return { name: 'Cape', positions, indices, uvs, pins, colour: 0xc0392b, massPerVertex: 0.025 };
}

/** A square sheet with a neck hole, pinned on the ring of vertices around the hole. */
export function buildPoncho(a: BodyAnchors): RawGarment {
  const N = 37;                   // 37 x 37 grid over 0.9 m -> 2.5 cm quads
  const SIZE = 0.9;
  const HOLE = 0.085;
  const y = a.neck.y - 0.03;
  const raw: number[] = [];
  const rawUv: number[] = [];
  const map = new Int32Array(N * N).fill(-1);

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const u = c / (N - 1), v = r / (N - 1);
      const x = (u - 0.5) * SIZE, z = (v - 0.5) * SIZE;
      if (Math.hypot(x, z) < HOLE) continue;     // the neck hole
      map[r * N + c] = raw.length / 3;
      raw.push(a.neck.x + x, y, a.neck.z + z);
      rawUv.push(u, 1 - v);
    }
  }
  const tris: number[] = [];
  for (let r = 0; r < N - 1; r++) {
    for (let c = 0; c < N - 1; c++) {
      const a0 = map[r * N + c], b0 = map[r * N + c + 1];
      const a1 = map[(r + 1) * N + c], b1 = map[(r + 1) * N + c + 1];
      if (a0 < 0 || b0 < 0 || a1 < 0 || b1 < 0) continue;
      tris.push(a0, a1, b1, a0, b1, b0);
    }
  }
  const positions = new Float32Array(raw);
  const pins: { vertex: number; bone: string }[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const d = Math.hypot(positions[i * 3] - a.neck.x, positions[i * 3 + 2] - a.neck.z);
    if (d < HOLE + 0.035) pins.push({ vertex: i, bone: 'Neck1' });
  }
  return {
    name: 'Poncho',
    positions,
    indices: Uint32Array.from(tris),
    uvs: Float32Array.from(rawUv),
    pins,
    colour: 0x2d9c6a,
    massPerVertex: 0.022,
  };
}
