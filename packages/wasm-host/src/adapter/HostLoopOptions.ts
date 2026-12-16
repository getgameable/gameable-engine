import type { PlaytestController } from '../playtest';
import type { Editor } from '../editor';
import type { PhysicsOptions } from '@gameable/physics-jolt';

/** Options accepted by {@link createHostLoop}. */
export interface HostLoopOptions {
  /** Opt in to a supervised guest and Jolt worker. Defaults to false. */
  guestWorker?: boolean;
  /** Physics settings for the worker; use the same settings as the page. */
  workerPhysics?: PhysicsOptions;
  /** Body rows the input encoder reserves. Defaults to 1024. */
  maxBodies?: number;
  /**
   * Module order. Defaults to `-50`: after input, **before** physics.
   *
   * That is what removes a fixed step of input latency — see
   * {@link createHostLoop}. Moving it after physics puts the latency back.
   */
  order?: number;
  /**
   * Deterministic run seed handed to `game.init`. Defaults to `0x5eed1234`.
   *
   * Fix it and a run replays; vary it and each run differs.
   */
  seed?: bigint | number;
  /** Value of `game-config.dev-mode`. Defaults to true. */
  devMode?: boolean;
  /** Extra `options` string handed to `game.init`. */
  options?: string;
  /** Call `sandbox.init` during module init. Defaults to true. */
  init?: boolean;
  /**
   * The page's playtest: it records a person playing, lets an agent play, and
   * notices where players die and get stuck. One is made and published as
   * `window.__gameable.playtest` by default; pass your own to configure it, or
   * `false` for none.
   */
  playtest?: PlaytestController | false;
  /**
   * The page's editor: the game paused, its actors listed, picked and moved
   * with a gizmo, for a person laying a level out by hand. One is made and
   * published as `window.__gameable.editor` by default; pass your own, or
   * `false` for none.
   */
  editor?: Editor | false;
  /** Publish bounds, drawStatus and free-camera capture as window.__gameable.view. Defaults to true. */
  view?: boolean;
  /**
   * Shown when the guest dies. Defaults to a red overlay on `document.body`.
   *
   * @param error Why the sandbox died.
   */
  onDead?: (error: Error | null) => void;
}
