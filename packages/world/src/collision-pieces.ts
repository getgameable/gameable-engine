/**
 * A world's collision loaded by piece.
 *
 * The physics has only so much memory (the library's build holds 128 MB and cannot grow), a
 * mesh needs eight to ten times its kept size for the moment it is built, and building is on
 * the page's own thread at about 2.5 ms a thousand triangles. So the collision of a world
 * made of several places is never one mesh, nor a mesh a place: it is cut into square tiles of
 * the world's frame, each tile into pieces under a cap of triangles, and a piece is added to
 * the physics as something that moves comes near, and taken out again behind it.
 *
 * - What counts as moving: every thing that drives (a player's or not, at rest or not), every
 *   character, and every other body the physics has awake. A thing at rest is asleep: it stays
 *   where it is when the ground under it goes, and the ground is back before anything can
 *   reach it, since whatever could reach it is itself moving.
 * - Where: round each of them and along where it is heading, a second and a half ahead. A tile
 *   is a column: whatever is above or below in that square comes with it.
 * - In what order: by how soon something can reach the tile, what is near the view first.
 * - How fast: a share of each frame, not a count ({@link CollisionPieces.build}).
 * - When the ground is not in yet: the body is held asleep where it is, with the speed it had,
 *   and let go with that speed when its ground is in. It never falls through.
 *
 * The pieces come from one file cut here ({@link cutCollision}, off the page's thread where
 * the browser allows) or from the package's own tile files, already cut
 * ({@link readCollisionFile}), fetched when first wanted and let go of once built.
 */
import { gameUrl } from '@gameable/assets';
import type { CharacterStepMotion } from '@gameable/physics-jolt';

import { CHARACTER_COLLISION_MARGIN, intersectsCharacterStep } from './collision-motion.js';

/** What {@link cutCollision} gives: pieces by tile. */
export interface CutCollision {
  /** The tiles' places, two a tile: how many `size` along x and along z. */
  readonly tiles: Int32Array;
  /** Each tile's pieces. */
  readonly pieces: {
    positions: Float32Array;
    indices: Uint32Array;
    minY: number;
    maxY: number;
  }[][];
}

/**
 * Cut triangles into square tiles by where each triangle's middle lies, and each tile into
 * pieces of at most `cap` triangles (a tile with more is halved along its longer side until
 * every piece is under the cap). Points that are the same point are joined inside a piece.
 *
 * Self-contained on purpose: its own text is what runs off the page's thread.
 *
 * @param positions Metres, three a point.
 * @param indices Three a triangle.
 * @param size A tile's side, metres.
 * @param cap The most triangles in a piece.
 * @returns The pieces by tile.
 *
 * @example
 * ```ts
 * import { cutCollision } from './collision-pieces.js';
 *
 * const cut = cutCollision(positions, indices, 16, 1500);
 * console.log(cut.pieces.length, 'tiles');
 * ```
 */
export function cutCollision(
  positions: Float32Array,
  indices: Uint32Array,
  size: number,
  cap: number,
): CutCollision {
  const count = Math.floor(indices.length / 3);
  const cx = new Float32Array(count);
  const cz = new Float32Array(count);
  const groups = new Map<number, number[]>();
  for (let t = 0; t < count; t += 1) {
    const a = indices[t * 3] * 3;
    const b = indices[t * 3 + 1] * 3;
    const c = indices[t * 3 + 2] * 3;
    cx[t] = (positions[a] + positions[b] + positions[c]) / 3;
    cz[t] = (positions[a + 2] + positions[b + 2] + positions[c + 2]) / 3;
    const key = (Math.floor(cx[t] / size) + 32768) * 65536 + (Math.floor(cz[t] / size) + 32768);
    let list = groups.get(key);
    if (list === undefined) groups.set(key, (list = []));
    list.push(t);
  }
  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length);
  // One piece: the triangles' own points, each kept once.
  const piece = (
    list: number[],
  ): { positions: Float32Array; indices: Uint32Array; minY: number; maxY: number } => {
    let room = 16;
    while (room < list.length * 6) room *= 2;
    const table = new Int32Array(room).fill(-1);
    const from: number[] = [];
    const out = new Uint32Array(list.length * 3);
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < list.length; k += 1) {
      for (let corner = 0; corner < 3; corner += 1) {
        const p = indices[list[k] * 3 + corner] * 3;
        let h =
          (Math.imul(bits[p], 73856093) ^
            Math.imul(bits[p + 1], 19349663) ^
            Math.imul(bits[p + 2], 83492791)) &
          (room - 1);
        let at = table[h];
        while (at >= 0) {
          const q = from[at];
          if (bits[q] === bits[p] && bits[q + 1] === bits[p + 1] && bits[q + 2] === bits[p + 2])
            break;
          h = (h + 1) & (room - 1);
          at = table[h];
        }
        if (at < 0) {
          at = from.length;
          table[h] = at;
          from.push(p);
          const y = positions[p + 1];
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        out[k * 3 + corner] = at;
      }
    }
    const points = new Float32Array(from.length * 3);
    for (let i = 0; i < from.length; i += 1) {
      points[i * 3] = positions[from[i]];
      points[i * 3 + 1] = positions[from[i] + 1];
      points[i * 3 + 2] = positions[from[i] + 2];
    }
    return { positions: points, indices: out, minY, maxY };
  };
  const tiles: number[] = [];
  const pieces: { positions: Float32Array; indices: Uint32Array; minY: number; maxY: number }[][] =
    [];
  for (const [key, all] of groups) {
    const made: { positions: Float32Array; indices: Uint32Array; minY: number; maxY: number }[] =
      [];
    const stack: number[][] = [all];
    while (stack.length > 0) {
      const list = stack.pop() as number[];
      if (list.length <= cap) {
        made.push(piece(list));
        continue;
      }
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (const t of list) {
        if (cx[t] < x0) x0 = cx[t];
        if (cx[t] > x1) x1 = cx[t];
        if (cz[t] < z0) z0 = cz[t];
        if (cz[t] > z1) z1 = cz[t];
      }
      const along = x1 - x0 >= z1 - z0 ? cx : cz;
      list.sort((a, b) => along[a] - along[b]);
      const half = list.length >> 1;
      stack.push(list.slice(0, half), list.slice(half));
    }
    tiles.push(Math.floor(key / 65536) - 32768, (key % 65536) - 32768);
    pieces.push(made);
  }
  return { tiles: Int32Array.from(tiles), pieces };
}

