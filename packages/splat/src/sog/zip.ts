/**
 * The smallest zip reader a SOG needs: the central directory, stored entries as views, deflated
 * entries through the platform's own `DecompressionStream('deflate-raw')` (every evergreen
 * browser and node 18+). No Zip64, no encryption, no data-descriptor guessing: the central
 * directory carries every size, so a local header is only read for where its data starts.
 *
 * Read from PlayCanvas 2.22's `framework/parsers/sog-bundle.js` (`parseZipArchive`), which
 * reads the same files the same way.
 */

/** End of central directory record signature, `PK\5\6`. */
const EOCD_SIGNATURE = 0x06054b50;
/** Central directory file header signature, `PK\1\2`. */
const CDR_SIGNATURE = 0x02014b50;
/** Local file header signature, `PK\3\4`. */
const LFH_SIGNATURE = 0x04034b50;
/** The fixed part of the end record. */
const EOCD_SIZE = 22;
/** The longest comment a zip may carry after its end record. */
const MAX_COMMENT = 0xffff;

/** One entry of a zip, before inflation. */
export interface ZipEntry {
  /** The entry's path inside the archive, `/`-separated. */
  readonly name: string;
  /** 0 = stored, 8 = deflate. */
  readonly method: number;
  /** The entry's bytes as stored (a view into the archive, not a copy). */
  readonly data: Uint8Array;
  /** Size after inflation. */
  readonly size: number;
}

/** Thrown for anything that is not a zip this reader can open. */
export class ZipError extends Error {
  /**
   * Build a zip error.
   *
   * @param message What is wrong with the archive.
   */
  constructor(message: string) {
    super(`@gameable/splat: ${message}`);
    this.name = 'ZipError';
  }
}

/**
 * Whether the bytes start like a zip (a local file header).
 *
 * @param bytes At least the first four bytes.
 * @returns True for `PK\3\4`.
 */
export function isZip(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

/**
 * Find the end of central directory record, allowing for a trailing comment.
 *
 * @param view The whole archive.
 * @returns Its byte offset, or -1.
 */
function findEndRecord(view: DataView): number {
  const last = view.byteLength - EOCD_SIZE;
  const first = Math.max(0, last - MAX_COMMENT);
  for (let offset = last; offset >= first; offset -= 1) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) return offset;
  }
  return -1;
}

/**
 * List a zip's entries from its central directory.
 *
 * @param bytes The whole archive.
 * @returns Every entry, in directory order; stored entries' `data` are views into `bytes`.
 * @throws {ZipError} When the archive is truncated, Zip64 or malformed.
 */
export function listZip(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEndRecord(view);
  if (end < 0) throw new ZipError('not a zip: no end of central directory record');
  const entries = view.getUint16(end + 10, true);
  const directorySize = view.getUint32(end + 12, true);
  const directoryOffset = view.getUint32(end + 16, true);
  if (directoryOffset === 0xffffffff || directorySize === 0xffffffff || entries === 0xffff) {
    throw new ZipError('Zip64 archives are not supported');
  }
  if (directoryOffset + directorySize > bytes.byteLength) {
    throw new ZipError('the central directory runs past the end of the file (truncated?)');
  }

  const decoder = new TextDecoder();
  const result: ZipEntry[] = [];
  let offset = directoryOffset;
  for (let i = 0; i < entries; i += 1) {
    if (view.getUint32(offset, true) !== CDR_SIGNATURE) {
      throw new ZipError(`central directory entry ${String(i)} has no signature`);
    }
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;

    if (
      localOffset + 30 > bytes.byteLength ||
      view.getUint32(localOffset, true) !== LFH_SIGNATURE
    ) {
      throw new ZipError(`entry "${name}" has no local header`);
    }
    const dataStart =
      localOffset +
      30 +
      view.getUint16(localOffset + 26, true) +
      view.getUint16(localOffset + 28, true);
    if (dataStart + compressedSize > bytes.byteLength) {
      throw new ZipError(`entry "${name}" runs past the end of the file (truncated?)`);
    }
    result.push({
      name,
      method,
      data: bytes.subarray(dataStart, dataStart + compressedSize),
      size,
    });
  }
  return result;
}

/**
 * Inflate a raw deflate stream with the platform's decompressor.
 *
 * @param data The compressed bytes.
 * @returns The inflated bytes.
 */
export async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Open a zip into a map of name to bytes, inflating what is deflated.
 *
 * @param bytes The whole archive.
 * @param wanted Only these names (all when omitted); the rest are neither inflated nor kept.
 * @returns Entry name to its bytes (stored entries are views into `bytes`).
 * @throws {ZipError} When the archive is malformed or uses a method other than stored/deflate.
 */
export async function readZip(
  bytes: Uint8Array,
  wanted?: (name: string) => boolean,
): Promise<Map<string, Uint8Array>> {
  const files = new Map<string, Uint8Array>();
  const pending: Promise<void>[] = [];
  for (const entry of listZip(bytes)) {
    if (entry.name.endsWith('/')) continue;
    if (wanted !== undefined && !wanted(entry.name)) continue;
    if (entry.method === 0) {
      files.set(entry.name, entry.data);
    } else if (entry.method === 8) {
      pending.push(
        inflateRaw(entry.data).then((inflated) => {
          files.set(entry.name, inflated);
        }),
      );
    } else {
      throw new ZipError(
        `entry "${entry.name}" uses compression method ${String(entry.method)}; only stored (0) ` +
          'and deflate (8) are read',
      );
    }
  }
  await Promise.all(pending);
  return files;
}
