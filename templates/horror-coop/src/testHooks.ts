/** FPS synthetic input and readiness hooks, unchanged across sandbox modes. */
import type { Engine } from 'gameable/core';
import type { EngineAdapterHandle } from 'gameable/host';
import type { CharacterBridge } from 'gameable/host/characters';
import type { Vfx } from 'gameable/vfx/features';
const MAX_REPORTED_ENTITY = 64;
export interface TestHooks {
  /**
   * Hold a key down, by DOM `code`.
   *
   * @param code A DOM key code such as `KeyW`.
   */
  press(code: string): void;
  /**
   * Let a key up.
   *
   * @param code A DOM key code.
   */
  release(code: string): void;
  /**
   * Hold a mouse button down.
   *
   * @param button DOM button index; 0 is the left button.
   */
  mouseDown(button?: number): void;
  /**
   * Let a mouse button up.
   *
   * @param button DOM button index.
   */
  mouseUp(button?: number): void;
  /**
   * Wait for `n` fixed simulation steps.
   *
   * Steps, not rendered frames: a headless browser with vsync disabled runs
   * `requestAnimationFrame` at several hundred hertz, so counting frames would
   * measure the machine rather than the game.
   *
   * @param n How many simulation steps to wait for.
   * @returns Resolves once the simulation has advanced that far.
   */
  tick(n: number): Promise<void>;
  /**
   * The HUD model currently on screen.
   *
   * @returns Whatever the guest last sent.
   */
  hud(): unknown;
  /**
   * The engine camera's world position.
   *
   * @returns The position.
   */
  camera(): { x: number; y: number; z: number };
  /**
   * What the character bridge is drawing, for every entity that has a
   * character: the six enemies.
   *
   * @returns One plain record per live character, safe to send over the
   *   Playwright boundary.
   */
  characters(): CharacterReport[];
  /** Particle counters, or undefined when the feature is disabled. */
  vfxStats(): Vfx['particles']['stats'] | undefined;
}

/** One live character, flattened for the end-to-end suite. */
export interface CharacterReport {
  /** Entity id. */
  entity: number;
  /** Manifest id of the bundle. */
  bundleId: string;
  /** Which renderer the character ended up on. */
  kind: string;
  /** True once the rig is drawing. */
  ready: boolean;
  /** Every clip the rig registered, by name. Empty until it is ready. */
  clips: string[];
  /** The guest's own AI state name. */
  state: string;
}

declare global {
  interface Window {
    /** Set once the first frames have been drawn. The e2e suite waits on it. */
    __AOS_READY__?: { mode: string; backend: string; characters: string };
    /** Anything that went wrong, so a failure is a message and not a black canvas. */
    __AOS_ERROR__?: string;
    /** Synthetic input, exposed only with `?test=1`. */
    __AOS_TEST__?: TestHooks;
  }
}

/** The features this page can load; the game's `features` pick from them. */
export function installTestHooks(
  adapter: EngineAdapterHandle,
  engine: Engine,
  characters: CharacterBridge,
  vfx: Vfx | undefined,
  canvas: HTMLCanvasElement,
): void {
  /** Give up on a `tick` that the loop can never satisfy, in milliseconds. */
  const TICK_TIMEOUT_MS = 30_000;

  /**
   * Wait for `n` fixed simulation steps.
   *
   * @param n How many steps.
   * @returns Resolves once `time.elapsed` has advanced by `n * fixedDt`.
   */
  const tick = (n: number): Promise<void> =>
    new Promise((done) => {
      const { time, config } = engine.ctx;
      // A hair under, because `elapsed` accumulates in f64 and the comparison
      // must not need an exact landing.
      const target = time.elapsed + Math.max(1, n) * config.fixedDt - config.fixedDt * 0.001;
      const deadline = performance.now() + TICK_TIMEOUT_MS;
      /** One animation frame. */
      const step = (): void => {
        if (time.elapsed >= target || performance.now() > deadline) done();
        else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

  window.__AOS_TEST__ = {
    press: (code) => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    },
    release: (code) => {
      window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    },
    mouseDown: (button = 0) => {
      canvas.dispatchEvent(new MouseEvent('mousedown', { button, bubbles: true }));
    },
    mouseUp: (button = 0) => {
      canvas.dispatchEvent(new MouseEvent('mouseup', { button, bubbles: true }));
    },
    tick,
    hud: () => adapter.hudModel,
    vfxStats: () => vfx?.particles.stats,
    camera: () => ({
      x: engine.camera.position.x,
      y: engine.camera.position.y,
      z: engine.camera.position.z,
    }),
    characters: () => {
      const out: CharacterReport[] = [];
      // The bridge is keyed by entity and this template never spawns more than
      // a handful, so a scan is cheaper than an enumeration API nothing else
      // would use.
      for (let entity = 1; entity <= MAX_REPORTED_ENTITY; entity += 1) {
        const entry = characters.entryOf(entity);
        if (entry === null) continue;
        out.push({
          entity,
          bundleId: entry.bundleId,
          kind: entry.kind,
          ready: entry.ready,
          clips: [...entry.clips],
          state: entry.state,
        });
      }
      return out;
    },
  };
}
