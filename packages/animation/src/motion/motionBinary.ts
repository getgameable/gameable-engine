/**
 * motionBinary — a motion set as one compact binary file (`soma-motion-bin`).
 *
 * The studio writes a set as text (`motion.json`: about 4 to 5 MB a minute of motion). This
 * is the same set, every take, every frame and every word of its description, in about a
 * sixth of the bytes as stored and about a twelfth as a compressing host sends it, read
 * without a JSON parse of millions of numbers. A set can be read from either form:
 * {@link parseMotionBytes} takes the bytes of a file and says which it was.
 *
 * ## The layout (version 1, little-endian)
 *
 * ```
 * 0   u32  magic 0x424F4D53 (the bytes "SMOB")
 * 4   u16  version (1)
 * 6   u16  flags (0)
 * 8   u32  headerBytes: the header's length, a multiple of 4
 * 12  u32  bodyBytes
 * 16  ...  the header: JSON, UTF-8, padded with spaces
 * ..  ...  the body: one block per take, in the header's order
 * ```
 *
 * **The header** ({@link MotionBinaryHeader}) holds everything that is not a per-frame
 * number: the set's frame rate, the joints' names in order, how finely each joint is
 * stored (`bits`), everything the text file says about the set outside its takes (`rest`:
 * its name, its kind, its modules, what it stands on, its coverage, its actions), and per
 * take: its name, its frames, where its block starts in the body and how long it is, which
 * joints never move in it (`still`, with their one rotation), how its root path is scaled,
 * whether it states contacts, and everything else the text file says about it (`rest`: its
 * module, its tags, its ranges, its retime, `mirror` and so on).
 *
 * **A take's block**, for its `M` moving joints (the set's joints in order, less the take's
 * `still` ones) and `n` frames:
 *
 * ```
 * dropped   M x n bytes       per joint, per frame: which of x, y, z, w was left out (0 to 3)
 * low       3 x M x n bytes   per kept number (first, second, third), per joint, per frame
 * high      3 x M x n bytes   the same numbers' high bytes
 * rootLow   3 x n bytes       the root path's x, then y, then z
 * rootHigh  3 x n bytes
 * contacts  2 x n bytes       left then right, 0 to 255 (only when the take states them)
 * tracks    n or 4 x n bytes  each of the take's other per-frame tracks, in the header's order
 * ```
 *
 * - **Rotations** are stored "smallest three": a unit rotation's largest number is left out
 *   (it is what makes the other three a unit length, taken positive) and the other three,
 *   each between minus and plus the square root of a half, are stored in `bits` bits (15 by
 *   default: a twentieth of a hundredth of a degree; 10 for the fingers: a sixth of a degree).
 * - **The root path** is stored per axis in whole steps of `root.step` metres (a twentieth
 *   of a millimetre) from its first frame's place (`root.start`): `value = start + step x
 *   the sum of the stored differences so far`. However far a take travels, no frame is more
 *   than half a step out.
 * - **Every stored number is its difference from the frame before** (the first frame, and
 *   a rotation whose left-out number changes, are stored whole), folded so small
 *   differences either way are small numbers (zigzag), with the low and the high bytes
 *   kept apart. A body moves a little from frame to frame, so the high bytes are nearly
 *   all zero: a host that compresses its files sends about half of what it would without.
 * - **A joint that never moves in a take** (within a twentieth of a degree: the ends of the
 *   fingers and toes, the top of the head) is one rotation in the header, not a track.
 * - **Takes are written in the order of their modules** (`idle`, `walk`, `run`, `blend`,
 *   `actions`, `sprint`, then the rest), so the bytes that arrive first are the ones a character needs
 *   first: {@link decodeMotionSet} can be asked for the takes whose blocks are whole in the
 *   bytes at hand. Asked for everything, it gives the takes back in the text file's order.
 * - **Any other per-frame track a take carries** (a list of one number per frame, alone or
 *   in a group: the studio's `heading`, `footSpeedMps.left`, `pivot.right` ...) is stored
 *   after the contacts and named in the header's `tracks`: a byte a frame when every value
 *   is a whole number from 0 to 255, a 32-bit number a frame otherwise. Read back, it sits
 *   where the text file has it.
 *
 * Nothing here runs per frame.
 */
import type { MotionData, MotionSetSource, MotionTakeSource } from './motionData';

