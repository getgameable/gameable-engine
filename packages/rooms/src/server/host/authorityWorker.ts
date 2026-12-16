/** One room's engine, guest, synchronous physics and fixed clock. */
import { parentPort, workerData } from 'node:worker_threads';
import { createEngineRoomGame } from '@gameable/net/server';
import type { PlayerStore, EngineRoomGame } from '@gameable/net/server';
import { createAosWire } from '../GameableWire.js';
import type { WorkerConfig } from './workerProtocol.js';

if (!parentPort) throw new Error('Room authority must run in a worker');
const port = parentPort;
const config = workerData as WorkerConfig;
let nextLoad = 0;
const loads = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>();
/** @returns A trusted host loader's result; physics queries never cross this channel. */
function load(
  kind: 'bytes' | 'module' | 'asset' | 'store',
  path: string,
  args?: unknown[],
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const id = nextLoad++;
    loads.set(id, { resolve, reject });
    port.postMessage({ type: 'load', id, kind, path, args });
  });
}
/** Host storage is trusted I/O; only serializable documents cross the worker boundary. */
const store: PlayerStore = {
  load: async (...args) =>
    (await load('store', 'load', args)) as Awaited<ReturnType<PlayerStore['load']>>,
  save: async (...args) =>
    (await load('store', 'save', args)) as Awaited<ReturnType<PlayerStore['save']>>,
  loadGame: async (...args) =>
    (await load('store', 'loadGame', args)) as Awaited<ReturnType<PlayerStore['loadGame']>>,
  saveGame: async (...args) =>
    (await load('store', 'saveGame', args)) as Awaited<ReturnType<PlayerStore['saveGame']>>,
  exchange: async (game, a, b, apply, expected, note) => {
    const result = (await load('store', 'exchange', [game, a, b, expected, note])) as {
      out: Awaited<ReturnType<PlayerStore['exchange']>>;
      docs: [string | null, string | null] | null;
    };
    if (result.docs) apply(...result.docs);
    return result.out;
  },
  dispose: () => Promise.resolve(), // the server owns the shared storage connection
};
let game: EngineRoomGame | undefined;
/** @returns The booted authority. */
function authority(): EngineRoomGame {
  if (!game) throw new Error('Room authority has not booted');
  return game;
}
const players = new Map<number, { active: boolean; lastRowsAt: number }>();
let timer: ReturnType<typeof setInterval> | undefined;
const STEP_MS = 1000 / 60;
let steps = 0;
const wire = createAosWire();
/** @param error A boot, guest or engine failure. */
function fail(error: unknown): void {
  if (timer) clearTimeout(timer);
  port.postMessage({
    type: 'error',
    message: error instanceof Error ? error.message : String(error),
  });
}
port.on(
  'message',
  (request: { type: string; id: number; value: unknown; error?: string; args: unknown[] }) => {
    if (request.type === 'loaded') {
      const pending = loads.get(request.id);
      loads.delete(request.id);
      if (request.error) pending?.reject(new Error(request.error));
      else pending?.resolve(request.value);
      return;
    }
    if (!game) return;
    try {
      const args = request.args;
      const player = args[0] as number;
      switch (request.type) {
        case 'dispose':
          if (timer) clearTimeout(timer);
          game.dispose();
          void game.disposed.then(() => {
            port.postMessage({ type: 'disposed' });
          }, fail);
          break;
        case 'join':
          game.join(
            player,
            args[1] as string,
            null,
            args[2] as Parameters<EngineRoomGame['join']>[3],
          );
          players.set(player, { active: false, lastRowsAt: -Infinity });
          seat(player);
          break;
        case 'resume':
          game.resume(player);
          players.set(player, { active: false, lastRowsAt: -Infinity });
          seat(player);
          break;
        case 'activate': {
          const state = players.get(player);
          if (state) state.active = true;
          break;
        }
        case 'leave':
          game.leave(player, args[1] as string);
          players.delete(player);
          break;
        case 'hold':
          game.hold(player);
          break;
        case 'input':
          game.input(player, args[1] as number, args[2] as Parameters<EngineRoomGame['input']>[2]);
          break;
        case 'message':
          game.message(player, args[1] as string, args[2] as string);
          break;
      }
    } catch (error) {
      fail(error);
    }
  },
);
/** @param player The seat that needs a new welcome. */
function seat(player: number): void {
  port.postMessage({
    type: 'seat',
    id: player,
    snapshot: authority().snapshotFor(player),
    entity: authority().entityOf(player),
    frame: authority().frame,
  });
}
try {
  game = await createEngineRoomGame({
    ...config.engine,
    ...(config.data ? { data: { ...config.data, store } } : {}),
    guest: {
      guestModuleUrl: config.guestModuleUrl,
      getCoreModule: async (path) => (await load('module', path)) as WebAssembly.Module,
      ...(config.coreBytes
        ? {
            getCoreBytes: async (path: string) =>
              (await load('bytes', path)) as Uint8Array<ArrayBuffer>,
          }
        : {}),
    },
    readAsset: async (path) => (await load('asset', path)) as ArrayBuffer,
    // Jolt/module startup is asynchronous; the guest's instantiate/init and warm-up are budgeted.
    prepareWorld: () => {
      port.postMessage({ type: 'begin' });
    },
  });
  port.postMessage({ type: 'ready', frame: game.frame });
  const started = performance.now();
  const tick = (): void => {
    try {
      port.postMessage({ type: 'begin' });
      const now = ++steps * STEP_MS;
      authority().tick(now);
      const packets: { player: number; bytes: Uint8Array<ArrayBuffer> }[] = [];
      let outputBytes = 0;
      /** @param player Destination seat. @param bytes Encoded frame, copied out of the reusable encoder. */
      const add = (player: number, bytes: Uint8Array | null): void => {
        if (!bytes) return;
        // Bound a single tick before copying/transferring it to the main thread.
        // Use the same ceiling as WorkerRoomGame's pending output queue.
        outputBytes += bytes.byteLength;
        if (outputBytes > 8 * 1024 * 1024) throw new Error('Guest output queue exceeded 8 MiB');
        packets.push({ player, bytes: Uint8Array.from(bytes) });
      };
      for (const [player, state] of players) {
        if (!state.active) continue;
        const view = authority().viewFor(player);
        const ack = authority().ackFor(player);
        add(player, wire.cmd(view.frame, ack, view.entity, view.commands));
        for (const message of view.messages) add(player, wire.msg(message.name, message.payload));
        if (now - state.lastRowsAt >= 1000 / config.sendHz - 1e-3) {
          state.lastRowsAt = now;
          add(player, wire.rows(view.frame, ack, view.takeRows()));
        }
      }
      port.postMessage(
        {
          type: 'frame',
          frame: authority().frame,
          phase: authority().phase,
          ended:
            authority().ended === null
              ? null
              : (authority().sandbox.error?.message ?? authority().ended),
          packets,
        },
        packets.map((p) => p.bytes.buffer),
      );
      // setInterval truncates 16.667 ms to 16 ms in Node. Schedule against the
      // fixed clock so authority time stays at 60 Hz rather than drifting faster.
      timer = setTimeout(tick, Math.max(0, started + (steps + 1) * STEP_MS - performance.now()));
    } catch (error) {
      fail(error);
    }
  };
  timer = setTimeout(tick, STEP_MS);
} catch (error) {
  fail(error);
}
