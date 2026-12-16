/**
 * A big `soma-clips` file read off the page's thread (on the page's thread, the shared clip pack, 16.9 MB of JSON,
 * held the page 119 ms in `JSON.parse` and 117 ms more turning its numbers into tracks, in two blocks, before a
 * character could stand). A worker parses it and makes each clip's bone and root tracks `Float32Array`s, moved back to
 * the page, not copied; the page then reads it a clip at a time (`parseSomaClipsSliced`). Where the page can make no
 * worker, it is parsed on the page, as before.
 */

/** The worker's whole program, as text: it imports nothing. */
function clipFileWorkerMain(): void {
  const scope = self as unknown as {
    onmessage: ((event: MessageEvent<{ id: number; bytes: ArrayBuffer }>) => void) | null;
    postMessage(message: unknown, transfer?: Transferable[]): void;
  };
  scope.onmessage = (event) => {
    const { id, bytes } = event.data;
    try {
      const value = JSON.parse(new TextDecoder().decode(bytes)) as { clips?: unknown };
      const moved: ArrayBuffer[] = [];
      // a list of numbers becomes a Float32Array (what the page makes of it anyway); anything else is left for the
      // page's reading to refuse
      const typed = (v: unknown): unknown => {
        if (!Array.isArray(v) || !v.every((x) => typeof x === 'number')) return v;
        const f = Float32Array.from(v);
        moved.push(f.buffer);
        return f;
      };
      if (Array.isArray(value.clips))
        for (const raw of value.clips as unknown[]) {
          if (!raw || typeof raw !== 'object') continue;
          const c = raw as { bones?: unknown; root?: unknown };
          if (c.bones && typeof c.bones === 'object') {
            const bones = c.bones as Record<string, unknown>;
            for (const joint of Object.keys(bones)) bones[joint] = typed(bones[joint]);
          }
          c.root = typed(c.root);
        }
      scope.postMessage({ id, value }, moved);
    } catch (error) {
      scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
    }
  };
}

let worker: Worker | null | undefined;
let next = 1;
const waiting = new Map<
  number,
  { resolve: (v: unknown) => void; reject: (e: Error) => void; retryOnPage: () => void }
>();

/** The page's clip file worker, made once; null where the page cannot make one. */
function clipWorker(): Worker | null {
  if (worker !== undefined) return worker;
  worker = null;
  if (
    typeof Worker === 'undefined' ||
    typeof Blob === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  )
    return null;
  try {
    const url = URL.createObjectURL(
      new Blob([`(${clipFileWorkerMain.toString()})();`], { type: 'text/javascript' }),
    );
    const made = new Worker(url, { name: 'aosrig-clip-file' });
    made.onmessage = (event: MessageEvent<{ id: number; value?: unknown; error?: string }>) => {
      const waiter = waiting.get(event.data.id);
      waiting.delete(event.data.id);
      if (!waiter) return;
      if (event.data.error !== undefined) waiter.reject(new Error(event.data.error));
      else waiter.resolve(event.data.value);
    };
    const retryWaitingOnPage = (): void => {
      worker = null;
      made.terminate();
      for (const waiter of waiting.values()) waiter.retryOnPage();
      waiting.clear();
    };
    made.onerror = retryWaitingOnPage;
    made.onmessageerror = retryWaitingOnPage;
    worker = made;
  } catch {
    worker = null;
  }
  return worker;
}

/**
 * A `soma-clips` file's JSON, parsed off the page's thread where the page can make a worker, its tracks typed there.
 * The worker receives a transferable copy so the original bytes can be read on the page if the worker fails.
 *
 * @param bytes The file.
 * @returns The parsed file, for `parseSomaClipsSliced`.
 */
export function parseClipFileOffThread(bytes: Uint8Array): Promise<unknown> {
  const w = clipWorker();
  const onPage = (): unknown => JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  if (!w) return Promise.resolve().then(onPage);
  const id = next++;
  const copy = new Uint8Array(bytes);
  return new Promise<unknown>((resolve, reject) => {
    const retryOnPage = (): void => {
      Promise.resolve().then(onPage).then(resolve, reject);
    };
    waiting.set(id, { resolve, reject, retryOnPage });
    try {
      w.postMessage({ id, bytes: copy.buffer }, [copy.buffer]);
    } catch {
      waiting.delete(id);
      retryOnPage();
    }
  });
}