/** The file's first four bytes, as a little-endian number: "SMOB". */
export const MOTION_BINARY_MAGIC = 0x424f4d53;
/** The layout's version. */
export const MOTION_BINARY_VERSION = 1;
/**
 * The order takes are written in, by module; a module not named here comes after (a set's
 * `getups`, which so stay last). It is also every part the engine knows a set by, for a
 * reader that wants the whole of one with its actions: a `sprint` part is named here so
 * that it comes with the whole, after the parts every character needs.
 */
export const MOTION_MODULE_ORDER: readonly string[] = Object.freeze([
  'idle',
  'walk',
  'run',
  'blend',
  'actions',
  'sprint',
]);

/** One take in a binary set's header. */
export interface MotionBinaryTake {
  /** The take's name. */
  name: string;
  /** How many frames. */
  frames: number;
  /** Its place in the text file's `takes`. */
  at: number;
  /** Where its block starts in the body, and its length, bytes. */
  offset: number;
  bytes: number;
  /** The joints that never move in it: the joint's index, then its rotation x y z w. */
  still: number[][];
  /** The root path: where its first frame is (x, y, z, metres) and the step it is stored in, metres. */
  root: { start: number[]; step: number };
  /** Whether the feet's contacts follow the root path. */
  contacts: boolean;
  /**
   * The take's other per-frame tracks, in the order they follow in the block: where each
   * sits in the take (`['heading']`, `['pivot', 'left']`) and how it is stored (`u8`: a
   * byte a frame; `f32`: a 32-bit number a frame).
   */
  tracks: { path: string[]; kind: 'u8' | 'f32' }[];
  /** Everything else the text file says about the take (its module, tags, ranges, retime ...). */
  rest: Record<string, unknown>;
}

/** A binary set's header: everything that is not a per-frame number. */
export interface MotionBinaryHeader {
  format: 'soma-motion-bin';
  version: 1;
  /** Frames a second, every take. */
  fps: number;
  /** The joints the takes move, in the order of the tracks. */
  joints: string[];
  /** Per joint, the bits each stored number of its rotation has (10 to 15). */
  bits: number[];
  /** Everything the text file says about the set outside its takes. */
  rest: Record<string, unknown>;
  /** The takes, in the order of their blocks. */
  takes: MotionBinaryTake[];
}

/** How {@link encodeMotionSet} writes a set. */
export interface MotionEncodeOptions {
  /** Bits per stored number of a rotation, 10 to 15. Default 15. */
  bits?: number;
  /** The same for the joints `coarse` names. Default 10. */
  coarseBits?: number;
  /** Which joints are stored coarsely. Default: the fingers (`Thumb`, `Index`, `Middle`, `Ring`, `Pinky`). */
  coarse?: (joint: string) => boolean;
  /** The order of the modules. Default {@link MOTION_MODULE_ORDER}. */
  order?: readonly string[];
}

/** Which takes {@link decodeMotionSet} reads. */
export interface MotionDecodeOptions {
  /**
   * Only the takes of these modules (a take with no module counts as `''`). Default: every take.
   */
  modules?: readonly string[];
  /**
   * How many of the file's bytes are at hand (a file still arriving): only the takes whose
   * blocks are whole within them are read. Default: all of `bytes`.
   */
  available?: number;
}

const FINGERS = /Thumb|Index|Middle|Ring|Pinky/;
const STILL_RAD = (0.05 * Math.PI) / 180;
const ROOT_STEP_M = 5e-5;
/** A take's own fields: what the header's `rest` leaves out. */
const BULK = new Set(['name', 'frames', 'bones', 'root', 'contacts']);

/**
 * Whether a value is a list of one finite number per frame.
 *
 * @param value Anything.
 * @param frames How many frames.
 * @returns Whether it is.
 */
function isTrack(value: unknown, frames: number): value is ArrayLike<number> {
  if (!Array.isArray(value) && !ArrayBuffer.isView(value)) return false;
  const list = value as ArrayLike<unknown>;
  if (list.length !== frames) return false;
  for (let f = 0; f < frames; f++)
    if (typeof list[f] !== 'number' || !Number.isFinite(list[f])) return false;
  return true;
}

