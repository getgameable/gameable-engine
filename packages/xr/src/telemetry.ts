/**
 * The headset-to-desk log: no cable, the page itself sends what the desk cannot see. Every few seconds a snapshot
 * (the session's state, the frame budget split, the frames a second, each eye's drawing size, the framebuffer
 * scale, the levers in force, the browser string, every input source, the head's place) and, between them, every
 * event (select, squeeze, buttons, input sources arriving, panel presses, errors and warnings) go as JSON to an
 * address on the page's own origin (`POST`), one line each. A test server appends them to a file by the hour.
 */
import { Vector2 } from 'three/webgpu';

import { readGpuMs } from './readout.js';
import type { Quaternion, Vector3, WebGPURenderer } from 'three/webgpu';

/** Where and how often the log goes. */
export interface XrTelemetryOptions {
  /** The address, on the page's own origin (`/xr-log`). */
  readonly url: string;
  /** Seconds between snapshots. Default 3. */
  readonly everySeconds?: number;
  /** A word for the page (`hall`, `visit`), in every line. */
  readonly page?: string;
  /** Anything else the page wants in each snapshot (the characters' sort stats). */
  readonly extra?: () => Record<string, unknown>;
}

/** What the module gives the log to read. */
export interface XrTelemetrySources {
  engine: () => {
    renderer: WebGPURenderer;
    frameTiming: { updateMs: number; renderMs: number; totalMs: number } | null;
  };
  state: () => Record<string, unknown>;
  session: () => XRSession | null;
}

/** The log. */
export interface XrTelemetry {
  /** Begin: the error hooks, the timer. */
  start(): void;
  /** Note an event now; it goes with the next snapshot (or the flush on leaving). */
  event(kind: string, data: Record<string, unknown>): void;
  /** Each presenting frame: the head and the frame times, folded into the next snapshot. */
  frame(headPos: Vector3, headQuat: Quaternion): void;
  /** Watch a session's own events (input sources arriving, visibility, end). */
  watchSession(session: XRSession, mode: string): void;
  /** Send what is pending now. */
  flush(): void;
  /** End: the hooks off, the last lines sent. */
  stop(): void;
}

/**
 * Make the log.
 *
 * @param options Where and how often.
 * @param sources What to read.
 * @returns The log, not started.
 * @example
 * ```ts
 * import { createTelemetry } from 'gameable/xr';
 *
 * const log = createTelemetry({ url: '/xr-log', page: 'hall' }, sources);
 * log.start();
 * log.event('note', { words: 'hello' });
 * ```
 */