/**
 * Read a collision file: a plain binary glTF (`.glb`) whose meshes carry their points as
 * 32-bit floats and their triangles as 16- or 32-bit numbers, uncompressed, each node moved at
 * most by a shift and a scale. That is how the maker writes them.
 *
 * Self-contained on purpose, as {@link cutCollision} is.
 *
 * @param file The file's bytes.
 * @returns Each mesh's points and triangles, or null when the file is not that plain.
 *
 * @example
 * ```ts
 * import { readCollisionFile } from './collision-pieces.js';
 *
 * const meshes = readCollisionFile(await (await fetch(url)).arrayBuffer());
 * ```
 */
export function readCollisionFile(
  file: ArrayBuffer,
): { positions: Float32Array; indices: Uint32Array }[] | null {
  const view = new DataView(file);
  if (file.byteLength < 28 || view.getUint32(0, true) !== 0x46546c67) return null;
  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== 0x4e4f534a) return null;
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, jsonLength))) as {
    extensionsRequired?: string[];
    nodes?: {
      mesh?: number;
      translation?: number[];
      scale?: number[];
      rotation?: number[];
      matrix?: number[];
    }[];
    meshes?: {
      primitives: { attributes: { POSITION?: number }; indices?: number; mode?: number }[];
    }[];
    accessors?: {
      bufferView?: number;
      byteOffset?: number;
      componentType: number;
      count: number;
      type: string;
    }[];
    bufferViews?: { byteOffset?: number; byteStride?: number }[];
  };
  if ((doc.extensionsRequired ?? []).length > 0) return null;
  const start = 20 + jsonLength + 8;
  const read = (at: number, float: boolean): Float32Array | Uint32Array | null => {
    const acc = doc.accessors?.[at];
    const bv = acc?.bufferView === undefined ? undefined : doc.bufferViews?.[acc.bufferView];
    if (acc === undefined || bv === undefined) return null;
    const per = float ? 3 : 1;
    const bytes = float ? 4 : acc.componentType === 5125 ? 4 : acc.componentType === 5123 ? 2 : 0;
    if (bytes === 0 || (float && (acc.componentType !== 5126 || acc.type !== 'VEC3'))) return null;
    const stride = bv.byteStride ?? bytes * per;
    const offset = start + (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = float ? new Float32Array(acc.count * per) : new Uint32Array(acc.count);
    for (let i = 0; i < acc.count; i += 1) {
      for (let k = 0; k < per; k += 1) {
        const o = offset + i * stride + k * bytes;
        out[i * per + k] = float
          ? view.getFloat32(o, true)
          : bytes === 4
            ? view.getUint32(o, true)
            : view.getUint16(o, true);
      }
    }
    return out;
  };
  const meshes: { positions: Float32Array; indices: Uint32Array }[] = [];
  for (const node of doc.nodes ?? []) {
    if (node.mesh === undefined) continue;
    if (node.rotation !== undefined || node.matrix !== undefined) return null;
    for (const prim of doc.meshes?.[node.mesh]?.primitives ?? []) {
      if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) return null;
      const positions = read(prim.attributes.POSITION, true) as Float32Array | null;
      if (positions === null) return null;
      let indices: Uint32Array | null;
      if (prim.indices === undefined) {
        indices = new Uint32Array(positions.length / 3);
        for (let i = 0; i < indices.length; i += 1) indices[i] = i;
      } else indices = read(prim.indices, false) as Uint32Array | null;
      if (indices === null) return null;
      const s = node.scale ?? [1, 1, 1];
      const t = node.translation ?? [0, 0, 0];
      if (s[0] !== 1 || s[1] !== 1 || s[2] !== 1 || t[0] !== 0 || t[1] !== 0 || t[2] !== 0) {
        for (let i = 0; i < positions.length; i += 3) {
          positions[i] = positions[i] * s[0] + t[0];
          positions[i + 1] = positions[i + 1] * s[1] + t[1];
          positions[i + 2] = positions[i + 2] * s[2] + t[2];
        }
      }
      meshes.push({ positions, indices });
    }
  }
  return meshes;
}

/** What {@link fetchCollision} is asked: a file, and how to cut it. */
export interface CollisionRequest {
  /** Where the file is. */
  readonly url: string;
  /** A tile's side, metres. */
  readonly size: number;
  /** The most triangles in a piece. */
  readonly cap: number;
}

/** The text of the work done off the page's thread: fetch a file, read it, cut it. */
const WORKER_SOURCE = `var __name = function (f) { return f; };
var cut = ${cutCollision.toString()};
var read = ${readCollisionFile.toString()};
onmessage = function (e) {
  var q = e.data;
  fetch(q.url).then(function (r) { if (!r.ok) throw new Error('status ' + r.status); return r.arrayBuffer(); }).then(function (file) {
    var meshes = read(file);
    if (meshes === null) { postMessage({ n: q.n, plain: false, bytes: file.byteLength }); return; }
    var tiles = [], pieces = [], move = [];
    for (var m = 0; m < meshes.length; m += 1) {
      var got = cut(meshes[m].positions, meshes[m].indices, q.size, q.cap);
      for (var k = 0; k < got.pieces.length; k += 1) {
        tiles.push(got.tiles[k * 2], got.tiles[k * 2 + 1]);
        pieces.push(got.pieces[k]);
        for (var p = 0; p < got.pieces[k].length; p += 1) move.push(got.pieces[k][p].positions.buffer, got.pieces[k][p].indices.buffer);
      }
    }
    postMessage({ n: q.n, plain: true, bytes: file.byteLength, tiles: tiles, pieces: pieces }, move);
  }).catch(function (error) { postMessage({ n: q.n, error: String(error) }); });
};`;

