/**
 * The microphone hears from the press. Without this, a published character on a phone receives no speech to text: no
 * audio indication and nothing goes through, while typing works.
 *
 * voxy 0.1.0 judges speech with its model in a worker made at the press: a 67 MB script (the model's runtime with its
 * wasm inside, about 22 MB as the site sends it) fetched, parsed and built before the worker says `ready`. Until then
 * every 32 ms of sound waits in a queue: nothing is judged, the waveform (drawn from the judged frames) stays flat and
 * no line is sent. Its own loudness detector takes over only when the worker fails, never while it is slow; on a phone
 * the wait is the whole download, and longer.
 *
 * Here voxy's own loudness detector judges from the first frame, and its model takes over the moment the worker says it
 * is ready. Nothing waits for the model. One behaviour on every device: on a computer whose worker is ready in a few
 * seconds the loudness detector simply hands over sooner.
 *
 * It reaches into voxy 0.1.0's engine (`pipeline.vadEngine`); a voxy that has none of it is left as it is (the change
 * belongs in voxy itself: its loudness until the model is ready, never a queue).
 */

/** What of voxy 0.1.0's engine this uses. */
interface VadEngineLike {
  fallbackMode: boolean;
  workerReady: boolean;
  worker: Worker | null;
  activateFallback(): void;
  resetNoiseFloor?(): void;
}

/** A capture as this reaches into it. */
interface CaptureLike {
  start(): Promise<void>;
  pipeline?: { vadEngine?: unknown };
}

/** Whether voxy's engine is the one this knows. */
function engineOf(capture: CaptureLike): VadEngineLike | null {
  const engine = capture.pipeline?.vadEngine as Partial<VadEngineLike> | null | undefined;
  if (
    !engine ||
    typeof engine.fallbackMode !== 'boolean' ||
    typeof engine.workerReady !== 'boolean' ||
    typeof engine.activateFallback !== 'function'
  )
    return null;
  return engine as VadEngineLike;
}

/**
 * Make a capture hear from its first frame: once it has started, voxy's loudness detector judges at once, and its model
 * takes over when its worker is ready.
 *
 * @param capture A voxy capture, before its start.
 * @returns Whether this voxy is one this knows (false: left as it is).
 */
export function hearAtOnce(capture: object): boolean {
  const own = capture as CaptureLike;
  if (typeof own.start !== 'function' || !own.pipeline || !('vadEngine' in own.pipeline))
    return false;
  const start = own.start.bind(capture);
  own.start = async (): Promise<void> => {
    await start();
    const engine = engineOf(own);
    // (a refused microphone or a start stopped part-way: no engine, nothing to do; a model already ready: nothing either)
    if (!engine || engine.workerReady || engine.fallbackMode) return;
    const worker = engine.worker;
    // the loudness from now on, the frames that came first judged too
    engine.activateFallback();
    if (!worker) return;
    // the model when it is ready: voxy's own handler marks the worker ready, this lets it judge from the next frame, and
    // drops the noise floor the loudness learnt (it took quiet speech for the room and would silence what the model hears)
    const ready = (event: MessageEvent<{ type?: unknown }>): void => {
      if (event.data?.type !== 'ready') return;
      worker.removeEventListener('message', ready);
      if (engine.worker === worker) {
        engine.fallbackMode = false;
        engine.resetNoiseFloor?.();
      }
    };
    worker.addEventListener('message', ready);
  };
  return true;
}

/**
 * The microphone's own small files, fetched with the page so a press waits on nothing from the line (voice talking
 * must work at once, every time): voxy's code (about 33 KB, imported by the page at
 * the press) and its noise filter (126 KB, fetched and set up by voxy before it connects the microphone). On a weak line
 * those were round trips between the press and the first frame heard. The model's worker is not among them: voxy makes
 * it at the press, and nothing waits for it any more (`hearAtOnce`).
 *
 * @param noiseFilterUrl The noise filter's address, as the page gives it to voxy.
 * @param fetchFile The page's fetch (a test's stand-in).
 * @returns Once both of voxy's modules are in and the filter is in the browser's cache (or could not be had: the press
 *   then fetches it as before).
 */
export async function readyHearing(
  noiseFilterUrl: string,
  fetchFile: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<void> {
  await Promise.all([
    import('@getgameable/voxy/core').catch(() => undefined),
    import('@getgameable/voxy').catch(() => undefined),
    fetchFile(noiseFilterUrl)
      .then((response) => response.arrayBuffer())
      .catch(() => undefined),
  ]);
}