/**
 * Whether bytes are a binary motion set (they start with the magic).
 *
 * @param bytes The first bytes of a file, at least four.
 * @returns Whether they are.
 *
 * @example
 * ```ts
 * import { isMotionBinary } from 'gameable/animation';
 *
 * const bytes = new Uint8Array(await (await fetch('/motion/everyday.motion.bin')).arrayBuffer());
 * console.log(isMotionBinary(bytes) ? 'binary' : 'text');
 * ```
 */
export function isMotionBinary(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x53 &&
    bytes[1] === 0x4d &&
    bytes[2] === 0x4f &&
    bytes[3] === 0x42
  );
}

/**
 * A number's difference from the one before, folded: small either way is small.
 *
 * @param value The number, 0 to 65,535.
 * @param before The one before.
 * @returns 0 to 65,535.
 */
function fold(value: number, before: number): number {
  const d = (value - before) & 0xffff;
  const s = d >= 0x8000 ? d - 0x10000 : d;
  return ((s << 1) ^ (s >> 15)) & 0xffff;
}

/**
 * Undo {@link fold}.
 *
 * @param stored The folded difference.
 * @param before The number before.
 * @returns The number, 0 to 65,535.
 */
function unfold(stored: number, before: number): number {
  return (before + ((stored >>> 1) ^ -(stored & 1))) & 0xffff;
}

/**
 * Write a motion set as one compact binary file. The takes are stored as the text file has
 * them (nothing is retimed or resampled here): reading the binary gives the same set.
 *
 * @param source The set, as its text file parses.
 * @param options How finely, and in which order.
 * @returns The file's bytes.
 * @throws {Error} When the set has no takes, or a take's tracks are not the lengths it says.
 *
 * @example
 * ```ts
 * import { decodeMotionSet, encodeMotionSet } from 'gameable/animation';
 *
 * const bytes = encodeMotionSet(JSON.parse(text));
 * console.log(text.length, 'characters of text,', bytes.length, 'bytes');
 * console.log(decodeMotionSet(bytes).takes.length, 'takes');
 * ```
 */
