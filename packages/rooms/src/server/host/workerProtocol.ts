import type { EngineRoomGameOptions } from '@gameable/net/server';

/** Only cloneable engine configuration crosses the authority boundary. */
export interface WorkerConfig {
  engine: Omit<
    EngineRoomGameOptions,
    'guest' | 'definition' | 'readAsset' | 'prepareWorld' | 'data'
  >;
  guestModuleUrl: string;
  coreBytes: boolean;
  sendHz: number;
  data?: { game: string; throttleMs?: number };
}

/** Requests to trusted host loaders, used during boot only. */
export interface LoadRequest {
  type: 'load';
  id: number;
  kind: 'bytes' | 'module' | 'asset' | 'store';
  args?: unknown[];
  path: string;
}

/** The simulation sends wire frames, never engine or physics objects. */
export type WorkerReply =
  | LoadRequest
  | { type: 'disposed' }
  | { type: 'begin' }
  | { type: 'ready'; frame: number }
  | { type: 'seat'; id: number; snapshot: string; entity: number; frame: number }
  | {
      type: 'frame';
      frame: number;
      phase: string | null;
      ended: string | null;
      packets: { player: number; bytes: Uint8Array<ArrayBuffer> }[];
    }
  | { type: 'error'; message: string };