export function createTelemetry(options: XrTelemetryOptions, sources: XrTelemetrySources): XrTelemetry {
  const everyMs = Math.max(500, (options.everySeconds ?? 3) * 1000);
  const started = Date.now();
  let seq = 0;
  let pending: Record<string, unknown>[] = [];
  let timer: ReturnType<typeof setInterval> | null = null;
  let lastGpuMs: number | null = null;
  // Frame times since the last snapshot.
  const acc = { frames: 0, update: 0, render: 0, total: 0, worst: 0 };
  const head = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  const drawingSize = new Vector2();
  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);
  const cleanups: (() => void)[] = [];

  const base = (): Record<string, unknown> => ({
    t: new Date().toISOString(),
    sinceStartS: Math.round((Date.now() - started) / 100) / 10,
    seq: seq++,
    page: options.page ?? location.pathname,
  });

  // The outbox: lines wait in memory (and in the tab's storage) until the desk answers; a send that fails is
  // tried again at the next flush, and the first send that succeeds after failures carries a line saying how
  // long the desk was silent. The log never breaks the page.
  const outboxKey = `xr-log-outbox:${options.page ?? location.pathname}`;
  let outbox: Record<string, unknown>[][] = [];
  try {
    const saved = sessionStorage.getItem(outboxKey);
    const lines = saved ? (JSON.parse(saved) as Record<string, unknown>[]) : [];
    if (lines.length > 0) outbox.push(lines);
  } catch {
    outbox = [];
  }
  let failedSince: number | null = null;
  let failures = 0;
  let sending = false;
  const persist = (): void => {
    try {
      const flat = outbox.flat();
      if (flat.length === 0) sessionStorage.removeItem(outboxKey);
      else sessionStorage.setItem(outboxKey, JSON.stringify(flat.slice(-1500)));
    } catch {
      // storage full or absent: the memory copy stands
    }
  };
  const post = async (lines: Record<string, unknown>[]): Promise<boolean> => {
    const body = JSON.stringify(lines);
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      ctrl.abort();
    }, 8000);
    try {
      const r = await fetch(options.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        // keepalive bodies are capped at 64 KB by the browser: only small batches ask for it
        keepalive: body.length < 60_000,
        signal: ctrl.signal,
      });
      return r.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  };
  const drain = async (): Promise<void> => {
    if (sending) return;
    sending = true;
    try {
      while (outbox.length > 0) {
        const batch = outbox[0];
        if (await post(batch)) {
          outbox.shift();
          persist();
          if (failedSince !== null) {
            const silentForS = Math.round((Date.now() - failedSince) / 1000);
            const tries = failures;
            failedSince = null;
            failures = 0;
            outbox.unshift([{ ...base(), kind: 'log-resent', silentForS, failedSends: tries, linesWaiting: outbox.flat().length }]);
            persist();
          }
        } else {
          if (failedSince === null) failedSince = Date.now();
          failures += 1;
          break;
        }
      }
    } finally {
      sending = false;
    }
  };
  const send = (lines: Record<string, unknown>[], beacon = false): void => {
    if (lines.length === 0) return;
    outbox.push(lines);
    persist();
    try {
      if (beacon && typeof navigator.sendBeacon === 'function' && !sending) {
        // The page is going: one beacon with everything waiting; what it took is forgotten, the rest stays stored.
        const all = outbox.flat();
        const body = JSON.stringify(all);
        if (body.length < 60_000 && navigator.sendBeacon(options.url, new Blob([body], { type: 'application/json' }))) {
          outbox = [];
          persist();
          return;
        }
      }
      void drain();
    } catch {
      // The log never breaks the page.
    }
  };

  const describeSource = (src: XRInputSource): Record<string, unknown> => ({
    hand: src.handedness,
    ray: src.targetRayMode,
    profiles: [...src.profiles],
    gamepad: src.gamepad
      ? {
          mapping: src.gamepad.mapping,
          buttons: src.gamepad.buttons.length,
          axes: src.gamepad.axes.length,
          pressed: src.gamepad.buttons.map((b) => (b.pressed ? 1 : 0)).join(''),
        }
      : null,
    hasHand: (src as { hand?: unknown }).hand !== undefined && (src as { hand?: unknown }).hand !== null,
  });

  const snapshot = (): Record<string, unknown> => {
    const { renderer, frameTiming } = sources.engine();
    const session = sources.session();
    const xr = renderer.xr;
    const eyes: { x: number; y: number; w: number; h: number }[] = [];
    if (xr.isPresenting) {
      for (const c of xr.getCamera().cameras) {
        const v = c.viewport;
        if (v) eyes.push({ x: v.x, y: v.y, w: v.z, h: v.w });
      }
    }
    const size = { width: 0, height: 0 };
    try {
      const v = renderer.getDrawingBufferSize(drawingSize);
      size.width = v.x;
      size.height = v.y;
    } catch {
      // the size is a nicety
    }
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const n = Math.max(1, acc.frames);
    const out: Record<string, unknown> = {
      ...base(),
      kind: 'snapshot',
      ua: navigator.userAgent,
      ...sources.state(),
      frames: {
        counted: acc.frames,
        updateMs: Math.round((acc.update / n) * 100) / 100,
        renderMs: Math.round((acc.render / n) * 100) / 100,
        totalMs: Math.round((acc.total / n) * 100) / 100,
        worstMs: Math.round(acc.worst * 100) / 100,
        gpuMs: lastGpuMs,
        lastTotalMs: frameTiming?.totalMs ?? null,
      },
      eyes,
      drawingBuffer: size,
      session: session
        ? {
            visibility: session.visibilityState,
            frameRate: (session as XRSession & { frameRate?: number }).frameRate ?? null,
            supportedFrameRates: Array.from(
              (session as XRSession & { supportedFrameRates?: Float32Array }).supportedFrameRates ?? [],
            ),
            inputSources: [...session.inputSources].map(describeSource),
            environmentBlendMode: session.environmentBlendMode,
          }
        : null,
      head: { ...head },
      memoryMb: mem ? Math.round(mem.usedJSHeapSize / 1048576) : null,
      extra: options.extra?.() ?? null,
    };
    acc.frames = 0;
    acc.update = acc.render = acc.total = acc.worst = 0;
    return out;
  };

  const readGpu = (): void => {
    readGpuMs(sources.engine().renderer, (ms) => {
      lastGpuMs = ms;
    });
  };

  const tick = (): void => {
    readGpu();
    const lines = pending;
    pending = [];
    lines.push(snapshot());
    send(lines);
  };

  const telemetry: XrTelemetry = {
    start() {
      if (timer !== null) return;
      const onError = (e: ErrorEvent): void => {
        telemetry.event('error', { message: e.message, source: e.filename, line: e.lineno });
      };
      const onRejection = (e: PromiseRejectionEvent): void => {
        const r: unknown = e.reason;
        const message =
          typeof r === 'string' ? r : r instanceof Error ? r.message : JSON.stringify(r).slice(0, 400);
        telemetry.event('unhandled-rejection', { message });
      };
      const onHide = (): void => {
        if (document.visibilityState === 'hidden') telemetry.flush();
      };
      // Every failed request, by address and status (the talk relay, a package file, the log itself excepted).
      const origFetch = window.fetch.bind(window);
      const logUrl = options.url;
      window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
        const address = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const own = address.includes(logUrl);
        return origFetch(input, init).then(
          (response) => {
            if (!response.ok && !own) telemetry.event('request-failed', { address: address.slice(0, 200), status: response.status });
            return response;
          },
          (error: unknown) => {
            if (!own) telemetry.event('request-failed', { address: address.slice(0, 200), status: 0, message: error instanceof Error ? error.message : String(error) });
            throw error;
          },
        );
      };
      cleanups.push(() => {
        window.fetch = origFetch;
      });
      window.addEventListener('error', onError);
      window.addEventListener('unhandledrejection', onRejection);
      document.addEventListener('visibilitychange', onHide);
      window.addEventListener('pagehide', onHide);
      console.warn = (...args: unknown[]) => {
        origWarn(...args);
        telemetry.event('warn', { message: args.map(String).join(' ').slice(0, 400) });
      };
      console.error = (...args: unknown[]) => {
        origError(...args);
        telemetry.event('console-error', { message: args.map(String).join(' ').slice(0, 400) });
      };
      cleanups.push(() => {
        window.removeEventListener('error', onError);
        window.removeEventListener('unhandledrejection', onRejection);
        document.removeEventListener('visibilitychange', onHide);
        window.removeEventListener('pagehide', onHide);
        console.warn = origWarn;
        console.error = origError;
      });
      telemetry.event('page-open', {
        ua: navigator.userAgent,
        screen: { w: screen.width, h: screen.height, dpr: devicePixelRatio },
        url: location.href,
      });
      timer = setInterval(tick, everyMs);
    },
    event(kind, data) {
      pending.push({ ...base(), kind, ...data });
      if (pending.length > 200) pending.splice(0, pending.length - 200);
    },
    frame(headPos, headQuat) {
      const { frameTiming } = sources.engine();
      acc.frames += 1;
      if (frameTiming) {
        acc.update += frameTiming.updateMs;
        acc.render += frameTiming.renderMs;
        acc.total += frameTiming.totalMs;
        acc.worst = Math.max(acc.worst, frameTiming.totalMs);
      }
      head.x = headPos.x;
      head.y = headPos.y;
      head.z = headPos.z;
      head.qx = headQuat.x;
      head.qy = headQuat.y;
      head.qz = headQuat.z;
      head.qw = headQuat.w;
    },
    watchSession(session, mode) {
      const onSources = (e: XRInputSourcesChangeEvent): void => {
        telemetry.event('inputsourceschange', {
          added: [...e.added].map(describeSource),
          removed: [...e.removed].map(describeSource),
        });
      };
      const onVisibility = (): void => {
        telemetry.event('session-visibility', { state: session.visibilityState });
      };
      const onEnd = (): void => {
        telemetry.event('session-ended', { mode });
        session.removeEventListener('inputsourceschange', onSources);
        session.removeEventListener('visibilitychange', onVisibility);
        telemetry.flush();
      };
      session.addEventListener('inputsourceschange', onSources);
      session.addEventListener('visibilitychange', onVisibility);
      session.addEventListener('end', onEnd);
      telemetry.event('session-watched', {
        mode,
        inputSources: [...session.inputSources].map(describeSource),
        features: [...((session as XRSession & { enabledFeatures?: string[] }).enabledFeatures ?? [])],
      });
    },
    flush() {
      const lines = pending;
      pending = [];
      lines.push(snapshot());
      send(lines, true);
    },
    stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
      telemetry.flush();
      for (const fn of cleanups) fn();
      cleanups.length = 0;
    },
  };
  return telemetry;
}