export function encodeMotionSet(
  source: MotionSetSource,
  options: MotionEncodeOptions = {},
): Uint8Array {
  if (!Array.isArray(source.takes) || source.takes.length === 0)
    throw new Error('motion: the set has no takes to write');
  const fine = Math.min(15, Math.max(10, Math.round(options.bits ?? 15)));
  const coarseBits = Math.min(15, Math.max(10, Math.round(options.coarseBits ?? 10)));
  const coarse = options.coarse ?? ((joint: string): boolean => FINGERS.test(joint));
  const order = options.order ?? MOTION_MODULE_ORDER;
  const joints = Object.keys(source.takes[0].bones);
  const J = joints.length;
  const bits = joints.map((joint) => (coarse(joint) ? coarseBits : fine));
  const fps = source.takes[0].fps;

  // The takes in the order of their modules, each remembering its place in the file.
  const rank = (take: MotionTakeSource): number => {
    const i = order.indexOf(typeof take.module === 'string' ? take.module : '');
    return i < 0 ? order.length : i;
  };
  const ordered = source.takes
    .map((take, at) => ({ take, at }))
    .sort((a, b) => rank(a.take) - rank(b.take) || a.at - b.at);

  const blocks: Uint8Array[] = [];
  const takes: MotionBinaryTake[] = [];
  let offset = 0;
  const q = [0, 0, 0, 1];
  for (const { take, at } of ordered) {
    const n = take.frames;
    if (!Number.isSafeInteger(n) || n < 1)
      throw new Error(`motion: take ${take.name} has no frames`);
    for (const joint of joints)
      if ((take.bones[joint] as ArrayLike<number> | undefined)?.length !== n * 4)
        throw new Error(
          `motion: take ${take.name} has a ${joint} track that is not 4 x ${String(n)} numbers`,
        );
    if ((take.root as ArrayLike<number> | undefined)?.length !== n * 3)
      throw new Error(
        `motion: take ${take.name} has a root track that is not 3 x ${String(n)} numbers`,
      );
    // Which joints never move in this take.
    const still: number[][] = [];
    const moving: number[] = [];
    for (let j = 0; j < J; j++) {
      const track = take.bones[joints[j]];
      let most = 0;
      for (let f = 1; f < n && most < STILL_RAD; f++) {
        const dot =
          track[0] * track[f * 4] +
          track[1] * track[f * 4 + 1] +
          track[2] * track[f * 4 + 2] +
          track[3] * track[f * 4 + 3];
        const l =
          Math.hypot(track[0], track[1], track[2], track[3]) *
          Math.hypot(track[f * 4], track[f * 4 + 1], track[f * 4 + 2], track[f * 4 + 3]);
        most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(dot) / (l || 1))));
      }
      if (most < STILL_RAD) still.push([j, track[0], track[1], track[2], track[3]]);
      else moving.push(j);
    }
    const M = moving.length;
    const stated = Boolean(take.contacts);
    // The take's other per-frame tracks: a list of one number per frame, alone or in a group.
    const tracks: { path: string[]; kind: 'u8' | 'f32'; values: ArrayLike<number> }[] = [];
    const rest: Record<string, unknown> = {};
    const kindOf = (values: ArrayLike<number>): 'u8' | 'f32' => {
      for (let f = 0; f < n; f++)
        if (!Number.isInteger(values[f]) || values[f] < 0 || values[f] > 255) return 'f32';
      return 'u8';
    };
    for (const [key, value] of Object.entries(take)) {
      if (BULK.has(key)) continue;
      if (isTrack(value, n)) {
        tracks.push({ path: [key], kind: kindOf(value), values: value });
        continue;
      }
      const group =
        value !== null && typeof value === 'object' && !Array.isArray(value)
          ? Object.entries(value as Record<string, unknown>)
          : [];
      if (group.length > 0 && group.every(([, each]) => isTrack(each, n))) {
        for (const [sub, each] of group)
          tracks.push({
            path: [key, sub],
            kind: kindOf(each as ArrayLike<number>),
            values: each as ArrayLike<number>,
          });
        continue;
      }
      rest[key] = value;
    }
    let tracksBytes = 0;
    for (const track of tracks) tracksBytes += track.kind === 'u8' ? n : n * 4;
    // (a 32-bit track starts on a multiple of 4 bytes of the block)
    const tracksAt = Math.ceil((M * n * 7 + n * 6 + (stated ? n * 2 : 0)) / 4) * 4;
    const size = Math.ceil((tracksAt + tracksBytes) / 4) * 4;
    const block = new Uint8Array(size);
    const lowAt = M * n;
    const highAt = lowAt + 3 * M * n;
    for (let m = 0; m < M; m++) {
      const j = moving[m];
      const track = take.bones[joints[j]];
      const max = (1 << bits[j]) - 1;
      let lastDropped = -1;
      const before = [0, 0, 0];
      for (let f = 0; f < n; f++) {
        const o = f * 4;
        const l = Math.hypot(track[o], track[o + 1], track[o + 2], track[o + 3]) || 1;
        q[0] = track[o] / l;
        q[1] = track[o + 1] / l;
        q[2] = track[o + 2] / l;
        q[3] = track[o + 3] / l;
        let dropped = 0;
        for (let i = 1; i < 4; i++) if (Math.abs(q[i]) > Math.abs(q[dropped])) dropped = i;
        const sign = q[dropped] < 0 ? -1 : 1;
        block[m * n + f] = dropped;
        if (dropped !== lastDropped) before[0] = before[1] = before[2] = 0;
        let c = 0;
        for (let i = 0; i < 4; i++) {
          if (i === dropped) continue;
          const v = (q[i] * sign) / Math.SQRT1_2;
          const stored = Math.min(max, Math.max(0, Math.round(((v + 1) / 2) * max)));
          const folded = fold(stored, before[c]);
          block[lowAt + (c * M + m) * n + f] = folded & 0xff;
          block[highAt + (c * M + m) * n + f] = folded >> 8;
          before[c] = stored;
          c += 1;
        }
        lastDropped = dropped;
      }
    }
    // The root path: per axis, whole steps from its first frame, each frame's difference
    // from the one before (a body never moves 1.6 m in a frame, so 16 bits hold it).
    const rootAt = highAt + 3 * M * n;
    const start = [take.root[0], take.root[1], take.root[2]];
    for (let i = 0; i < 3; i++) {
      let before = 0;
      for (let f = 0; f < n; f++) {
        const steps = Math.round((take.root[f * 3 + i] - start[i]) / ROOT_STEP_M);
        if (Math.abs(steps - before) > 0x7fff)
          throw new Error(`motion: take ${take.name} has a root that jumps at frame ${String(f)}`);
        const folded = fold(steps & 0xffff, before & 0xffff);
        block[rootAt + i * n + f] = folded & 0xff;
        block[rootAt + (3 + i) * n + f] = folded >> 8;
        before = steps;
      }
    }
    if (take.contacts) {
      const contactsAt = rootAt + 6 * n;
      const sides = [take.contacts.left, take.contacts.right];
      for (let k = 0; k < 2; k++) {
        if (sides[k].length !== n)
          throw new Error(
            `motion: take ${take.name} has contacts that are not ${String(n)} values`,
          );
        for (let f = 0; f < n; f++)
          block[contactsAt + k * n + f] = Math.round(
            Math.min(1, Math.max(0, sides[k][f] || 0)) * 255,
          );
      }
    }
    // The other tracks: the 32-bit ones first (each on a multiple of 4 bytes), then the bytes.
    tracks.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'f32' ? -1 : 1));
    const blockView = new DataView(block.buffer);
    let trackAt = tracksAt;
    for (const track of tracks) {
      if (track.kind === 'u8') {
        for (let f = 0; f < n; f++) block[trackAt + f] = track.values[f];
        trackAt += n;
      } else {
        for (let f = 0; f < n; f++) blockView.setFloat32(trackAt + f * 4, track.values[f], true);
        trackAt += n * 4;
      }
    }
    takes.push({
      name: take.name,
      frames: n,
      at,
      offset,
      bytes: size,
      still,
      root: { start, step: ROOT_STEP_M },
      contacts: stated,
      tracks: tracks.map((track) => ({ path: track.path, kind: track.kind })),
      rest,
    });
    blocks.push(block);
    offset += size;
  }

  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source))
    if (key !== 'takes' && key !== 'format' && key !== 'version') rest[key] = value;
  const header: MotionBinaryHeader = {
    format: 'soma-motion-bin',
    version: 1,
    fps,
    joints,
    bits,
    rest,
    takes,
  };
  let text = new TextEncoder().encode(JSON.stringify(header));
  if (text.length % 4 !== 0) {
    const padded = new Uint8Array(text.length + 4 - (text.length % 4)).fill(0x20);
    padded.set(text);
    text = padded;
  }
  const out = new Uint8Array(16 + text.length + offset);
  const view = new DataView(out.buffer);
  view.setUint32(0, MOTION_BINARY_MAGIC, true);
  view.setUint16(4, MOTION_BINARY_VERSION, true);
  view.setUint16(6, 0, true);
  view.setUint32(8, text.length, true);
  view.setUint32(12, offset, true);
  out.set(text, 16);
  let at = 16 + text.length;
  for (const block of blocks) {
    out.set(block, at);
    at += block.length;
  }
  return out;
}

