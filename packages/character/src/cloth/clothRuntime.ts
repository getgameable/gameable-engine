/**
 * Cloth on a character: the package's `cloth/` folder read and checked, the cloth sim (`clothSim.ts`: the body
 * from the rig's skin matrices, the garments dressed and bound the cloth runtime's way, the solver in its order) run
 * on its own thread (`clothWorker.ts`) or in place, and the points placed on the cloth by the engine's own pass
 * (`clothPass.ts`). The cloth runtime's code is under `vendor/`, as is.
 *
 * What the runtime holds of the package (the packer's engine_cloth.py): `cloth.json`, per piece its garment mesh,
 * its refit points (the anchors), the engine rows for them (`<piece>.ply` + `.bind.bin`, bound to the root: the
 * deformation writes their colour and harmonics, the pass their place), the cloth's body (`body_under.glb`), the
 * fill as engine rows (skinned by the deformation like any row), and the character's rows the garment replaces
 * (drawn at opacity 0 while the cloth is on).
 */
import type { Matrix4, Object3D, SkinnedMesh } from 'three/webgpu';

import { type ClothPass, type ClothSinkBuffers, createClothPass } from './clothPass.js';
import {
  type BodyMeshData,
  bodyMeshData,
  type ClothSim,
  type ClothSimInit,
  createClothSim,
  parseGarmentDoc,
} from './clothSim.js';
import type { ClothWorkerAnswer, ClothWorkerRequest } from './clothWorker.js';
import {
  parseRegisteredGaussians,
  type RegisteredGaussians,
} from './vendor/gaussians/gaussianLayer';
import type { SolverParams } from './vendor/sim/types';

export { parseGarmentDoc } from './clothSim.js';

/** The record layouts the hidden rows are marked in (runtime.ts, hair/hairRuntime.ts). */
const RECORD_STRIDE = 44;
const RECORD_OPACITY = 15;
const SPLIT_FLOATS = 36;
const SPLIT_OPACITY = 15;
/** A check row's rest centre must match the package's within this (the hair's rule too). */
const REST_TOLERANCE_M = 1e-4;
/** How long the thread may take to dress the garments before the sim is made in place instead. */
const WORKER_READY_MS = 30_000;

/** The manifest, as the packer writes it. */
export interface ClothManifest {
  format: string;
  version: number;
  splatCount: number;
  body: string;
  pieces: {
    name: string;
    garment: string;
    anchors: string;
    ply: string;
    bind: string;
    count: number;
    triangles: number;
    vertices: number;
    garmentType?: string;
    kind?: string;
    description?: string;
    hiddenRows?: number;
  }[];
  fill: { ply: string; bind: string; count: number } | null;
  hidden: { file: string; count: number };
  /** 16 rows and their rest centres; a file may hold fewer, or short rows (a mismatch). */
  check: number[][];
}

/** One piece's files, parsed. */
export interface ClothPieceData {
  readonly name: string;
  /** The garment file (format `garmentTesting-garment`). */
  readonly garment: Record<string, unknown>;
  /** The refit points. */
  readonly anchors: RegisteredGaussians;
  /** The engine rows for them: a ply and a binding of `anchors.count` rows. */
  readonly ply: Uint8Array;
  readonly bind: Uint8Array;
  readonly count: number;
}

/** The package's cloth, parsed. */
export interface ClothData {
  readonly manifest: ClothManifest;
  readonly pieces: readonly ClothPieceData[];
  /** The under-clothes body (glb). */
  readonly body: Uint8Array;
  /** The fill as engine rows, or null. */
  readonly fill: { ply: Uint8Array; bind: Uint8Array; count: number } | null;
  /** The character's rows the garments replace, ascending. */
  readonly hidden: Uint32Array;
}

