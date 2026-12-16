import type { Engine, HostContext } from '@gameable/core';
import type { HostFrameInput, FrameOutput } from '@gameable/sdk';
import { HostLoop, type HostLoopOptions } from '../adapter/HostLoop';
import { applyCommand } from '../apply';
import type { EngineAdapterHandle } from '../engineAdapter';
import type { Sandbox, WasmSandboxOptions } from '../sandbox';
import { GuestWorkerWatchdog } from './GuestWorkerWatchdog';
import type { WorkerFrame } from './protocol';
import { presentationCommand } from './presentation';
import { workerPort } from './workerPort';

/** No page-side guest exports exist in this mode, even during teardown. */
const dormant: Sandbox = {
  mode: 'wasm',
  dead: false,
  error: null,
  init() {},
  shutdown() {},
  tick() {
    throw new Error('Worker guests cannot tick on the page');
  },
  snapshot() {
    throw new Error('Worker guest snapshots are not available yet');
  },
  restore() {
    throw new Error('Worker guest restores are not available yet');
  },
};

/** Host input and presentation around a supervised worker simulation. */
export class WorkerHostLoop extends HostLoop {
  private ready = false;
  private booted = false;
  private readonly supervisor: GuestWorkerWatchdog;

  constructor(
    engine: Engine,
    private readonly source: WasmSandboxOptions,
    adapter: EngineAdapterHandle,
    private readonly workerOptions: HostLoopOptions,
  ) {
    super(engine, dormant, adapter, { ...workerOptions, init: false });
    this.supervisor = new GuestWorkerWatchdog(this.receive, this.failed);
  }

  protected override initGuest(ctx: HostContext): void {
    super.initGuest(ctx);
    if (!this.source.guestModuleUrl) throw new Error('guestWorker needs guestModuleUrl');
    this.supervisor.start(() => workerPort(this.source), {
      guestModuleUrl: String(this.source.guestModuleUrl),
      memoryLimitBytes: this.source.memoryLimitBytes,
      rawBytes: this.source.getCoreBytes !== undefined,
      hostSeed: this.source.host.seed(),
      manifest: this.engine.assets.manifest,
      physics: this.workerOptions.workerPhysics ?? {},
      config: {
        seed: WorkerHostLoop.runSeed(this.workerOptions.seed),
        fixedHz: ctx.config.fixedHz,
        viewportWidth: this.engine.renderer.domElement.width,
        viewportHeight: this.engine.renderer.domElement.height,
        devMode: this.workerOptions.devMode ?? true,
        options: this.workerOptions.options,
      },
    });
  }

  override fixedUpdate(dt: number): void {
    if (!this.ready || this.dead) return;
    super.fixedUpdate(dt);
  }

  protected override step(input: HostFrameInput): FrameOutput | null {
    this.ready = false;
    this.supervisor.dispatch(input);
    return null;
  }

  override dispose(): void {
    this.supervisor.dispose();
    super.dispose();
  }

  private readonly receive = (payload: unknown): void => {
    if (!this.booted) {
      this.booted = true;
    } else {
      const frame = payload as WorkerFrame;
      const output = frame.output;
      // Apply presentation commands without creating a second physics world.
      // The page's registered physics module remains empty.
      const commands = output.commands;
      this.adapter.applyTransforms(output.transforms, output.transforms.length / 12);
      for (let i = 0; i < commands.length; i++) {
        const command = presentationCommand(commands[i]);
        if (command) applyCommand(this.adapter, command);
      }
      if (this.adapter.appliesLocal) {
        this.adapter.localScope?.(true);
        for (let i = 0; i < output.localCommands.length; i++) {
          const command = presentationCommand(output.localCommands[i]);
          if (command) applyCommand(this.adapter, command);
        }
        this.adapter.localScope?.(false);
      }
      this.adapter.setCamera(output.camera);
      this.adapter.setHud(output.hud ?? undefined);
      this.adapter.setUi(output.ui ?? undefined);
      this.adapter.applyTransforms(frame.poses, frame.poses.length / 12);
    }
    this.ready = true;
  };

  private readonly failed = (error: Error): void => {
    this.dead = true;
    this.ready = false;
    for (const module of this.engine.modules.modules) {
      if (module.id === 'audio' || module.id === 'input') module.dispose();
    }
    this.workerOptions.onDead?.(error);
  };
}
