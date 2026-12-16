/** Load-only studio displacement binding; independent of visibility, sheet and cap metadata. */
import type { FaceSplats } from './mouth.js';
import type { MouthHidden } from './mouthHidden.js';
import { mouthRestLine } from './mouthSheetSources.js';
import { nearestVertices, take, type NearestVertices } from './nearestVertices.js';

const CANDIDATES = 12;
const DONORS = 4;
const FULL_M = 0.008;
const NONE_M = 0.02;
/** A donor candidate is cut at this squared distance (`studioMouthDonors`). */
const CUT = (NONE_M * 1.5) ** 2;
/** The donor index's cell: a point's twelve nearest usually lie within its first two rings of cells. */
const CELL_M = 0.006;

/** The eligible donor vertices by cell (`mouthDonorIndex`). */
export type MouthDonorIndex = NearestVertices;

/**
 * Index the eligible donor vertices once, so each point's donors read the few vertices around it rather
 * than every vertex of the head (641k-point build: 5.4 s in one main-thread task before).
 *
 * @param rest Rest vertices, xyz in character space.
 * @param kinds Studio semantics; a vertex with neither skin nor eye bit is never a donor.
 * @returns The index `studioMouthDonors` takes.
 * @example
 * const index = mouthDonorIndex(rest, kinds);
 * const donors = studioMouthDonors(p, rest, kinds, 4, index);
 */
export function mouthDonorIndex(
  rest: ArrayLike<number>,
  kinds: ArrayLike<number>,
): MouthDonorIndex {
  const eligible: number[] = [];
  for (let v = 0; v < kinds.length; v++) if (kinds[v] & 3) eligible.push(v);
  return nearestVertices(rest, eligible, CELL_M);
}

/**
 * Studio face_splat.py bind_core: nearest twelve BEFORE opposite-lip rejection,
 * strongest four 1/(distance² + 1e-6) weights, normalized then faded over 8–20 mm.
 * The fade uses the nearest unfiltered candidate, as the studio does.
 *
 * @param point Rest centre in character space.
 * @param rest Rest vertices, xyz in character space.
 * @param kinds Studio semantics: 1 skin, 2 eye, +4 upper lip, +8 lower lip; 0 excluded.
 * @param side Point's side of the photometric seam: 4 upper, 8 lower, 0 outside the mouth region.
 * @param index The eligible vertices by cell (`mouthDonorIndex`, made from the same `rest` and `kinds`),
 *   so a point reads only the vertices around it instead of every vertex of the head: the same donors.
 * @returns Four vertex ids and four faded weights (zero for an unbound point).
 * @example
 * const { vertices, weights } = studioMouthDonors([0, 0, 0], rest, kinds, 4);
 * const dx = weights[0] * deltas[vertices[0] * 3];
 */
export function studioMouthDonors(
  point: ArrayLike<number>,
  rest: ArrayLike<number>,
  kinds: ArrayLike<number>,
  side: number,
  index?: MouthDonorIndex,
): { vertices: Uint32Array; weights: Float32Array } {
  const closest = new Uint32Array(CANDIDATES);
  const distances = new Float64Array(CANDIDATES).fill(Infinity);
  if (index) index.nearest(point, closest, distances, CUT);
  else
    for (let v = 0; v < kinds.length; v++) {
      if (!(kinds[v] & 3)) continue;
      take(
        v,
        (point[0] - rest[v * 3]) ** 2 +
          (point[1] - rest[v * 3 + 1]) ** 2 +
          (point[2] - rest[v * 3 + 2]) ** 2,
        closest,
        distances,
        CUT,
      );
    }
  const vertices = new Uint32Array(DONORS),
    weights = new Float32Array(DONORS);
  if (distances[0] >= NONE_M ** 2) return { vertices, weights };
  const type = kinds[closest[0]] & 3;
  const selected: number[] = [];
  for (let k = 0; k < CANDIDATES && selected.length < DONORS; k++) {
    const kind = kinds[closest[k]];
    if (
      !Number.isFinite(distances[k]) ||
      (kind & 3) !== type ||
      (side === 4 && kind & 8) ||
      (side === 8 && kind & 4)
    )
      continue;
    selected.push(k);
  }
  let sum = 0;
  for (const k of selected) sum += 1 / (distances[k] + 1e-6);
  const t = Math.max(0, Math.min(1, (Math.sqrt(distances[0]) - FULL_M) / (NONE_M - FULL_M)));
  const fade = 1 - t * t * (3 - 2 * t);
  for (let k = 0; k < selected.length; k++) {
    const candidate = selected[k];
    vertices[k] = closest[candidate];
    weights[k] = fade / ((distances[candidate] + 1e-6) * sum);
  }
  return { vertices, weights };
}

/**
 * Append an experiment-only lookup and donor table to the existing aux floats.
 * Table: point count, one relative donor offset per original point (0 = unchanged),
 * then four numeric vertex ids and four weights per nonplug neighbourhood row.
 * `frame` returns the original object, preserving every round-6 byte and offset.
 *
 * @param aux Round-6 rest head and band/cap/motion tables.
 * @param mode Expression contribution near the mouth; omitted means frame.
 * @param hidden Round-6 neighbourhood, unchanged by this function.
 * @param face Rest face points and bindings.
 * @param rest Rest head vertices.
 * @param skinKind Canonical studio semantics, when available.
 * @param interior Interior vertices to exclude for a noncanonical topology.
 * @returns Aux floats and the absolute table offset (0 in frame mode).
 * @example
 * const { data, at } = mouthMotionAux(aux, 'studio', hidden, face, rest, kinds, mesh.ids);
 * console.log(data.length, at);
 */