/** A file's bytes as their own ArrayBuffer (a bundle's view may sit inside a larger one). */
function copyOf(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

type ClothSizingManifest = {
  format?: unknown;
  pieces?: ({ count?: unknown } | null)[];
  fill?: { count?: unknown } | null;
};

/** A count of whole rows safe to use in sizing arithmetic. */
function isRowCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/**
 * The package's cloth files as data: the manifest, each piece's garment and points, the body, the fill, the hidden
 * rows. Null when the manifest is not the packer's or names a file that is not there.
 *
 * @param manifest `cloth/cloth.json`.
 * @param files The files it names, by name.
 * @returns The data, or null.
 */
export function parseClothFiles(
  manifest: Uint8Array,
  files: ReadonlyMap<string, Uint8Array>,
): ClothData | null {
  try {
    return parseClothFilesOrThrow(manifest, files);
  } catch {
    // (a malformed manifest or file is refused, never thrown: the character draws as before)
    return null;
  }
}

function parseClothFilesOrThrow(
  manifest: Uint8Array,
  files: ReadonlyMap<string, Uint8Array>,
): ClothData | null {
  const doc = JSON.parse(new TextDecoder().decode(manifest)) as ClothManifest;
  if (doc.format !== 'aosrig-cloth' || !Array.isArray(doc.pieces) || doc.pieces.length === 0)
    return null;
  if (!Array.isArray(doc.check) || typeof doc.hidden.file !== 'string') return null;
  if (clothRowCountOf(doc) === null) return null;
  const body = files.get(doc.body);
  const hiddenBytes = files.get(doc.hidden.file);
  if (!body || !hiddenBytes || hiddenBytes.byteLength % 4 !== 0) return null;
  const pieces: ClothPieceData[] = [];
  for (const p of doc.pieces) {
    const garmentBytes = files.get(p.garment);
    const anchorBytes = files.get(p.anchors);
    const ply = files.get(p.ply);
    const bind = files.get(p.bind);
    if (!garmentBytes || !anchorBytes || !ply || !bind) return null;
    const parsed: unknown = JSON.parse(new TextDecoder().decode(garmentBytes));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const garment = parsed as Record<string, unknown>;
    const anchors = parseRegisteredGaussians(copyOf(anchorBytes));
    if (anchors.count !== p.count) return null;
    pieces.push({ name: p.name, garment, anchors, ply, bind, count: anchors.count });
  }
  let fill: ClothData['fill'] = null;
  if (doc.fill) {
    const ply = files.get(doc.fill.ply);
    const bind = files.get(doc.fill.bind);
    if (!ply || !bind) return null;
    fill = { ply, bind, count: doc.fill.count };
  }
  const hidden = new Uint32Array(copyOf(hiddenBytes));
  for (let i = 1; i < hidden.length; i++) if ((hidden[i] ?? 0) <= (hidden[i - 1] ?? 0)) return null;
  return { manifest: doc, pieces, body, fill, hidden };
}

/**
 * The rule that the cloth files belong to this splat: the manifest's row count, every hidden row inside it, the 16
 * check rows' rest centres within 0.1 mm.
 *
 * @param data The cloth.
 * @param count The splat's row count.
 * @param restCentre A row's rest centre in the character's frame, or null past the end.
 * @returns Why the files do not fit, or null when they do.
 */
export function clothRestMismatch(
  data: ClothData,
  count: number,
  restCentre: (row: number) => readonly [number, number, number] | null,
): string | null {
  if (data.manifest.splatCount !== count)
    return `cloth.json is for ${String(data.manifest.splatCount)} rows, the splat has ${String(count)}`;
  const last = data.hidden.length > 0 ? data.hidden[data.hidden.length - 1] : -1;
  if (last >= count) return `a hidden row ${String(last)} is past the splat's ${String(count)}`;
  for (const row of data.manifest.check) {
    if (!Array.isArray(row) || row.length < 4) return 'a check row is short or malformed';
    const [g, x, y, z] = row;
    if (!isRowCount(g) || g >= count) return `check row ${String(g)} is not in the splat`;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
      return `check row ${String(g)} has an invalid rest centre`;
    const c = restCentre(g);
    if (!c) return `check row ${String(g)} is not in the splat`;
    if (!c.every(Number.isFinite)) return `splat row ${String(g)} has an invalid rest centre`;
    if (Math.hypot(c[0] - x, c[1] - y, c[2] - z) > REST_TOLERANCE_M)
      return `row ${String(g)} moved since the cloth was made: run the cloth step again`;
  }
  return null;
}

/**
 * How many rows a package's cloth adds to its splat (the fill's and every piece's points), from the manifest
 * alone: what a host adds to the sink's capacity before the character is built.
 *
 * @param manifest `cloth/cloth.json`.
 * @returns The rows, 0 for a manifest that does not parse.
 */
export function clothRowCount(manifest: Uint8Array): number {
  try {
    const doc = JSON.parse(new TextDecoder().decode(manifest)) as ClothSizingManifest | null;
    return clothRowCountOf(doc) ?? 0;
  } catch {
    return 0;
  }
}

/** Row total shared by capacity sizing and runtime parsing. */
function clothRowCountOf(doc: ClothSizingManifest | null): number | null {
  if (doc?.format !== 'aosrig-cloth' || !Array.isArray(doc.pieces)) return null;
  const fillCount = doc.fill == null ? 0 : doc.fill.count;
  if (!isRowCount(fillCount)) return null;
  let rows = fillCount;
  for (const piece of doc.pieces) {
    if (!isRowCount(piece?.count)) return null;
    rows += piece.count;
  }
  return isRowCount(rows) ? rows : null;
}

/** The first index of `rows` (ascending) that is >= row. */
function lowerBound(rows: Uint32Array, row: number): number {
  let lo = 0;
  let hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((rows[mid] ?? 0) < row) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The hidden rows in a packed chunk drawn at opacity 0 (the character's rows the garment replaces; never deleted).
 *
 * @param records The chunk's records (44 floats a row).
 * @param start The chunk's first row of the character.
 * @param count Its rows.
 * @param hidden The hidden rows, ascending.
 * @returns How many were hidden.
 */
export function clothHiddenLanes(
  records: Float32Array,
  start: number,
  count: number,
  hidden: Uint32Array,
): number {
  let n = 0;
  for (let i = lowerBound(hidden, start); i < hidden.length; i++) {
    const row = hidden[i] ?? 0;
    if (row >= start + count) break;
    records[(row - start) * RECORD_STRIDE + RECORD_OPACITY] = 0;
    n++;
  }
  return n;
}

/**
 * The same on the split layout (36 floats a row, written at `local`).
 *
 * @param floats The chunk's float lanes.
 * @param local The chunk's first slot.
 * @param from The character row at that slot.
 * @param count The rows.
 * @param hidden The hidden rows, ascending.
 * @returns How many were hidden.
 */
export function clothHiddenSplit(
  floats: Float32Array,
  local: number,
  from: number,
  count: number,
  hidden: Uint32Array,
): number {
  let n = 0;
  for (let i = lowerBound(hidden, from); i < hidden.length; i++) {
    const row = hidden[i] ?? 0;
    if (row >= from + count) break;
    floats[(local + row - from) * SPLIT_FLOATS + SPLIT_OPACITY] = 0;
    n++;
  }
  return n;
}

// ---------------------------------------------------------------- the runtime
/** What a host reads of the cloth. */
export interface AosrigClothState {
  /** The pieces by name. */
  readonly pieces: readonly string[];
  /** The garments' vertices, all pieces. */
  readonly vertices: number;
  /** Their triangles. */
  readonly triangles: number;
  /** The refit points riding them. */
  readonly points: number;
  /** The fill's rows under the clothes. */
  readonly fill: number;
  /** The character's own rows drawn at opacity 0 while the cloth is on. */
  readonly hidden: number;
  /** The solver's and body's milliseconds on the last step (on its thread, or in place). */
  readonly ms: number;
  /** Where that went: the body re-posed and its normals, the grid rebuilt, the solver. */
  readonly parts: { body: number; grid: number; solver: number };
  /**
   * How stretched the cloth is now (the solver's own measure, on the latest positions, computed only when asked):
   * each edge's length over its rest, the median, the 95th and 99th percentiles, the longest, and the share of
   * edges past 110 %; a cloth that tears reads p99 well past 1.5.
   */
  stretch(): { p50: number; p95: number; p99: number; max: number; over110: number };
  /** The page's own milliseconds a frame for the cloth (the pass, the messages). */
  readonly pageMs: number;
  /** Whether the solver runs on its own thread. */
  readonly threaded: boolean;
  /** Frames stepped. */
  readonly frames: number;
  /** The garments back at their dressed rest (after a teleport). */
  reset(): void;
  /** The solver's own settings. */
  setParams(params: Partial<SolverParams>): void;
}

/** The runtime the splat object owns. */
export interface ClothRuntime extends AosrigClothState {
  /**
   * One frame: the body posed from the rig's skin matrices, the solver stepped (asked of the thread, or in place),
   * the points placed on the card from the latest positions.
   *
   * @param dt Seconds since the last frame.
   * @param matrices The skin matrices (16 a joint, bind to posed, the rig frame).
   * @param place The rig-to-sink transform where the sink is shared, else null.
   */
  update(dt: number, matrices: Float32Array, place: Matrix4 | null): void;
  dispose(): void;
}

/** The skinned mesh of a loaded glb scene (the largest). */
function skinnedMeshOf(scene: Object3D): SkinnedMesh | null {
  let best: SkinnedMesh | null = null;
  scene.traverse((o) => {
    const sk = o as SkinnedMesh;
    if (
      (sk as { isSkinnedMesh?: boolean }).isSkinnedMesh === true &&
      (!best || sk.geometry.attributes.position.count > best.geometry.attributes.position.count)
    )
      best = sk;
  });
  return best;
}

/** Where the solver steps: the thread, or the sim in place. */
interface Stepper {
  readonly threaded: boolean;
  readonly note: string;
  /** Per piece the latest positions (the rig frame). */
  readonly positions: Float32Array[];
  /** The solver's milliseconds on the last step. */
  ms: number;
  parts: { body: number; grid: number; solver: number };
  /** Ask for a step; false when one is still running on the thread (the frame's time is kept for the next). */
  step(dt: number, matrices: Float32Array): boolean;
  reset(): void;
  setParams(patch: Partial<SolverParams>): void;
  dispose(): void;
}

/** The sim in place. */
function inPlace(sim: ClothSim): Stepper {
  const stepper: Stepper = {
    threaded: false,
    note: sim.note,
    positions: sim.pieces.map((p) => p.positions),
    ms: 0,
    parts: { body: 0, grid: 0, solver: 0 },
    step(dt, matrices) {
      stepper.ms = sim.step(dt, matrices);
      stepper.parts = { ...sim.parts };
      return true;
    },
    reset: () => {
      sim.reset();
    },
    setParams: (patch) => {
      sim.setParams(patch);
    },
    dispose: () => {
      sim.dispose();
    },
  };
  return stepper;
}

/**
 * The sim on its own thread: made there from the arrays, ready once the garments are dressed; each step is one
 * message there and one back (the positions handed over, not copied).
 *
 * @param init The sim's arrays.
 * @param makeWorker The thread.
 * @returns The stepper, or null when the thread could not be started or did not answer in time.
 */
async function onThread(init: ClothSimInit, makeWorker: () => Worker): Promise<Stepper | null> {
  let worker: Worker;
  try {
    worker = makeWorker();
  } catch {
    return null;
  }
  const ready = await new Promise<Extract<ClothWorkerAnswer, { type: 'ready' }> | null>(
    (resolve) => {
      const timer = setTimeout(() => {
        resolve(null);
      }, WORKER_READY_MS);
      worker.onmessage = (event: MessageEvent<ClothWorkerAnswer>) => {
        if (event.data.type === 'ready') {
          clearTimeout(timer);
          resolve(event.data);
        } else if (event.data.type === 'error') {
          clearTimeout(timer);
          console.warn('aosrig-splat: the cloth thread:', event.data.message);
          resolve(null);
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        clearTimeout(timer);
        resolve(null);
      };
      const message: ClothWorkerRequest = { type: 'init', init };
      try {
        worker.postMessage(message);
      } catch {
        clearTimeout(timer);
        resolve(null);
      }
    },
  );
  if (!ready) {
    worker.terminate();
    return null;
  }
  const positions = ready.pieces.map((p) => p.positions);
  let inFlight = false;
  const stepper: Stepper = {
    threaded: true,
    note: ready.note,
    positions,
    ms: 0,
    parts: { body: 0, grid: 0, solver: 0 },
    step(dt, matrices) {
      if (inFlight) return false;
      inFlight = true;
      const message: ClothWorkerRequest = { type: 'step', dt, matrices: matrices.slice() };
      worker.postMessage(message, [message.matrices.buffer]);
      return true;
    },
    reset: () => {
      const message: ClothWorkerRequest = { type: 'reset' };
      worker.postMessage(message);
    },
    setParams: (patch) => {
      const message: ClothWorkerRequest = { type: 'params', patch };
      worker.postMessage(message);
    },
    dispose: () => {
      worker.terminate();
    },
  };
  worker.onmessage = (event: MessageEvent<ClothWorkerAnswer>) => {
    const m = event.data;
    if (m.type === 'positions') {
      inFlight = false;
      m.positions.forEach((p, i) => {
        positions[i] = p;
      });
      stepper.ms = m.ms;
      stepper.parts = m.parts;
    } else if (m.type === 'error') {
      inFlight = false;
      console.warn('aosrig-splat: the cloth thread:', m.message);
    }
  };
  return stepper;
}

/**
 * The cloth runtime: the body from the package's glb, the garments dressed and bound the cloth runtime's way on
 * their own thread (or in place where a page has none), a pass per piece writing the sink rows after `firstRow`.
 *
 * @param data The package's cloth.
 * @param options What it needs of the character.
 * @param options.device The WebGPU device.
 * @param options.sink The sink's rows.
 * @param options.firstRow The first sink row of the first piece's points (the pieces follow in manifest order).
 * @param options.jointNames The package's joints, in order.
 * @param options.loadGltf A glb's scene from its bytes (three's GLTFLoader by default).
 * @param options.params The solver's settings over its defaults.
 * @param options.worker The thread: false for the sim in place, a function for a thread of the host's own.
 * @returns The runtime, and what the load found (for the console).
 */
export async function createClothRuntime(
  data: ClothData,
  options: {
    device: GPUDevice;
    sink: ClothSinkBuffers;
    firstRow: number;
    jointNames: readonly string[];
    loadGltf?: (bytes: Uint8Array) => Promise<Object3D>;
    params?: Partial<SolverParams>;
    worker?: boolean | (() => Worker);
  },
): Promise<{ runtime: ClothRuntime; note: string }> {
  const loadGltf =
    options.loadGltf ??
    (async (bytes: Uint8Array): Promise<Object3D> => {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const gltf = await new GLTFLoader().parseAsync(copyOf(bytes), '');
      return gltf.scene;
    });
  const scene = await loadGltf(data.body);
  const mesh = skinnedMeshOf(scene);
  if (!mesh) throw new Error('cloth: her body file has no skinned mesh');
  const body: BodyMeshData = bodyMeshData(mesh);
  const init: ClothSimInit = {
    body,
    jointNames: [...options.jointNames],
    pieces: data.pieces.map((p) => ({ name: p.name, doc: p.garment })),
    ...(options.params ? { params: options.params } : {}),
  };
  let stepper: Stepper | null = null;
  if (options.worker !== false && typeof Worker !== 'undefined') {
    const makeWorker =
      typeof options.worker === 'function'
        ? options.worker
        : (): Worker =>
            new Worker(new URL('./clothWorker.js', import.meta.url), {
              type: 'module',
              name: 'gameable-cloth',
            });
    stepper = await onThread(init, makeWorker);
  }
  stepper ??= inPlace(createClothSim(init));
  // the passes: the garment's triangles from the file (the same on either thread), the rest placement once
  const passes: ClothPass[] = [];
  const rests: Float32Array[] = [];
  const edgesOf: { edges: Uint32Array; rest: Float32Array }[] = [];
  const loaded = (i: number): Float32Array => rests[i] ?? new Float32Array(0);
  let row = options.firstRow;
  try {
    for (const [i, pd] of data.pieces.entries()) {
      const parsed = parseGarmentDoc(pd.garment);
      options.device.pushErrorScope('validation');
      let validation: GPUError | null;
      try {
        const pass = createClothPass(
          options.device,
          {
            anchors: pd.anchors,
            indices: parsed.geometry.indices,
            vertexCount: parsed.geometry.positions.length / 3,
          },
          options.sink,
          row,
        );
        passes.push(pass);
        pass.update(stepper.positions[i] ?? parsed.geometry.positions, true, null);
      } finally {
        validation = await options.device.popErrorScope();
      }
      if (validation) throw new Error(`cloth: ${validation.message}`);
      rests.push(parsed.geometry.positions);
      edgesOf.push({ edges: parsed.geometry.edges, rest: parsed.geometry.edgeRest });
      row += pd.count;
    }
  } catch (error) {
    for (const pass of passes) pass.dispose();
    stepper.dispose();
    throw error;
  }
  const live = stepper;
  let frames = 0;
  let pageMs = 0;
  let owed = 0;
  let disposed = false;
  const runtime: ClothRuntime = {
    pieces: data.pieces.map((p) => p.name),
    vertices: live.positions.reduce((n, p) => n + p.length / 3, 0),
    triangles: passes.reduce((n, p) => n + p.triangles, 0),
    points: passes.reduce((n, p) => n + p.points, 0),
    fill: data.fill?.count ?? 0,
    hidden: data.hidden.length,
    threaded: live.threaded,
    get ms() {
      return live.ms;
    },
    get parts() {
      return live.parts;
    },
    get pageMs() {
      return pageMs;
    },
    stretch() {
      // the vendored ClothSolver.stretchStats, over every piece's edges at the latest positions
      const ratios: number[] = [];
      let over = 0;
      edgesOf.forEach((e, i) => {
        const pos = live.positions[i] ?? new Float32Array(0);
        for (let k = 0; k < e.rest.length; k++) {
          const a3 = (e.edges[k * 2] ?? 0) * 3;
          const b3 = (e.edges[k * 2 + 1] ?? 0) * 3;
          const dx = (pos[a3] ?? 0) - (pos[b3] ?? 0);
          const dy = (pos[a3 + 1] ?? 0) - (pos[b3 + 1] ?? 0);
          const dz = (pos[a3 + 2] ?? 0) - (pos[b3 + 2] ?? 0);
          const r = Math.sqrt(dx * dx + dy * dy + dz * dz) / Math.max(e.rest[k] ?? 0, 1e-9);
          ratios.push(r);
          if (r > 1.1) over++;
        }
      });
      ratios.sort((a, b) => a - b);
      const n = ratios.length;
      const q = (p: number): number => ratios[Math.min(n - 1, Math.floor(p * n))] ?? 0;
      return {
        p50: q(0.5),
        p95: q(0.95),
        p99: q(0.99),
        max: ratios[n - 1] ?? 0,
        over110: over / Math.max(n, 1),
      };
    },
    get frames() {
      return frames;
    },
    update(dt, matrices, place) {
      if (disposed) return;
      const t0 = performance.now();
      // an odd frame time (NaN, negative, infinite) reaches no sim
      owed += Number.isFinite(dt) && dt > 0 ? dt : 0;
      if (live.step(owed, matrices)) owed = 0;
      passes.forEach((pass, i) => {
        pass.update(live.positions[i] ?? loaded(i), false, place);
      });
      frames++;
      pageMs = performance.now() - t0;
    },
    reset() {
      if (disposed) return;
      live.reset();
      passes.forEach((pass, i) => {
        pass.update(live.positions[i] ?? loaded(i), true, null);
      });
    },
    setParams(patch) {
      if (disposed) return;
      live.setParams(patch);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const pass of passes) pass.dispose();
      live.dispose();
      passes.length = 0;
      rests.length = 0;
      live.positions.length = 0;
    },
  };
  return { runtime, note: `${live.threaded ? 'on its thread' : 'in place'}; ${live.note}` };
}
