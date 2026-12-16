/** Main-thread transport for a room whose whole authority lives in a Worker. */
import { applyTransfer } from '@gameable/sdk';
import { createRequire } from 'node:module';
import { authorityWorkerUrl } from './authorityWorkerUrl.js';
import { Worker } from 'node:worker_threads';
import {
  RoomGame,
  type EngineRoomGameOptions,
  type RoomView,
  type PlayerIdentity,
} from '@gameable/net/server';
import type { MutableInputSnapshot } from '@gameable/net';
import { WorkerAuthorityError } from './WorkerAuthorityError.js';
import type { WorkerConfig, WorkerReply, LoadRequest } from './workerProtocol.js';

/** Internal transport adapter. Engine objects never escape the worker. */
export class WorkerRoomGame extends RoomGame {
  frame = 0;
  private readonly worker: Worker;
  private watchdog: ReturnType<typeof setTimeout> | undefined;
  private stopped = false;
  private closing = false;
  private booting = true;
  private readonly startupTimer: ReturnType<typeof setTimeout>;
  private readonly snapshots = new Map<
    number,
    { snapshot: string; entity: number; frame: number }
  >();
  private readonly pending = new Map<
    number,
    { resolve: () => void; reject: (error: Error) => void; promise: Promise<void> }
  >();
  private readonly packets = new Map<number, Uint8Array[]>();
  private queuedBytes = 0;
  private resolveReady!: () => void;
  private rejectReady!: (error: Error) => void;
  readonly ready = new Promise<void>((resolve, reject) => {
    this.resolveReady = resolve;
    this.rejectReady = reject;
  });
  readonly deadline: number;
  /** The room authority thread, retained for diagnostics after termination. */
  readonly threadId: number;

  /** @param options A wasm game and trusted host loaders. @param sendHz Rows per second. @param deadline Frame deadline, ms. @param workerUrl Override for the bundled test worker. */
  constructor(
    private readonly options: EngineRoomGameOptions,
    sendHz: number,
    deadline = 3000,
    workerUrl = new URL(
      import.meta.url.endsWith('.mjs') ? './authorityWorker.mjs' : './authorityWorker.js',
      import.meta.url,
    ),
  ) {
    super();
    if (!options.guest) throw new Error('WorkerRoomGame requires a wasm guest');
    if (options.guestMemoryLimitBytes !== null && options.guest.getCoreBytes === undefined)
      throw new Error(
        'Guest memory limit requires getCoreBytes; compiled-only guests require guestMemoryLimitBytes: null',
      );
    if (options.prepareWorld)
      throw new Error(
        'Worker authority requires prepareWorld to be declared in a worker-local module',
      );
    if (options.data?.now || options.data?.log)
      throw new Error('Worker authority uses the worker clock and logger for storage');
    if (!Number.isSafeInteger(deadline) || deadline < 1)
      throw new RangeError('Guest frame deadline must be a positive whole number of milliseconds');
    this.deadline = deadline;
    const { guest, ...engine } = options;
    delete engine.definition;
    delete engine.readAsset;
    delete engine.prepareWorld;
    delete engine.data;
    if (engine.world) engine.world = { dir: engine.world.dir };
    engine.physicsOptions = {
      ...engine.physicsOptions,
      wasmUrl:
        engine.physicsOptions?.wasmUrl ??
        createRequire(import.meta.url).resolve('jolt-physics/jolt-physics.wasm.wasm'),
    };
    const config: WorkerConfig = {
      engine,
      guestModuleUrl: String(guest.guestModuleUrl),
      coreBytes: guest.getCoreBytes !== undefined,
      sendHz,
      ...(options.data
        ? { data: { game: options.data.game, throttleMs: options.data.throttleMs } }
        : {}),
    };
    this.worker = new Worker(workerUrl, {
      workerData: config,
      resourceLimits: {
        maxOldGenerationSizeMb: Math.ceil(
          (options.guestMemoryLimitBytes ?? 256 * 1024 * 1024) / (1024 * 1024),
        ),
      },
    });
    this.threadId = this.worker.threadId;
    this.worker.on('message', (reply: WorkerReply) => {
      this.receive(reply);
    });
    this.worker.on('error', (error) => {
      this.fail(error);
    });
    this.worker.on('exit', (code) => {
      if (!this.stopped) this.fail(new Error(`Guest worker exited (${String(code)})`));
    });
    this.startupTimer = setTimeout(() => {
      this.fail(new Error('Guest worker startup exceeded 30000 ms'));
    }, 30_000);
  }

