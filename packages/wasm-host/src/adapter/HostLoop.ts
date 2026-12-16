import { publishView } from '../view';
import { applyOutput } from '../apply';
import type { FrameOutput } from '@gameable/sdk';
import { pauseFor, type PauseOwners } from '@gameable/core';
/**
 * The `game` module: the guest ticked once per fixed step, on the page.
 */
import type { Engine, HostContext } from '@gameable/core';
import type { AudioEngine } from '@gameable/audio';
import type { InputService } from '@gameable/input';
import { createEditor, publishEditor, type Editor } from '../editor';
import { createPlaytest, publishPlaytest, type PlaytestController } from '../playtest';

// Type-only: the adapter imports this file at runtime, never the other way.
import type { EngineAdapterHandle } from '../engineAdapter';
import { GuestLoop } from '../loop/GuestLoop';
import type { Sandbox } from '../sandbox';
import type { HostLoopOptions } from './HostLoopOptions';
export type { HostLoopOptions } from './HostLoopOptions';
export { createHostLoop } from './createHostLoop';
import { ClipEvents } from './ClipEvents';
import { showErrorOverlay } from './errorOverlay';
import { copyInputState } from './inputSnapshot';
import { lookup } from './lookup';
import { ResizeEvents } from './ResizeEvents';
import { SoundEvents } from './SoundEvents';
import { MusicEvents } from './MusicEvents';

/**
 * The page's `game` module: a {@link GuestLoop} fed by the input module, with
 * sounds, the clips' ends and resizes queued as events, interpolation in
 * `update`, and an overlay when the guest dies. Built by {@link createHostLoop}.
 * The page dispatches `gameable:ready` on window after the first presented
 * frame, exactly once for this loop, including across restarts.
 *
 * @example
 * ```ts
 * const game = new HostLoop(engine, sandbox, adapter, { seed: 1n });
 * engine.modules.register(game);
 * ```
 */
export class HostLoop extends GuestLoop<Engine, EngineAdapterHandle> {
  /**
   * Host pause ownership; callable while the guest is stopped.
   *
   * @returns This page's pause owners.
   *
   * @example game.pause.pop('menu');
   */
  get pause(): PauseOwners {
    return pauseFor(this.engine.ctx.time);
  }
  private pauseRevision = 0;
  private readonly pauseEvent = { tag: 'pause-reasons' as const, val: [] as string[] };
  private savesLoaded = false;
  private reloadPublished = false;
  private readonly applyReloadOutput = (output: FrameOutput): void => {
    applyOutput(this.adapter, output);
  };
  private readonly sounds = new SoundEvents();
  private readonly music = new MusicEvents();
  private readonly clips = new ClipEvents();
  private readonly resizes = new ResizeEvents();
  private inputService: InputService | null = null;
  private audioService: AudioEngine | null = null;
  /** True when nothing else is calling `consume()` once per fixed step. */
  private ownsInputConsume = false;
  /** Unsubscribes the `engine:resize` listener; null before `init`. */
  private offResize: (() => void) | null = null;

  /** Unsubscribes the first presented-frame listener. */
  private offFrame: (() => void) | null = null;
  /** Persists across restarts of this loop. */
  private readyDispatched = false;

  /** Signal readiness only after the engine has rendered its first frame. */
  private readonly onFrame = (): void => {
    if (this.readyDispatched) return;
    this.readyDispatched = true;
    this.offFrame?.();
    this.offFrame = null;
    if (typeof window !== 'undefined' && typeof Event === 'function') {
      // DOM types assume dispatchEvent exists, but a worker may omit it.
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      globalThis.dispatchEvent?.(new Event('gameable:ready'));
    }
  };

  /**
   * @param engine The booted engine.
   * @param sandbox The guest, from `createSandbox`.
   * @param adapter The adapter from `createEngineAdapter`.
   * @param options Seed, capacity and the death handler.
   */
  constructor(
    engine: Engine,
    sandbox: Sandbox,
    adapter: EngineAdapterHandle,
    private readonly options: HostLoopOptions = {},
  ) {
    super(engine, sandbox, adapter, options);
    if (typeof window !== 'undefined') {
      const page = globalThis as { __gameable?: { pause?: PauseOwners } };
      page.__gameable ??= {};
      page.__gameable.pause = this.pause;
    }
    if (adapter.savesReady)
      void adapter.savesReady.then(() => {
        this.savesLoaded = true;
      });
    else this.savesLoaded = true;
    publishView(adapter.view, options.view !== false);
    if (options.playtest !== false) {
      const playtest = options.playtest ?? createPlaytest();
      this.playtest = playtest;
      this.tap = playtest;
      publishPlaytest(playtest);
    }
    if (options.editor !== false) {
      const editor = options.editor ?? createEditor();
      this.editor = editor;
      publishEditor(editor);
    }
  }

  /** The page's playtest, or null when it was turned off. */
  readonly playtest: PlaytestController | null = null;

  /** The page's editor, or null when it was turned off. */
  readonly editor: Editor | null = null;

  /**
   * Hand the interpolation factor to the adapter, then let the editor's
   * orbit have the camera: the adapter writes the camera every frame from
   * its transform slot, so the editor keeps the orbit's pose across it.
   *
   * @param dt Seconds since the last frame.
   * @param alpha How far between the last two fixed steps this frame is.
   */
  update(dt: number, alpha: number): void {
    this.editor?.holdCamera();
    this.adapter.update(dt, alpha);
    this.editor?.update(dt);
  }