/**
 * Where a take's other tracks start in its block, and the block's whole length.
 *
 * @param take The take, as the header states it.
 * @param joints How many joints the set has.
 * @returns The offsets, bytes.
 */
function blockLayout(take: MotionBinaryTake, joints: number): { tracksAt: number; size: number } {
  const n = take.frames;
  const M = joints - (Array.isArray(take.still) ? take.still.length : 0);
  const tracksAt = Math.ceil((M * n * 7 + n * 6 + (take.contacts ? n * 2 : 0)) / 4) * 4;
  let bytes = 0;
  for (const track of Array.isArray(take.tracks) ? take.tracks : [])
    bytes += track.kind === 'u8' ? n : n * 4;
  return { tracksAt, size: Math.ceil((tracksAt + bytes) / 4) * 4 };
}

/** A binary set's header as read, with where its takes end in the file. */
export interface MotionBinaryIndex {
  readonly header: MotionBinaryHeader;
  /** Where the body starts in the file, bytes. */
  readonly bodyStart: number;
  /** The whole file's length, bytes. */
  readonly fileBytes: number;
  /** Per take (the header's order): the byte of the file its block ends before. */
  readonly ends: readonly number[];
}

/**
 * Read a binary set's header: what it holds and where each take ends, before (or without)
 * reading any take. A file still arriving can be asked once its first bytes are here.
 *
 * @param bytes The file's bytes from its start.
 * @returns The header, or null while the bytes at hand do not yet hold all of it.
 * @throws {Error} When the bytes are not a binary motion set of this version.
 *
 * @example
 * ```ts
 * import { readMotionBinaryHeader } from 'gameable/animation';
 *
 * const index = readMotionBinaryHeader(bytes);
 * if (index !== null)
 *   console.log(index.header.takes.map((take) => take.name), 'in', index.fileBytes, 'bytes');
 * ```
 */
