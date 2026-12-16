/**
 * A package file's SHA-256, worked out off the page thread.
 *
 * The browser's `crypto.subtle.digest` holds the page thread for the whole hash: 137 ms for a
 * 150 MB file in Edge (measured in the page), about 1.1 GB/s. A character's package is
 * hash-checked file by file as it loads, so Millennial's seven spent 1.1 to 1.7 s of the page's time
 * in it, with or without WebGPU, while frames and the other characters' builds waited.
 *
 * Where the page can make a worker, a big file's bytes go to one shared worker and come back
 * transferred (no copy, no second copy in memory), and the caller goes on with the bytes it is
 * given back: the ones it passed are detached. Small files, a page without workers (tests) and a
 * worker that has not answered its first message are hashed in place, as before.
 */

/** Below this many bytes a file is hashed in place: the trip to the worker costs more. */
export const HASH_IN_PLACE_BYTES = 1 << 20;

/** A file hashed, and its bytes to go on with. */
export interface HashedFile {
  /** 64 hex characters. */
  readonly hex: string;
  /** The file's bytes: the same as passed, or the same contents back from the worker. */
  readonly bytes: Uint8Array;
}

/**
 * Hex of a digest.
 *
 * @param digest The digest's bytes.
 * @returns Two hex characters a byte.
 */
function hexOf(digest: ArrayBuffer): string {
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Hash in place.
 *
 * @param bytes The file.
 * @returns The hash and the same bytes.
 */
async function hashInPlace(bytes: Uint8Array): Promise<HashedFile> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return { hex: hexOf(digest), bytes };
}

/** What the worker answers: the hash (or why not) and the bytes back. */
interface HashReply {
  readonly id: number;
  readonly hex: string | null;
  readonly error?: string;
  readonly buffer: ArrayBuffer;
}

/**
 * The worker's code: digest the bytes it is sent, hand them back. Self-contained (it runs as text).
 *
 * @param self The worker's scope.
 * @returns Nothing.
 */
function hashWorkerMain(self: {
  onmessage:
    | ((e: { data: { id: number; buffer: ArrayBuffer; offset: number; length: number } }) => void)
    | null;
  postMessage(m: unknown, transfer: Transferable[]): void;
}): void {
  self.onmessage = (e) => {
    const { id, buffer, offset, length } = e.data;
    crypto.subtle.digest('SHA-256', new Uint8Array(buffer, offset, length)).then(
      (digest) => {
        let hex = '';
        for (const b of new Uint8Array(digest)) hex += b.toString(16).padStart(2, '0');
        self.postMessage({ id, hex, buffer }, [buffer]);
      },
      (error: unknown) => {
        self.postMessage({ id, hex: null, error: String(error), buffer }, [buffer]);
      },
    );
  };
}

/**
 * The worker's code as text: its loop, started on `self`.
 *
 * @returns JavaScript for a `Blob` worker.
 */
export function hashWorkerSource(): string {
  return `const hashWorkerMain = ${hashWorkerMain.toString()};\nhashWorkerMain(self);`;
}

/** The page's one hashing worker: made on first use, used once it has answered a first message. */
interface HashWorker {
  readonly worker: Worker;
  ready: boolean;
  broken: boolean;
  next: number;
  readonly waiting: Map<number, { resolve: (r: HashReply) => void; reject: (e: Error) => void }>;
}

let shared: HashWorker | null | undefined;

/**
 * The page's hashing worker, or null where there is none (yet).
 *
 * @returns The worker once it has answered, else null.
 */
/** Make the page's hashing worker now, ahead of the first file that needs it (it answers a first message before it is
 * used: a file hashed before that is hashed on the page thread, 0.1 s for a 1.57 M-point character's points). */
export function warmHashWorker(): void {
  hashWorker();
}

function hashWorker(): HashWorker | null {
  if (shared === undefined) {
    shared = null;
    const g = globalThis as {
      Worker?: typeof Worker;
      Blob?: typeof Blob;
      URL?: { createObjectURL?(blob: Blob): string };
    };
    if (typeof g.Worker !== 'function' || typeof g.Blob !== 'function' || !g.URL?.createObjectURL)
      return null;
    try {
      const source = hashWorkerSource();
      const worker = new g.Worker(
        g.URL.createObjectURL(new g.Blob([source], { type: 'text/javascript' })),
      );
      const made: HashWorker = {
        worker,
        ready: false,
        broken: false,
        next: 1,
        waiting: new Map(),
      };
      worker.onmessage = (event: MessageEvent<HashReply>) => {
        if (event.data.id === 0) {
          made.ready = true;
          return;
        }
        const waiter = made.waiting.get(event.data.id);
        made.waiting.delete(event.data.id);
        waiter?.resolve(event.data);
      };
      worker.onerror = () => {
        // A worker that fails hashes nothing more; what it held fails its load rather than hang.
        made.broken = true;
        made.ready = false;
        for (const waiter of made.waiting.values())
          waiter.reject(new Error('aosrig-splat: the file hashing worker failed'));
        made.waiting.clear();
      };
      // The first message proves the worker runs; until it answers, files are hashed in place.
      const probe = new ArrayBuffer(1);
      worker.postMessage({ id: 0, buffer: probe, offset: 0, length: 1 }, [probe]);
      shared = made;
    } catch {
      shared = null;
    }
  }
  return shared && shared.ready && !shared.broken ? shared : null;
}

/**
 * A file's SHA-256 as hex, off the page thread for a big file where the page can make a worker.
 * Go on with the returned `bytes`: the ones passed may have been moved to the worker and back.
 *
 * @param bytes The file.
 * @returns The hash and the bytes to go on with.
 * @example
 * ```ts
 * const hashed = await sha256Of(await fetchBytes(src));
 * if (hashed.hex !== want) throw new Error('hash mismatch');
 * files.set(name, hashed.bytes);
 * ```
 */
export async function sha256Of(bytes: Uint8Array): Promise<HashedFile> {
  // Only a file that owns its whole buffer goes: moving a buffer moves every view of it.
  const owns =
    bytes.buffer instanceof ArrayBuffer &&
    bytes.byteOffset === 0 &&
    bytes.byteLength === bytes.buffer.byteLength;
  const worker = owns && bytes.byteLength >= HASH_IN_PLACE_BYTES ? hashWorker() : null;
  if (!worker) return hashInPlace(bytes);
  const id = worker.next++;
  const buffer = bytes.buffer as ArrayBuffer;
  const length = bytes.byteLength;
  const reply = await new Promise<HashReply>((resolve, reject) => {
    worker.waiting.set(id, { resolve, reject });
    worker.worker.postMessage({ id, buffer, offset: 0, length }, [buffer]);
  });
  const back = new Uint8Array(reply.buffer, 0, length);
  if (reply.hex === null) return hashInPlace(back);
  return { hex: reply.hex, bytes: back };
}

/**
 * A file's SHA-256 as hex, hashed in place (the bytes stay where they are).
 *
 * @param bytes The file.
 * @returns 64 hex characters.
 */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return (await hashInPlace(bytes)).hex;
}
