import type { AssetManifest } from '@gameable/assets';
import type { PhysicsOptions } from '@gameable/physics-jolt';
import type { FrameOutput, HostGameConfig } from '@gameable/sdk';

/** Cloneable boot data; loader callbacks stay on the page. */
export interface WorkerBoot {
  guestModuleUrl: string;
  memoryLimitBytes?: number | null;
  rawBytes: boolean;
  hostSeed: number;
  manifest: AssetManifest;
  physics: PhysicsOptions;
  config: HostGameConfig;
}

/** Presentation only: body poses are resolved to entities in the worker. */
export interface WorkerFrame {
  output: FrameOutput;
  poses: Float32Array;
}

/** Boot-time loader RPC, outside the simulation's ordered completions. */
export interface WorkerLoad {
  load: number;
  path: string;
  bytes: boolean;
}