export function readMotionBinaryHeader(bytes: Uint8Array): MotionBinaryIndex | null {
  if (bytes.length < 16) {
    if (bytes.length >= 4 && !isMotionBinary(bytes))
      throw new Error('motion: not a binary motion set');
    return null;
  }
  if (!isMotionBinary(bytes)) throw new Error('motion: not a binary motion set');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = view.getUint16(4, true);
  if (version !== MOTION_BINARY_VERSION)
    throw new Error(`motion: a binary motion set of version ${String(version)}, not 1`);
  const headerBytes = view.getUint32(8, true);
  const bodyBytes = view.getUint32(12, true);
  if (bytes.length < 16 + headerBytes) return null;
  const header = JSON.parse(
    new TextDecoder().decode(bytes.subarray(16, 16 + headerBytes)),
  ) as Partial<MotionBinaryHeader> | null;
  if (
    !header ||
    header.format !== 'soma-motion-bin' ||
    !Array.isArray(header.joints) ||
    !Array.isArray(header.bits) ||
    !Array.isArray(header.takes) ||
    header.bits.length !== header.joints.length
  )
    throw new Error('motion: a binary motion set with a header that cannot be read');
  const bodyStart = 16 + headerBytes;
  const J = header.joints.length;
  const ends: number[] = [];
  for (const take of header.takes) {
    const size = blockLayout(take, J).size;
    if (
      !Array.isArray(take.still) ||
      !Array.isArray(take.tracks) ||
      !Number.isSafeInteger(take.frames) ||
      take.frames < 1 ||
      take.bytes !== size ||
      take.offset < 0 ||
      take.offset + take.bytes > bodyBytes
    )
      throw new Error(`motion: take ${take.name} does not fit the file it is in`);
    ends.push(bodyStart + take.offset + take.bytes);
  }
  return {
    header: header as MotionBinaryHeader,
    bodyStart,
    fileBytes: bodyStart + bodyBytes,
    ends,
  };
}

/**
 * Read a binary motion set back into the shape its text file parses to, the tracks as
 * typed arrays: hand the result to {@link parseMotionSet}, as you would the parsed text.
 * The takes come in the text file's order, whichever modules are asked for; with only the
 * first bytes of the file at hand, the takes that can be read come in the file's own order
 * (its modules' order: the order they arrive in).
 *
 * @param bytes The file's bytes from its start (all of them, or as many as have arrived).
 * @param options Which takes.
 * @returns The set. Its `takes` is empty when none of those asked for is whole yet.
 * @throws {Error} When the bytes are not a binary motion set, or its header has not all arrived.
 *
 * @example
 * ```ts
 * import { decodeMotionSet, parseMotionSet } from 'gameable/animation';
 *
 * const bytes = new Uint8Array(await (await fetch('/motion/everyday.motion.bin')).arrayBuffer());
 * const walkOnly = parseMotionSet(decodeMotionSet(bytes, { modules: ['idle', 'walk'] }));
 * const everything = parseMotionSet(decodeMotionSet(bytes));
 * console.log(walkOnly.frames, 'of', everything.frames, 'frames');
 * ```
 */