export function mouthMotionAux(
  aux: Float32Array,
  mode: 'frame' | 'studio' | undefined,
  hidden: MouthHidden | null,
  face: FaceSplats | null,
  rest: ArrayLike<number>,
  skinKind?: ArrayLike<number>,
  interior?: ArrayLike<number>,
): { data: Float32Array; at: number } {
  const steps = motionAuxSteps(aux, mode, hidden, face, rest, skinKind, interior);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/**
 * `mouthMotionAux` in slices, `pause` awaited between them, so the page keeps drawing while a large
 * build's mouth is bound. The same floats as `mouthMotionAux`.
 *
 * @param pause Awaited between slices (a build's `pause`).
 * @param aux Round-6 rest head and band/cap/motion tables.
 * @param mode Expression contribution near the mouth; omitted means frame.
 * @param hidden Round-6 neighbourhood, unchanged by this function.
 * @param face Rest face points and bindings.
 * @param rest Rest head vertices.
 * @param skinKind Canonical studio semantics, when available.
 * @param interior Interior vertices to exclude for a noncanonical topology.
 * @returns Aux floats and the absolute table offset, as `mouthMotionAux`.
 * @example
 * const { data, at } = await mouthMotionAuxSliced(pause, aux, 'studio', hidden, face, rest, kinds, mesh.ids);
 */
export async function mouthMotionAuxSliced(
  pause: () => Promise<void>,
  aux: Float32Array,
  mode: 'frame' | 'studio' | undefined,
  hidden: MouthHidden | null,
  face: FaceSplats | null,
  rest: ArrayLike<number>,
  skinKind?: ArrayLike<number>,
  interior?: ArrayLike<number>,
): Promise<{ data: Float32Array; at: number }> {
  const steps = motionAuxSteps(aux, mode, hidden, face, rest, skinKind, interior);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
    await pause();
  }
}

/** Rows bound between two slices of `motionAuxSteps`. */
const SLICE = 1024;

/** `mouthMotionAux`'s work, yielding every `SLICE` rows. */
function* motionAuxSteps(
  aux: Float32Array,
  mode: 'frame' | 'studio' | undefined,
  hidden: MouthHidden | null,
  face: FaceSplats | null,
  rest: ArrayLike<number>,
  skinKind?: ArrayLike<number>,
  interior?: ArrayLike<number>,
): Generator<void, { data: Float32Array; at: number }, void> {
  if (mode !== 'studio' || !hidden || !face) return { data: aux, at: 0 };
  const {
    sheet,
    at: lineAt,
    offset,
    lo,
    hi,
  } = mouthRestLine(hidden, face, rest, interior, skinKind);
  const kinds = skinKind ?? new Uint8Array(rest.length / 3).fill(1);
  if (!skinKind) {
    const fallback = kinds as Uint8Array;
    if (interior) for (let i = 0; i < interior.length; i++) fallback[interior[i]] = 0;
    for (const v of hidden.upper) if (fallback[v]) fallback[v] |= 4;
    for (const v of hidden.lower) if (fallback[v]) fallback[v] |= 8;
  }
  const count = hidden.kind.reduce((n, kind) => n + Number(kind !== 1), 0);
  const index = mouthDonorIndex(rest, kinds);
  yield;
  const data = new Float32Array(aux.length + 1 + face.count + count * 8);
  data.set(aux);
  const at = aux.length;
  data[at] = face.count;
  let next = 1 + face.count;
  const p: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < hidden.count; i++) {
    if (i % SLICE === SLICE - 1) yield;
    const row = hidden.row[i];
    // Plugs retain their existing fill motion; non-face rows retain body skinning only.
    if (hidden.kind[i] === 1 || face.bindings[row * 28 + 11] <= 0) continue;
    face.position(row, p);
    const across = p[0] * sheet.across[0] + p[1] * sheet.across[1] + p[2] * sheet.across[2];
    const height = p[0] * sheet.up[0] + p[1] * sheet.up[1] + p[2] * sheet.up[2];
    const rel = height - lineAt(across, 1);
    const depth = p[0] * sheet.forward[0] + p[1] * sheet.forward[1] + p[2] * sheet.forward[2];
    // face_splat.py:196-210: only spatial mouth points exclude the opposite lip.
    // Round-6 neighbourhood membership also includes triangles touching the lip region.
    const mouth =
      across > lo - 0.004 &&
      across < hi + 0.004 &&
      depth > lineAt(across, 2) - 0.02 &&
      Math.abs(rel) < 0.03;
    const side = mouth ? (rel - offset > 0 ? 4 : 8) : 0;
    const { vertices, weights } = studioMouthDonors(p, rest, kinds, side, index);
    data[at + 1 + row] = next;
    data.set(vertices, at + next);
    data.set(weights, at + next + 4);
    next += 8;
  }
  return { data, at };
}