  override get maxPlayers(): number | undefined {
    return this.options.maxPlayers;
  }
  /** Main thread only drains input; the fixed tick loop belongs to the worker. */
  tick(): void {}
  join(player: number, name: string, _data: string | null, identity?: PlayerIdentity): void {
    this.expectSeat(player);
    this.send('join', [player, name, identity]);
  }
  resume(player: number): void {
    this.expectSeat(player);
    this.send('resume', [player]);
  }
  hold(player: number): void {
    this.send('hold', [player]);
  }
  leave(player: number, reason: string): void {
    this.snapshots.delete(player);
    this.takeFrames(player);
    this.send('leave', [player, reason]);
  }
  input(player: number, seq: number, snapshot: MutableInputSnapshot): void {
    this.send('input', [player, seq, snapshot]);
  }
  message(player: number, name: string, payload: string): void {
    this.send('message', [player, name, payload]);
  }
  /** @param player A new or resumed seat. @returns Once its welcome is ready. */
  seatReady(player: number): Promise<void> {
    return this.pending.get(player)?.promise ?? Promise.resolve();
  }
  snapshotFor(player: number): string {
    const snapshot = this.snapshots.get(player);
    if (!snapshot) throw new Error('Guest welcome is not ready');
    this.send('activate', [player]);
    return snapshot.snapshot;
  }
  entityOf(player: number): number {
    return this.snapshots.get(player)?.entity ?? 0;
  }
  /** @param player Destination seat. @returns The frame the welcome snapshot actually covers. */
  snapshotFrame(player: number): number {
    return this.snapshots.get(player)?.frame ?? this.frame;
  }
  viewFor(): RoomView {
    throw new Error('Worker authority sends encoded frames');
  }
  /** @param player Destination seat. @returns All encoded frames since the last flush. */
  takeFrames(player: number): Uint8Array[] {
    const frames = this.packets.get(player) ?? [];
    this.packets.delete(player);
    for (const frame of frames) this.queuedBytes -= frame.byteLength;
    return frames;
  }
  dispose(): void {
    if (this.stopped || this.closing) return;
    this.closing = true;
    clearTimeout(this.startupTimer);
    clearTimeout(this.watchdog);
    this.worker.postMessage({ type: 'dispose', args: [] });
    this.worker.unref();
    // Storage flushes may await trusted I/O. The worker is still forcibly bounded on shutdown.
    this.watchdog = setTimeout(() => {
      this.terminate();
    }, 30_000);
    this.watchdog.unref();
    this.rejectPending(new Error('Guest worker disposed'));
  }
  private rejectPending(error: Error): void {
    this.rejectReady(error);
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
  private terminate(): void {
    this.stopped = true;
    clearTimeout(this.startupTimer);
    clearTimeout(this.watchdog);
    void this.worker.terminate();
    this.packets.clear();
  }
  private send(type: string, args: unknown[]): void {
    if (!this.stopped && !this.closing) this.worker.postMessage({ type, args });
  }
  private expectSeat(player: number): void {
    this.snapshots.delete(player);
    this.takeFrames(player);
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<void>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    // onJoin attaches its waiter in the same turn, but a pre-join crash must not leak a rejection.
    void promise.catch(() => undefined);
    this.pending.set(player, { promise, resolve, reject });
  }
  private arm(ms: number, message: string): void {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => {
      this.fail(new Error(message));
    }, ms);
  }
  private receive(reply: WorkerReply): void {
    if (this.stopped) return;
    if (this.closing && reply.type !== 'load' && reply.type !== 'disposed') return;
    switch (reply.type) {
      case 'disposed':
        this.terminate();
        break;
      case 'load':
        void this.load(reply);
        break;
      case 'begin':
        if (!this.booting)
          this.arm(this.deadline, `Guest frame exceeded ${String(this.deadline)} ms`);
        break;
      case 'ready':
        this.booting = false;
        clearTimeout(this.startupTimer);
        clearTimeout(this.watchdog);
        this.frame = reply.frame;
        this.resolveReady();
        break;
      case 'seat':
        this.snapshots.set(reply.id, reply);
        this.pending.get(reply.id)?.resolve();
        this.pending.delete(reply.id);
        break;
      case 'error':
        this.fail(new Error(reply.message));
        break;
      case 'frame':
        clearTimeout(this.watchdog);
        this.frame = reply.frame;
        this.setPhase(reply.phase);
        if (reply.ended !== null) this.fail(new Error(`Guest ended: ${reply.ended}`));
        for (const packet of reply.packets) {
          if (!this.snapshots.has(packet.player)) continue;
          this.queuedBytes += packet.bytes.byteLength;
          if (this.queuedBytes > 8 * 1024 * 1024) {
            this.fail(new Error('Guest output queue exceeded 8 MiB'));
            break;
          }
          const frames = this.packets.get(packet.player) ?? [];
          frames.push(packet.bytes);
          this.packets.set(packet.player, frames);
        }
        break;
    }
  }
  private async load(request: LoadRequest): Promise<void> {
    // Async trusted boot I/O is bounded by the startup timer, not the guest CPU deadline.
    try {
      const guest = this.options.guest;
      if (!guest) throw new Error('Missing worker guest');
      const value =
        request.kind === 'store'
          ? await this.storage(request.path, request.args ?? [])
          : request.kind === 'bytes'
            ? await (guest.getCoreBytes?.(request.path) ??
                Promise.reject(new Error('Missing core byte loader')))
            : request.kind === 'module'
              ? await guest.getCoreModule(request.path)
              : await (
                  (this.options.world &&
                  request.path.startsWith(this.options.world.dir.replace(/world\.json$/, ''))
                    ? this.options.world.readFile
                    : undefined) ??
                  this.options.readAsset ??
                  (async (path: string) => (await fetch(path)).arrayBuffer())
                )(request.path);
      if (!this.stopped) {
        this.worker.postMessage({ type: 'loaded', id: request.id, value });
      }
    } catch (error) {
      if (!this.stopped)
        this.worker.postMessage({ type: 'loaded', id: request.id, error: String(error) });
    }
  }
  private async storage(method: string, args: unknown[]): Promise<unknown> {
    const store = this.options.data?.store;
    if (!store) throw new Error('Missing worker store');
    switch (method) {
      case 'load':
        return store.load(...(args as Parameters<typeof store.load>));
      case 'save':
        return store.save(...(args as Parameters<typeof store.save>));
      case 'loadGame':
        return store.loadGame(...(args as Parameters<typeof store.loadGame>));
      case 'saveGame':
        return store.saveGame(...(args as Parameters<typeof store.saveGame>));
      case 'exchange': {
        const [game, a, b, expected, note] = args as [
          string,
          string,
          string,
          { a: number; b: number },
          { give: string; take: string },
        ];
        let docs: [string | null, string | null] | null = null;
        const out = await store.exchange(
          game,
          a,
          b,
          (docA, docB) => {
            docs = [docA, docB];
            const result = applyTransfer(
              docA === null ? null : (JSON.parse(docA) as unknown),
              docB === null ? null : (JSON.parse(docB) as unknown),
              JSON.parse(note.give) as unknown,
              JSON.parse(note.take) as unknown,
            );
            return result === null
              ? null
              : { a: JSON.stringify(result.a), b: JSON.stringify(result.b) };
          },
          expected,
          note,
        );
        return { out, docs };
      }
      default:
        throw new Error('Unknown worker storage operation');
    }
  }
  private fail(cause: unknown): void {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    if (this.stopped) return;
    console.error(
      `[rooms] guest worker stopped (thread ${String(this.threadId)}): ${error.message}`,
    );
    this.end(error.message);
    this.rejectPending(new WorkerAuthorityError(error.message, { cause: error }));
    this.terminate();
  }
}

/** @param options Engine and guest options. @param sendHz Rows per second. @param deadline Per-frame deadline. @returns A booted worker authority. */
export async function createWorkerRoomGame(
  options: EngineRoomGameOptions,
  sendHz: number,
  deadline?: number,
): Promise<WorkerRoomGame> {
  const authority = new WorkerRoomGame(options, sendHz, deadline, await authorityWorkerUrl());
  await authority.ready;
  return authority;
}