export function decodeMotionSet(
  bytes: Uint8Array,
  options: MotionDecodeOptions = {},
): MotionSetSource {
  const index = readMotionBinaryHeader(bytes);
  if (index === null) throw new Error('motion: the binary motion set has not all arrived');
  const { header, bodyStart, ends } = index;
  const available = Math.min(bytes.length, options.available ?? bytes.length);
  const J = header.joints.length;
  const wanted: { take: MotionBinaryTake; source: MotionTakeSource }[] = [];
  let partial = false;
  for (const [k, take] of header.takes.entries()) {
    const module = typeof take.rest.module === 'string' ? take.rest.module : '';
    if (options.modules !== undefined && !options.modules.includes(module)) continue;
    if (ends[k] > available) {
      partial = true;
      continue;
    }
    const n = take.frames;
    const all = new Float32Array(J * n * 4);
    const isStill = new Uint8Array(J);
    for (const [j, x, y, z, w] of take.still) {
      isStill[j] = 1;
      const l = Math.hypot(x, y, z, w) || 1;
      for (let f = 0; f < n; f++) {
        const o = (j * n + f) * 4;
        all[o] = x / l;
        all[o + 1] = y / l;
        all[o + 2] = z / l;
        all[o + 3] = w / l;
      }
    }
    const M = J - take.still.length;
    const start = bodyStart + take.offset;
    const lowAt = start + M * n;
    const highAt = lowAt + 3 * M * n;
    let m = 0;
    for (let j = 0; j < J; j++) {
      if (isStill[j] === 1) continue;
      const max = (1 << header.bits[j]) - 1;
      let lastDropped = -1;
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let px = 0;
      let py = 0;
      let pz = 0;
      let pw = 0;
      const l0 = lowAt + m * n;
      const l1 = lowAt + (M + m) * n;
      const l2 = lowAt + (2 * M + m) * n;
      const h0 = highAt + m * n;
      const h1 = highAt + (M + m) * n;
      const h2 = highAt + (2 * M + m) * n;
      for (let f = 0; f < n; f++) {
        const dropped = bytes[start + m * n + f] & 3;
        if (dropped !== lastDropped) b0 = b1 = b2 = 0;
        b0 = unfold(bytes[l0 + f] | (bytes[h0 + f] << 8), b0);
        b1 = unfold(bytes[l1 + f] | (bytes[h1 + f] << 8), b1);
        b2 = unfold(bytes[l2 + f] | (bytes[h2 + f] << 8), b2);
        lastDropped = dropped;
        const a = ((b0 / max) * 2 - 1) * Math.SQRT1_2;
        const b = ((b1 / max) * 2 - 1) * Math.SQRT1_2;
        const c = ((b2 / max) * 2 - 1) * Math.SQRT1_2;
        const d = Math.sqrt(Math.max(0, 1 - a * a - b * b - c * c));
        let x: number;
        let y: number;
        let z: number;
        let w: number;
        if (dropped === 0) {
          x = d;
          y = a;
          z = b;
          w = c;
        } else if (dropped === 1) {
          x = a;
          y = d;
          z = b;
          w = c;
        } else if (dropped === 2) {
          x = a;
          y = b;
          z = d;
          w = c;
        } else {
          x = a;
          y = b;
          z = c;
          w = d;
        }
        // (the same side of the sphere as the frame before: a track never flips its sign)
        if (f > 0 && x * px + y * py + z * pz + w * pw < 0) {
          x = -x;
          y = -y;
          z = -z;
          w = -w;
        }
        const o = (j * n + f) * 4;
        all[o] = px = x;
        all[o + 1] = py = y;
        all[o + 2] = pz = z;
        all[o + 3] = pw = w;
      }
      m += 1;
    }
    const bones: Record<string, Float32Array> = {};
    for (let j = 0; j < J; j++) bones[header.joints[j]] = all.subarray(j * n * 4, (j + 1) * n * 4);
    const rootAt = highAt + 3 * M * n;
    const root = new Float32Array(n * 3);
    for (let i = 0; i < 3; i++) {
      let steps = 0;
      for (let f = 0; f < n; f++) {
        const stored = bytes[rootAt + i * n + f] | (bytes[rootAt + (3 + i) * n + f] << 8);
        steps += (stored >>> 1) ^ -(stored & 1);
        root[f * 3 + i] = take.root.start[i] + take.root.step * steps;
      }
    }
    let contacts: { left: Float32Array; right: Float32Array } | null = null;
    if (take.contacts) {
      const contactsAt = rootAt + 6 * n;
      const left = new Float32Array(n);
      const right = new Float32Array(n);
      for (let f = 0; f < n; f++) {
        left[f] = bytes[contactsAt + f] / 255;
        right[f] = bytes[contactsAt + n + f] / 255;
      }
      contacts = { left, right };
    }
    const source: MotionTakeSource & Record<string, unknown> = {
      ...(take.rest as Partial<MotionTakeSource>),
      name: take.name,
      fps: typeof take.rest.fps === 'number' ? take.rest.fps : header.fps,
      frames: n,
      bones,
      root,
      ...(contacts ? { contacts } : {}),
    };
    // The other tracks, back where the text file has them.
    let trackAt = start + blockLayout(take, J).tracksAt;
    for (const track of take.tracks) {
      let values: Uint8Array | Float32Array;
      if (track.kind === 'u8') {
        values = bytes.slice(trackAt, trackAt + n);
        trackAt += n;
      } else {
        values = new Float32Array(n);
        const view = new DataView(bytes.buffer, bytes.byteOffset + trackAt, n * 4);
        for (let f = 0; f < n; f++) values[f] = view.getFloat32(f * 4, true);
        trackAt += n * 4;
      }
      if (track.path.length === 1) source[track.path[0]] = values;
      else {
        const group = (source[track.path[0]] ?? {}) as Record<string, unknown>;
        group[track.path[1]] = values;
        source[track.path[0]] = group;
      }
    }
    wanted.push({ take, source });
  }
  // Every take asked for is here: the text file's order. Some still to arrive: the file's
  // own order (its modules'), which is the order they arrive in.
  if (!partial) wanted.sort((a, b) => a.take.at - b.take.at);
  return {
    ...(header.rest as Partial<MotionSetSource>),
    format: 'soma-motion',
    version: 1,
    takes: wanted.map((each) => each.source),
  };
}