/** A cut file as it comes back: pieces by tile (a tile may come up more than once). */
export interface FetchedCollision {
  /** The file's size, bytes. */
  readonly bytes: number;
  readonly tiles: number[];
  readonly pieces: {
    positions: Float32Array;
    indices: Uint32Array;
    minY: number;
    maxY: number;
  }[][];
}

let worker: Worker | null | undefined;
let asked = 0;
const waiting = new Map<
  number,
  { resolve: (got: FetchedCollision | null) => void; reject: (error: Error) => void }
>();

/**
 * Fetch a collision file, read it and cut it, off the page's thread where the browser allows
 * (on it otherwise: in a test, or where a page may not start a worker from its own text).
 *
 * @param request The file and how to cut it.
 * @returns The pieces by tile, or null when the file is not a plain one (the caller then
 * reads it the long way and cuts it with {@link cutCollision}).
 * @throws {Error} When the file does not arrive.
 *
 * @example
 * ```ts
 * import { fetchCollision } from './collision-pieces.js';
 *
 * const got = await fetchCollision({ url: 'worlds/lap/place/collision.glb', size: 16, cap: 1500 });
 * ```
 */
export async function fetchCollision(request: CollisionRequest): Promise<FetchedCollision | null> {
  const resolvedUrl = gameUrl(request.url);
  if (worker === undefined) {
    try {
      worker =
        typeof Worker === 'function' && typeof Blob === 'function'
          ? new Worker(URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' })))
          : null;
      if (worker !== null) {
        worker.onmessage = (e: MessageEvent) => {
          const got = e.data as { n: number; error?: string; plain?: boolean } & FetchedCollision;
          const one = waiting.get(got.n);
          waiting.delete(got.n);
          if (one === undefined) return;
          if (got.error !== undefined)
            one.reject(new Error(`world: a collision file did not load (${got.error})`));
          else one.resolve(got.plain === true ? got : null);
        };
        worker.onerror = () => {
          for (const one of waiting.values())
            one.reject(new Error('world: the collision worker stopped'));
          waiting.clear();
          worker = null;
        };
      }
    } catch {
      worker = null;
    }
  }
  if (worker !== null) {
    const n = (asked += 1);
    const url = new URL(resolvedUrl, typeof location === 'undefined' ? undefined : location.href)
      .href;
    return new Promise((resolve, reject) => {
      waiting.set(n, { resolve, reject });
      (worker as Worker).postMessage({ n, url, size: request.size, cap: request.cap });
    });
  }
  const answer = await fetch(resolvedUrl);
  if (!answer.ok)
    throw new Error(`world: a collision file did not load (${String(answer.status)})`);
  const file = await answer.arrayBuffer();
  const meshes = readCollisionFile(file);
  if (meshes === null) return null;
  const tiles: number[] = [];
  const pieces: FetchedCollision['pieces'] = [];
  for (const mesh of meshes) {
    const got = cutCollision(mesh.positions, mesh.indices, request.size, request.cap);
    for (let k = 0; k < got.pieces.length; k += 1) {
      tiles.push(got.tiles[k * 2], got.tiles[k * 2 + 1]);
      pieces.push(got.pieces[k]);
    }
  }
  return { bytes: file.byteLength, tiles, pieces };
}

/** The numbers the piece loader works by. */
export const COLLISION_PIECES = Object.freeze({
  /** A tile's side when the package does not say, metres. */
  size: 16,
  /** The most triangles in a piece when the package does not say (about 4 ms to build on a desk). */
  cap: 1500,
  /** Ground kept round a thing that drives, metres; and round anything else that moves. */
  round: 12,
  roundSmall: 6,
  /** A capsule without a warm corridor can still turn or walk in its surrounding ring. */
  characterSpawn: 6,
  characterNear: 2,
  characterAhead: 3,
  characterLook: 3.5,
  /** Retry a wanted file up to twice after its first failure. */
  attempts: 3,
  retryMs: 250,
  /**
   * With the players' eyes named (`eyes`): a thing that drives further than `near` metres from
   * every eye is far, and gets only `narrow` metres round it and along its strip (about its own
   * width and 2 m each side). It is aimed where the machine is and heads every step, so one
   * knocked out of it has its new ground asked for at once, and waits for it if it must.
   */
  near: 60,
  narrow: 3,
  /**
   * How far ahead of a moving thing its ground is asked for, seconds, as wide as round the thing
   * itself (the band a machine at speed can touch; the strip is aimed again every step, so a
   * machine that turns asks for what is now ahead of it); `widen` and `widest` would make it
   * wider further ahead, and are nothing: every piece built is one more to build.
   */
  ahead: 1.5,
  widen: 0,
  widest: 12,
  /** A tile nothing has wanted for this long is taken out, seconds. */
  keep: 1,
  /** Building's share of a frame, milliseconds; and the most when something is about to arrive on a piece. */
  share: 4,
  shareMost: 12,
  /** A tile something reaches within this is urgent, seconds; one reached later than `soon` gets `shareFar` of the share. */
  urgent: 0.35,
  soon: 0.9,
  shareFar: 0.35,
  /** How many files are fetched at once. */
  fetches: 4,
});

/** What the piece loader needs of the physics. */
export interface PiecePhysics {
  addPiece(id: number, positions: Float32Array, indices: Uint32Array): void;
  removeBody(id: number): void;
  isAwake(id: number): boolean;
  sleep(id: number): void;
  setTransform(
    id: number,
    position: [number, number, number],
    rotation: [number, number, number, number],
    teleport?: boolean,
  ): void;
  setVelocity(
    id: number,
    linear: [number, number, number],
    angular: [number, number, number],
  ): void;
}

/** A file of the package's own collision tiles. */
export interface CollisionTileFile {
  readonly url: string;
  /** The lowest and highest corner of what it holds, the world's frame (it reaches past its square). */
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
  readonly triangles: number;
  /** The level ground that runs on for kilometres round a single open place: always in. */
  readonly far?: boolean;
}

/** How the loader stands, for a measurement and for a game's own display. */
export interface CollisionPiecesState {
  /** The package's own tile files, and how many are on the page now. */
  files: number;
  filesIn: number;
  /** Pieces on the page (of the one file cut, or of the files in), and pieces and triangles in the physics now. */
  pieces: number;
  piecesIn: number;
  trianglesIn: number;
  /** Pieces and files wanted and not yet in; files being fetched. */
  waiting: number;
  fetching: number;
  /** Bytes of points and triangles held on the page. */
  heldBytes: number;
  /** Since the start: pieces built and their triangles, pieces taken out, files fetched and their bytes, the longest single build (ms), the most spent building in one frame (ms). */
  built: number;
  builtTriangles: number;
  removed: number;
  fetched: number;
  fetchedBytes: number;
  worstBuildMs: number;
  worstFrameMs: number;
  /** Milliseconds spent building since the start. */
  buildMs: number;
  /** Things that drive on the narrow band now (far from every eye named). */
  far: number;
  /** Bodies held asleep now for want of their ground, and how many times one was held. */
  held: number;
  holds: number;
  /** Tile files that exhausted retries and remain unavailable to characters. */
  failedFiles: number;
}

/** A piece on the page: built when something can reach it, taken out when nothing can. */
interface Mesh {
  /** What it reaches over, metres of the world's frame. */
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly minY: number;
  readonly maxY: number;
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly triangles: number;
  /** The physics body while it is in, or 0. */
  body: number;
  /** When it was last wanted, seconds; and how soon something reaches it. */
  wanted: number;
  reach: number;
  /** The file it came in, or null for a piece cut from the one file. */
  readonly source: Source | null;
}

/** One of the package's own tile files: fetched when something comes near what it reaches over. */
interface Source {
  readonly file: CollisionTileFile;
  readonly far: boolean;
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
  readonly minY: number;
  readonly maxY: number;
  /** Its pieces while it is on the page, or null. */
  meshes: Mesh[] | null;
  fetching: boolean;
  attempts: number;
  retryAt: number;
  error: Error | null;
  /** How many of its pieces are in the physics. */
  built: number;
  wanted: number;
  reach: number;
}

interface Held {
  readonly position: [number, number, number];
  readonly rotation: [number, number, number, number];
  readonly linear: [number, number, number];
  readonly angular: [number, number, number];
}

/** A world's collision, loaded by piece. */
export interface CollisionPieces {
  /** A tile's side, metres. */
  readonly size: number;
  /** Whether this loader can stop native character steps at pending geometry. */
  readonly guardCharacters: boolean;
  /**
   * After a physics step: what is wanted now, what may go, and who must wait.
   *
   * @param now Seconds.
   * @param rows The physics' own rows (`readBodies`), `stride` floats a body: id, place, turn, speeds, a character's ground.
   * @param count How many rows.
   * @param stride Floats a row.
   * @param drives Whether a body is a thing that drives (wanted round it even at rest).
   * @param view Where the view is (what is near it comes first), or null.
   */
  step(
    now: number,
    rows: Float32Array,
    count: number,
    stride: number,
    drives: (id: number) => boolean,
    view: { x: number; z: number; lookX?: number; lookZ?: number } | null,
  ): void;
  /**
   * Once a frame: build what is wanted, the soonest reached first, for a share of the frame.
   *
   * @param share Milliseconds to spend; the loader's own when left out.
   * @returns How many pieces were built.
   */
  build(share?: number): number;
  /** Permit the next character step only if every relevant file and piece is in physics. */
  characterStep(motion: CharacterStepMotion): boolean;
  /**
   * Bring in everything within a distance of some spots and wait for it (a world's start).
   *
   * @param spots x and z, two a spot.
   * @param reach Metres.
   */
  settle(spots: readonly number[], reach: number): Promise<void>;
  /** Whether a body is held asleep for want of its ground. */
  isHeld(id: number): boolean;
  /**
   * Name the players' eyes: a thing that drives far from all of them gets a narrow band of
   * ground (`COLLISION_PIECES.near`, `narrow`). Call it once, or every frame as they move.
   *
   * @param spots x and z, two an eye; null (as at the start): everything is near.
   * @param within How near an eye counts as near, metres; `COLLISION_PIECES.near` when left out.
   */
  eyes(spots: readonly number[] | null, within?: number): void;
  /** The bodies held and let go since this was last read: ids, positive for held, negative for let go. */
  changes(): number[];
  /** How it stands. */
  state(): CollisionPiecesState;
  /** Take every piece out. */
  dispose(): void;
}

/** The physics' body rows a frame gives {@link CollisionPieces.step}, and how many are filled. */
export interface PieceRows {
  rows: Float32Array<ArrayBuffer>;
  count: number;
}

/** A physics that can list the characters taken out of its simulation. */
export interface HeldCharacterRows {
  readHeldCharacterRows?(out: Float32Array, offset: number): number;
}

/**
 * Add the characters taken out of the simulation to a frame's body rows, growing the rows as
 * needed. A game that holds its hero where it starts until a floor is found there has taken
 * its body out; the physics' rows leave it out, so no ground would ever be asked for under it
 * and it would wait for ever.
 *
 * @param physics The physics.
 * @param into The rows read so far; `rows` and `count` are updated.
 * @param stride Floats a row.
 */
export function addHeldCharacters(
  physics: HeldCharacterRows,
  into: PieceRows,
  stride: number,
): void {
  if (physics.readHeldCharacterRows === undefined) return;
  for (;;) {
    const room = Math.floor(into.rows.length / stride) - into.count;
    const got = room > 0 ? physics.readHeldCharacterRows(into.rows, into.count) : 0;
    if (got < room) {
      into.count += got;
      return;
    }
    // (filled to the brim, so there may be more: twice the room and read again)
    const grown = new Float32Array((into.count + Math.max(8, room * 2)) * stride);
    grown.set(into.rows.subarray(0, into.count * stride));
    into.rows = grown;
  }
}

/**
 * Where the characters taken out of the simulation stand, for {@link CollisionPieces.settle}:
 * a hero already held at its start when the world arrives has its ground in with the start's.
 *
 * @param physics The physics.
 * @param stride Floats a row.
 * @returns x and z, two a character.
 */
export function heldCharacterSpots(physics: HeldCharacterRows, stride: number): number[] {
  const held: PieceRows = { rows: new Float32Array(8 * stride), count: 0 };
  addHeldCharacters(physics, held, stride);
  const spots: number[] = [];
  for (let i = 0; i < held.count; i += 1)
    spots.push(held.rows[i * stride + 1], held.rows[i * stride + 3]);
  return spots;
}

/** The loader as {@link createCollisionPieces} makes it. */
export type CollisionPiecesLoader = ReturnType<typeof createCollisionPieces>;

/** What {@link createCollisionPieces} is given. */
export interface CollisionPiecesOptions {
  readonly physics: PiecePhysics;
  /** The first body id a piece may take; pieces count down from it. */
  readonly firstId: number;
  /** A tile's side, metres. */
  readonly size?: number;
  /** The most triangles in a piece. */
  readonly cap?: number;
  /** The clock for the builds' own times, milliseconds. */
  readonly clock?: () => number;
  /** Ground kept round a near thing that drives and along its strip, metres; `COLLISION_PIECES.round` when left out. */
  readonly round?: number;
  /** A renderer with a pre-integration character guard can stream space on demand. */
  readonly guardCharacters?: boolean;
  /** How a file is fetched and cut; {@link fetchCollision} when left out. */
  readonly fetch?: (request: CollisionRequest) => Promise<FetchedCollision | null>;
  /**
   * From the files' own frame to the world's, in place (a single place's files are in its
   * maker's axes; a joined world's are in the world's frame already and need none).
   */
  readonly transform?: (positions: Float32Array) => void;
}

/**
 * A world's collision, loaded by piece: files are fetched by what they reach over, and each
 * piece of a file is built by what it reaches over itself, so only the ground a thing can
 * touch is ever built.
 *
 * @param options The physics, the first body id, the tile's side and the cap.
 * @returns The loader: give it pieces ({@link CollisionPieces} has `add` and `addFiles` beside
 * what a frame calls).
 *
 * @example
 * ```ts
 * import { createCollisionPieces, cutCollision } from './collision-pieces.js';
 *
 * const pieces = createCollisionPieces({ physics, firstId: 1_099_999 });
 * pieces.add(cutCollision(positions, indices, pieces.size, 1500));
 * await pieces.settle([0, 0], 30);
 * ```
 */
export function createCollisionPieces(options: CollisionPiecesOptions): CollisionPieces & {
  /** Give it pieces already cut (they stay on the page to be built again). */
  add(cut: { tiles: ArrayLike<number>; pieces: FetchedCollision['pieces'] }): void;
  /** Give it the package's own tile files (fetched when first wanted, let go of when nothing is near). */
  addFiles(files: readonly CollisionTileFile[]): void;
} {
  const { physics } = options;
  const size = options.size ?? COLLISION_PIECES.size;
  const cap = options.cap ?? COLLISION_PIECES.cap;
  const clock = options.clock ?? (() => performance.now());
  const fetchFile = options.fetch ?? fetchCollision;
  const transform = options.transform;
  const guarded = options.guardCharacters === true;
  const roundNear = options.round ?? COLLISION_PIECES.round;
  /** Every file; every piece on the page; and which of each reach into each square of the frame. */
  const sources: Source[] = [];
  const meshes = new Set<Mesh>();
  const sourceGrid = new Map<number, Source[]>();
  const meshGrid = new Map<number, Mesh[]>();
  const keyOf = (x: number, z: number): number => (x + 32768) * 65536 + (z + 32768);
  const free: number[] = [];
  // A physics callback may run for several substeps. Its latest input is only for the next update.
  const characterIntent = new Map<number, { x: number; z: number }>();
  const urgentSources = new Set<Source>();
  const urgentMeshes = new Set<Mesh>();
  let nextId = options.firstId;
  const held = new Map<number, Held>();
  const changed: number[] = [];
  const queue: Mesh[] = [];
  const need: Source[] = [];
  let disposed = false;
  let fetching = 0;
  let last = 0;
  let eyes: number[] | null = null;
  let nearWithin: number = COLLISION_PIECES.near;
  const stats: CollisionPiecesState = {
    files: 0,
    filesIn: 0,
    pieces: 0,
    piecesIn: 0,
    trianglesIn: 0,
    waiting: 0,
    fetching: 0,
    heldBytes: 0,
    built: 0,
    builtTriangles: 0,
    removed: 0,
    fetched: 0,
    fetchedBytes: 0,
    worstBuildMs: 0,
    worstFrameMs: 0,
    buildMs: 0,
    far: 0,
    held: 0,
    holds: 0,
    failedFiles: 0,
  };

  /** Put something that reaches over a rectangle into (or take it out of) the squares it reaches into. */
  const index = <T extends { x0: number; z0: number; x1: number; z1: number }>(
    grid: Map<number, T[]>,
    one: T,
    put: boolean,
  ): void => {
    for (let x = Math.floor(one.x0 / size); x <= Math.floor(one.x1 / size); x += 1) {
      for (let z = Math.floor(one.z0 / size); z <= Math.floor(one.z1 / size); z += 1) {
        const key = keyOf(x, z);
        const list = grid.get(key);
        if (put) {
          if (list === undefined) grid.set(key, [one]);
          else list.push(one);
        } else if (list !== undefined) {
          const at = list.indexOf(one);
          if (at >= 0) list.splice(at, 1);
          if (list.length === 0) grid.delete(key);
        }
      }
    }
  };

  /** A piece on the page: its own reach found from its points. */
  const meshOf = (one: FetchedCollision['pieces'][number][number], source: Source | null): Mesh => {
    if (transform !== undefined) transform(one.positions);
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const p = one.positions;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < x0) x0 = p[i];
      if (p[i] > x1) x1 = p[i];
      if (p[i + 1] < minY) minY = p[i + 1];
      if (p[i + 1] > maxY) maxY = p[i + 1];
      if (p[i + 2] < z0) z0 = p[i + 2];
      if (p[i + 2] > z1) z1 = p[i + 2];
    }
    const mesh: Mesh = {
      x0,
      z0,
      x1,
      z1,
      minY,
      maxY,
      positions: one.positions,
      indices: one.indices,
      triangles: one.indices.length / 3,
      body: 0,
      wanted: -Infinity,
      reach: Infinity,
      source,
    };
    meshes.add(mesh);
    stats.pieces += 1;
    stats.heldBytes += one.positions.byteLength + one.indices.byteLength;
    if (source === null || !source.far) index(meshGrid, mesh, true);
    return mesh;
  };

  /** Let go of a file's pieces: none is in the physics; it is fetched again when next wanted. */
  const release = (source: Source): void => {
    if (source.meshes === null) return;
    for (const mesh of source.meshes) {
      meshes.delete(mesh);
      stats.pieces -= 1;
      stats.heldBytes -= mesh.positions.byteLength + mesh.indices.byteLength;
      if (!source.far) index(meshGrid, mesh, false);
    }
    source.meshes = null;
    stats.filesIn -= 1;
  };

  const C = COLLISION_PIECES;
  const failed = (source: Source): boolean =>
    source.attempts >= C.attempts && source.error !== null;
  const canFetch = (source: Source): boolean =>
    !source.fetching &&
    source.meshes === null &&
    (source.error === null || (!failed(source) && clock() >= source.retryAt));

  /** Ask for a file. */
  const bring = (source: Source): void => {
    if (!canFetch(source)) return;
    source.fetching = true;
    source.attempts += 1;
    fetching += 1;
    fetchFile({ url: source.file.url, size: 1e9, cap })
      .then((got) => {
        if (disposed) return;
        if (got === null || (guarded && got.pieces.every((set) => set.length === 0)))
          throw new Error(`world: "${source.file.url}" has no readable collision mesh`);
        const list: Mesh[] = [];
        for (const made of got.pieces) for (const one of made) list.push(meshOf(one, source));
        source.meshes = list;
        source.attempts = 0;
        source.error = null;
        stats.filesIn += 1;
        stats.fetched += 1;
        stats.fetchedBytes += got.bytes;
      })
      .catch((error: unknown) => {
        if (disposed) return;
        if (guarded) {
          source.error = error instanceof Error ? error : new Error(String(error));
          source.retryAt = clock() + C.retryMs;
          if (failed(source)) {
            stats.failedFiles += 1;
            console.error(`world: collision tile "${source.file.url}" is unavailable`, error);
          }
        } else {
          // Existing joined worlds can continue if an optional file is unavailable.
          console.warn(error);
          source.meshes = [];
          stats.filesIn += 1;
        }
      })
      .finally(() => {
        source.fetching = false;
        fetching -= 1;
      });
  };

  /** Build a piece; returns the milliseconds it took. */
  const buildOne = (mesh: Mesh): number => {
    const id = free.pop() ?? (nextId -= 1) + 1;
    const t0 = clock();
    physics.addPiece(id, mesh.positions, mesh.indices);
    const ms = clock() - t0;
    stats.buildMs += ms;
    mesh.body = id;
    if (mesh.source !== null) mesh.source.built += 1;
    stats.built += 1;
    stats.builtTriangles += mesh.triangles;
    stats.piecesIn += 1;
    stats.trianglesIn += mesh.triangles;
    if (ms > stats.worstBuildMs) stats.worstBuildMs = ms;
    return ms;
  };

  /** Take a piece out of the physics. */
  const drop = (mesh: Mesh): void => {
    if (mesh.body === 0) return;
    physics.removeBody(mesh.body);
    free.push(mesh.body);
    mesh.body = 0;
    if (mesh.source !== null) mesh.source.built -= 1;
    stats.piecesIn -= 1;
    stats.trianglesIn -= mesh.triangles;
    stats.removed += 1;
  };

  /** Mark what a circle touches as wanted, reached in `reach` seconds: files, and the pieces on the page. */
  const want = (cx: number, cz: number, r: number, reach: number, now: number): void => {
    const x0 = Math.floor((cx - r) / size);
    const x1 = Math.floor((cx + r) / size);
    const z0 = Math.floor((cz - r) / size);
    const z1 = Math.floor((cz + r) / size);
    for (let x = x0; x <= x1; x += 1) {
      for (let z = z0; z <= z1; z += 1) {
        const key = keyOf(x, z);
        for (let pass = 0; pass < 2; pass += 1) {
          const list: (Source | Mesh)[] | undefined =
            pass === 0 ? sourceGrid.get(key) : meshGrid.get(key);
          if (list === undefined) continue;
          for (const one of list) {
            if (one.wanted === now && one.reach <= reach) continue;
            // (its nearest point to the circle's middle)
            const nx = Math.max(one.x0, Math.min(cx, one.x1));
            const nz = Math.max(one.z0, Math.min(cz, one.z1));
            if ((nx - cx) * (nx - cx) + (nz - cz) * (nz - cz) > r * r) continue;
            if (one.wanted !== now) {
              one.wanted = now;
              one.reach = reach;
            } else if (reach < one.reach) one.reach = reach;
          }
        }
      }
    }
  };
  /** What must always be in: the far ground. */
  const wantAlways = (now: number): void => {
    for (const source of sources) {
      if (!source.far) continue;
      source.wanted = now;
      source.reach = 0;
      for (const mesh of source.meshes ?? []) {
        mesh.wanted = now;
        mesh.reach = 0;
      }
    }
  };

  const api: ReturnType<typeof createCollisionPieces> = {
    size,
    guardCharacters: guarded,
    add(cut) {
      for (const made of cut.pieces) for (const one of made) meshOf(one, null);
    },
    addFiles(files) {
      for (const file of files) {
        const source: Source = {
          file,
          far: file.far === true,
          x0: file.min[0],
          z0: file.min[2],
          x1: file.max[0],
          z1: file.max[2],
          minY: file.min[1],
          maxY: file.max[1],
          meshes: null,
          fetching: false,
          attempts: 0,
          retryAt: -Infinity,
          error: null,
          built: 0,
          wanted: -Infinity,
          reach: Infinity,
        };
        sources.push(source);
        stats.files += 1;
        if (!source.far) index(sourceGrid, source, true);
      }
    },
    step(now, rows, count, stride, drives, view) {
      if (disposed) return;
      last = now;
      wantAlways(now);
      let farNow = 0;
      for (let i = 0; i < count; i += 1) {
        const o = i * stride;
        const id = rows[o];
        const machine = drives(id);
        const character = rows[o + 14] !== 0;
        const wasHeld = held.get(id);
        const awake = character || wasHeld !== undefined || physics.isAwake(id);
        if (!machine && !awake) continue;
        const x = rows[o + 1];
        const y = rows[o + 2];
        const z = rows[o + 3];
        const intent = character ? characterIntent.get(id) : undefined;
        const vx = intent?.x ?? (wasHeld === undefined ? rows[o + 8] : wasHeld.linear[0]);
        const vy = wasHeld === undefined ? rows[o + 9] : wasHeld.linear[1];
        const vz = intent?.z ?? (wasHeld === undefined ? rows[o + 10] : wasHeld.linear[2]);
        const speed = Math.hypot(vx, vz);
        // What is near the view comes first: a second later for every 60 m away.
        let away = view === null ? 0 : Math.hypot(x - view.x, z - view.z);
        if (eyes !== null) {
          away = Infinity;
          for (let e = 0; e + 1 < eyes.length; e += 2)
            away = Math.min(away, Math.hypot(x - eyes[e], z - eyes[e + 1]));
        }
        const isFar = machine && eyes !== null && away > nearWithin;
        if (isFar) farNow += 1;
        const far = Math.min(away, 600) / 60;
        const round = machine ? (isFar ? C.narrow : roundNear) : C.roundSmall;
        const directional = guarded && character;
        want(x, z, round, far + (directional ? 1 : 0), now);
        if (directional) {
          want(x, z, C.characterNear, far, now);
          const lookX = view?.lookX ?? 0;
          const lookZ = view?.lookZ ?? 0;
          if (away < C.near && (lookX !== 0 || lookZ !== 0)) {
            want(x + lookX * 6, z + lookZ * 6, C.characterLook, far + 1.5, now);
            want(x + lookX * 10, z + lookZ * 10, C.characterLook, far + 1.7, now);
          }
        }
        if (speed > 0.5) {
          const reachTo = speed * C.ahead;
          const stride_ = directional ? 2 : Math.max(2, round / 2);
          for (let s = stride_; s < reachTo + stride_; s += stride_) {
            const d = Math.min(s, reachTo);
            want(
              x + (vx / speed) * d,
              z + (vz / speed) * d,
              directional
                ? C.characterAhead
                : Math.min(Math.max(C.widest, round), round + d * C.widen),
              far + (directional ? 0.1 + (0.5 * d) / speed : d / speed),
              now,
            );
          }
        }
        if (character) continue;
        // Must it wait? Something that reaches under it is not in, and is close enough below to matter.
        let waits = false;
        if (awake) {
          const key = keyOf(Math.floor(x / size), Math.floor(z / size));
          const near = 1.5 + Math.max(0, -vy) * 0.3;
          for (const source of sourceGrid.get(key) ?? []) {
            if (source.meshes !== null) continue;
            if (
              x < source.x0 - 1.5 ||
              x > source.x1 + 1.5 ||
              z < source.z0 - 1.5 ||
              z > source.z1 + 1.5
            )
              continue;
            if (y - 2 - source.maxY < near) {
              waits = true;
              source.reach = 0;
            }
          }
          for (const mesh of meshGrid.get(key) ?? []) {
            if (mesh.body !== 0) continue;
            if (x < mesh.x0 - 1.5 || x > mesh.x1 + 1.5 || z < mesh.z0 - 1.5 || z > mesh.z1 + 1.5)
              continue;
            if (y - 2 - mesh.maxY < near) {
              waits = true;
              mesh.reach = 0;
            }
          }
        }
        if (waits) {
          if (wasHeld === undefined) {
            held.set(id, {
              position: [x, y, z],
              rotation: [rows[o + 4], rows[o + 5], rows[o + 6], rows[o + 7]],
              linear: [vx, vy, vz],
              angular: [rows[o + 11], rows[o + 12], rows[o + 13]],
            });
            changed.push(id);
            stats.holds += 1;
            physics.sleep(id);
          } else if (physics.isAwake(id)) {
            // (something woke it, a game's own drive: back where it waits)
            physics.setTransform(id, wasHeld.position, wasHeld.rotation, true);
            physics.sleep(id);
          }
        } else if (wasHeld !== undefined) {
          held.delete(id);
          changed.push(-id);
          physics.setVelocity(id, wasHeld.linear, wasHeld.angular);
        }
      }
      characterIntent.clear();
      for (const source of urgentSources) {
        source.wanted = now;
        source.reach = 0;
      }
      for (const mesh of urgentMeshes) {
        mesh.wanted = now;
        mesh.reach = 0;
        if (mesh.source !== null) mesh.source.wanted = now;
      }
      urgentSources.clear();
      urgentMeshes.clear();
      stats.held = held.size;
      stats.far = farNow;
      // Pieces: what is wanted and not in, the soonest reached first; what nothing wants goes.
      queue.length = 0;
      let dropped = 0;
      for (const mesh of meshes) {
        if (mesh.wanted === now) {
          if (mesh.body === 0) queue.push(mesh);
        } else if (mesh.body !== 0 && now - mesh.wanted > C.keep && dropped < 24) {
          drop(mesh);
          dropped += 1;
        }
      }
      queue.sort((a, b) => a.reach - b.reach);
      // Files: the soonest reached first, only so many at once; one nothing is near is let go of.
      need.length = 0;
      for (const source of sources) {
        if (source.wanted === now) {
          if (canFetch(source)) need.push(source);
        } else if (source.meshes !== null && source.built === 0 && now - source.wanted > C.keep) {
          release(source);
        }
      }
      need.sort((a, b) => a.reach - b.reach);
      for (const source of need) {
        if (fetching >= C.fetches) break;
        bring(source);
      }
      stats.waiting = queue.length + need.length;
      stats.fetching = fetching;
    },
    build(share = COLLISION_PIECES.share) {
      if (disposed) return 0;
      let spent = 0;
      let made = 0;
      for (const mesh of queue) {
        if (mesh.body !== 0) continue;
        // (what is still far off is built a little a frame; what is near, for the whole share;
        // what something is about to arrive on, for as long as it takes)
        const most =
          mesh.reach <= COLLISION_PIECES.urgent
            ? Math.max(share, COLLISION_PIECES.shareMost)
            : mesh.reach > COLLISION_PIECES.soon
              ? share * COLLISION_PIECES.shareFar
              : share;
        if (made > 0 && spent >= most) break;
        spent += buildOne(mesh);
        made += 1;
      }
      if (spent > stats.worstFrameMs) stats.worstFrameMs = spent;
      return made;
    },
    async settle(spots, reach) {
      for (;;) {
        if (disposed) return;
        let left = 0;
        const now = last;
        wantAlways(now);
        for (let i = 0; i + 1 < spots.length; i += 2) want(spots[i], spots[i + 1], reach, 0, now);
        for (const source of sources) {
          if (source.wanted !== now || source.meshes !== null) continue;
          if (guarded && failed(source)) {
            throw new Error(`world: starting collision tile "${source.file.url}" is unavailable`, {
              cause: source.error,
            });
          }
          if (!guarded || fetching < C.fetches) bring(source);
          left += 1;
        }
        const t0 = clock();
        for (const mesh of meshes) {
          if (mesh.wanted !== now || mesh.body !== 0) continue;
          if (clock() - t0 > 12) left += 1;
          else buildOne(mesh);
        }
        if (left === 0) return;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    },
    characterStep(motion) {
      if (!guarded || disposed) return true;
      const input = characterIntent.get(motion.id);
      if (input === undefined) characterIntent.set(motion.id, { x: motion.vx, z: motion.vz });
      else {
        input.x = motion.vx;
        input.z = motion.vz;
      }
      const padX = motion.radius + CHARACTER_COLLISION_MARGIN + Math.abs(motion.dz);
      const padZ = motion.radius + CHARACTER_COLLISION_MARGIN + Math.abs(motion.dx);
      const x0 = Math.floor((Math.min(motion.x, motion.x + motion.dx) - padX) / size);
      const x1 = Math.floor((Math.max(motion.x, motion.x + motion.dx) + padX) / size);
      const z0 = Math.floor((Math.min(motion.z, motion.z + motion.dz) - padZ) / size);
      const z1 = Math.floor((Math.max(motion.z, motion.z + motion.dz) + padZ) / size);
      let ready = true;
      const checkSource = (source: Source): void => {
        if (source.meshes !== null || !intersectsCharacterStep(source, motion)) return;
        urgentSources.add(source);
        ready = false;
      };
      const checkMesh = (mesh: Mesh): void => {
        if (mesh.body !== 0 || !intersectsCharacterStep(mesh, motion)) return;
        urgentMeshes.add(mesh);
        ready = false;
      };
      for (let x = x0; x <= x1; x += 1) {
        for (let z = z0; z <= z1; z += 1) {
          const key = keyOf(x, z);
          for (const source of sourceGrid.get(key) ?? []) checkSource(source);
          for (const mesh of meshGrid.get(key) ?? []) checkMesh(mesh);
        }
      }
      for (const source of sources) {
        if (!source.far) continue;
        checkSource(source);
        for (const mesh of source.meshes ?? []) checkMesh(mesh);
      }
      return ready;
    },
    isHeld: (id) => held.has(id),
    eyes(spots, within = COLLISION_PIECES.near) {
      eyes = spots === null ? null : Array.from(spots);
      nearWithin = within;
    },
    changes() {
      const out = changed.slice();
      changed.length = 0;
      return out;
    },
    state: () => ({ ...stats }),
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const mesh of meshes) drop(mesh);
      meshes.clear();
      sources.length = 0;
      sourceGrid.clear();
      meshGrid.clear();
      held.clear();
      characterIntent.clear();
      urgentSources.clear();
      urgentMeshes.clear();
      queue.length = 0;
    },
  };
  return api;
}