  /**
   * Wait for solo documents before the first step can autosave defaults.
   *
   * @param dt Fixed step duration.
   */
  override fixedUpdate(dt: number): void {
    if (!this.savesLoaded) return;
    super.fixedUpdate(dt);
    if (
      typeof import.meta.env !== 'undefined' &&
      import.meta.env.DEV &&
      import.meta.env.GAMEABLE_DEV_RELOAD &&
      !this.reloadPublished &&
      !this.sandbox.dead
    ) {
      this.reloadPublished = true;
      this.sandbox.devReload?.(this.applyReloadOutput);
    }
  }

  /** Unsubscribe the resize listener, then the base's teardown. */
  override dispose(): void {
    this.offResize?.();
    this.offResize = null;
    this.offFrame?.();
    this.offFrame = null;
    this.playtest?.detach();
    this.editor?.detach();
    super.dispose();
  }

  /**
   * Find input and audio, subscribe to resizes, and initialise the guest.
   *
   * @param ctx The engine context.
   */
  protected initGuest(ctx: HostContext): void {
    const engine = this.engine;
    this.offFrame?.();
    this.offFrame = this.readyDispatched ? null : engine.events.on('engine:frame', this.onFrame);
    this.inputService = lookup(engine, 'input') as InputService | null;
    this.audioService = lookup(engine, 'audio') as AudioEngine | null;
    // The guest is told about a resize the same way it is told about anything
    // else the host did: an event on the next tick. Nothing else has to be
    // wired up by the application shell.
    this.offResize?.();
    this.offResize = this.resizes.subscribe(engine, this.adapter.events);
    // The input module consumes its own edges from its `fixedUpdate`. If the
    // service came from somewhere that is not a registered module with that
    // hook, nobody would ever hand a step its edges, so do it here instead.
    this.ownsInputConsume =
      typeof this.inputService?.consume === 'function' &&
      !engine.modules.fixedUpdateHooks.some((module) => module.id === 'input');
    const options = this.options;
    const adapter = this.adapter;
    this.playtest?.attach({
      physics: this.physics,
      entityOfBody: (body) => adapter.entityOfBody(body),
      pause: this.pause,
      setTimeScale: (scale) => {
        engine.ctx.time.timeScale = scale;
      },
      placePlayer: (body, position, rotation) => {
        adapter.setBodyTransform(body, position, rotation, true);
      },
      seed: Number(GuestLoop.runSeed(options.seed) & 0xffffffffn),
      hz: ctx.config.fixedHz,
    });
    this.editor?.attach({
      engine,
      adapter,
      physics: this.physics,
      input: this.inputService,
      snapshot: () => this.sandbox.snapshot(),
      pause: this.pause,
    });
    if (options.init === false) return;
    this.sandbox.init({
      seed: GuestLoop.runSeed(options.seed),
      fixedHz: ctx.config.fixedHz,
      viewportWidth: engine.renderer.domElement.width,
      viewportHeight: engine.renderer.domElement.height,
      devMode: options.devMode ?? true,
      options: options.options,
    });
  }

  /** Open the step on the adapter. */
  protected beginStep(): void {
    this.adapter.beginFixedStep();
    const pause = this.pause;
    if (pause.revision === this.pauseRevision) return;
    this.pauseRevision = pause.revision;
    const reasons = pause.reasons();
    this.pauseEvent.val.length = 0;
    for (let i = 0; i < reasons.length; i++) this.pauseEvent.val.push(reasons[i]);
    this.adapter.events.push(this.pauseEvent);
  }

  /**
   * Copy the input module's frame block into the encoder's shape.
   *
   * **Edges.** `keysPressed`, `keysReleased`, the mouse edges and the mouse
   * deltas are published by the input module's own `fixedUpdate`, which runs at
   * `order -100` and therefore before this module's at `-50`. That is what
   * makes a press survive a display drawing three frames per simulation step:
   * the edge accumulates in the capture until a step takes it. When the input
   * module is not registered as a module — a host driving the loop by hand —
   * `ownsInputConsume` is set and this does the same job.
   */
  protected readInput(): void {
    const service = this.inputService;
    if (service === null) return;
    if (this.ownsInputConsume) service.consume();
    copyInputState(service.state, this.args.inputState);
  }

  /**
   * Queue the sounds that finished and the clips that ended since the last step as events
   * (`sound-ended`; `anim-event` with `ended`, `loop`, or the physics body's `hit`, `fell`
   * and `recovered` on the clip `ragdoll`).
   */
  protected beforeEncode(): void {
    this.sounds.drain(this.audioService, this.adapter.events);
    this.music.drain(
      this.audioService,
      this.adapter.events,
      this.adapter.musicTracks,
      this.adapter.musicEventsEnabled,
    );
    this.clips.drain(this.adapter.clipEnds, this.adapter.events);
  }

  /**
   * @param body A body id from a contact.
   * @returns The entity it drives.
   */
  protected entityOfBody(body: number): number {
    return this.adapter.entityOfBody(body);
  }

  /**
   * Show the guest's cause of death.
   *
   * @param error Why the sandbox died.
   */
  protected onDead(error: Error | null): void {
    if (this.options.onDead) {
      this.options.onDead(error);
      return;
    }
    showErrorOverlay(
      `the game module died: ${error?.message ?? 'unknown error'}\n` +
        'Fix the game and reload; a trapped guest cannot be restarted in place.',
      error,
    );
  }
}