/**
 * A motion set's file as its text parses, whichever form the file is in: the compact binary
 * unpacked, or the studio's text parsed. Not yet packed: hand `source` to
 * {@link parseMotionSet} (or lay one set's takes over another's first).
 *
 * @param bytes The whole file.
 * @param options Which parts: `modules` as the parser keeps them (a set asked for whole is
 *   read without its `actions` part; a binary set's takes that are not kept are not unpacked).
 * @returns The set as its file states it, and whether the file was the binary.
 * @throws {Error} When the bytes are neither form.
 *
 * @example
 * ```ts
 * import { parseMotionSet, readMotionSource } from 'gameable/animation';
 *
 * const { source, binary } = readMotionSource(new Uint8Array(await response.arrayBuffer()));
 * console.log(binary, source.takes.map((take) => take.module));
 * const data = parseMotionSet(source);
 * ```
 */
export function readMotionSource(
  bytes: Uint8Array,
  options: MotionDecodeOptions = {},
): { source: MotionSetSource; binary: boolean } {
  if (isMotionBinary(bytes)) {
    let modules = options.modules;
    if (modules === undefined) {
      // Every part but the actions, as the parser keeps: those takes are not unpacked at all.
      const index = readMotionBinaryHeader(bytes);
      if (index === null) throw new Error('motion: the binary motion set has not all arrived');
      const parts = new Set<string>(['']);
      for (const take of index.header.takes)
        if (typeof take.rest.module === 'string' && take.rest.module !== 'actions')
          parts.add(take.rest.module);
      modules = [...parts];
    } else if (!modules.includes('')) modules = [...modules, ''];
    return { source: decodeMotionSet(bytes, { ...options, modules }), binary: true };
  }
  return {
    source: JSON.parse(new TextDecoder().decode(bytes)) as MotionSetSource,
    binary: false,
  };
}

/**
 * Read a motion set from the bytes of its file, whichever form the file is in: the compact
 * binary (`soma-motion-bin`) or the studio's text (`soma-motion` JSON).
 *
 * @param bytes The whole file.
 * @param parse {@link parseMotionSet} (handed in so this module stays free of the table's code).
 * @param options Which parts of the set: `modules` is handed to the parser too, and, as the
 *   parser does, a set asked for whole is read without its `actions` part (a binary set's
 *   takes that are not kept are not even unpacked).
 * @returns The packed set, and the set as its file states it (the text file's own fields:
 *   its modules, its actions, what it stands on), for whatever else reads them.
 * @throws {Error} When the bytes are neither, or no take can be read.
 *
 * @example
 * ```ts
 * import { parseMotionBytes, parseMotionSet } from 'gameable/animation';
 *
 * const response = await fetch('/motion/everyday.motion.bin'); // or a .json
 * const { data, binary } = parseMotionBytes(new Uint8Array(await response.arrayBuffer()), parseMotionSet);
 * console.log(data.name, data.frames, binary ? 'from the binary' : 'from the text');
 * ```
 */
export function parseMotionBytes(
  bytes: Uint8Array,
  parse: (value: unknown, options?: { modules?: readonly string[] }) => MotionData,
  options: MotionDecodeOptions = {},
): { data: MotionData; source: MotionSetSource; binary: boolean } {
  const kept = options.modules ? { modules: options.modules } : {};
  const { source, binary } = readMotionSource(bytes, options);
  return { data: parse(source, kept), source, binary };
}
