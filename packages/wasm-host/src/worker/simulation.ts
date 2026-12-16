import { createHeadlessEngine } from '@gameable/core/headless';
import { physics } from '@gameable/physics-jolt';
import {
  TRANSFORM_FLAGS,
  TRANSFORM_STRIDE,
  type GameEvent,
  type HostFrameInput,
} from '@gameable/sdk';
import { emptyOutput } from '../sandboxFailure';
import { BodyRows } from '../adapter/BodyRows';
import { ContactReader } from '../adapter/ContactReader';
import { vehicleBridge } from '../adapter/VehicleBridge';
import { applyOutput } from '../apply';
import { createSandbox, type WasmSandboxOptions } from '../sandbox';
import { createServerAdapter } from '../server/createServerAdapter';
import { createServerHost } from '../server/ServerHost';
import type { WorkerBoot, WorkerFrame } from './protocol';

/**
 * Boot the same sandbox and synchronous Jolt queries in the worker's realm.
 *
 * @returns The initialized simulation and its test cleanup hook.
 * @param boot Cloneable guest, asset and physics configuration.
 * @param loaders Trusted page loaders for the core wasm files.
 */
export async function createWorkerSimulation(
  boot: WorkerBoot,
  loaders: Pick<WasmSandboxOptions, 'getCoreModule' | 'getCoreBytes'>,
) {
  const engine = await createHeadlessEngine({
    manifest: boot.manifest,
    fixedHz: boot.config.fixedHz,
    modules: [physics(boot.physics)],
  });
  const world = engine.get('physics');
  // Persistence stays on the page; its completions return with input events.
  const adapter = createServerAdapter(world, {
    dataSink: { savePlayer() {}, saveGame() {}, exchange() {} },
  });
  const sandbox = await createSandbox({
    mode: 'wasm',
    guestModuleUrl: boot.guestModuleUrl,
    memoryLimitBytes: boot.memoryLimitBytes,
    ...loaders,
    host: createServerHost(world, engine.assets, adapter, {
      seed: boot.hostSeed,
    }),
  });
  sandbox.init(boot.config);
  // WorkerHostLoop forwards HostLoop's initial CSS resize on the first input,
  // together with later page resizes; this realm has no canvas to measure.
  const bodies = new BodyRows(boot.physics.maxBodies ?? 1024);
  const contacts = new ContactReader();
  const entityOfBody = (body: number) => adapter.world.entityOfBody(body);
  let poses = new Float32Array(bodies.rows.length);
  let poseView = poses.subarray(0, 0);
  const mergedEvents: GameEvent[] = [];
  const bodyViews: Float32Array[] = [];
  let bodyBuffer = bodies.rows;
  const result: WorkerFrame = { output: emptyOutput(), poses: poseView };
  return {
    tick(input: HostFrameInput): WorkerFrame {
      if (bodyBuffer !== bodies.rows) {
        bodyBuffer = bodies.rows;
        bodyViews.length = 0;
      }
      input.bodies = bodyViews[bodies.count] ??= bodies.rows.subarray(0, bodies.count * 15);
      input.contacts = contacts.read(world, entityOfBody);
      input.vehicles = vehicleBridge(world).read();
      adapter.beginTick();
      // Host feedback generated in this realm joins the page's input events.
      if (adapter.events.length > 0) {
        mergedEvents.length = 0;
        for (let i = 0; i < input.events.length; i++) mergedEvents.push(input.events[i]);
        for (let i = 0; i < adapter.events.length; i++) mergedEvents.push(adapter.events[i]);
        input.events = mergedEvents;
      }
      adapter.events.length = 0;
      const output = sandbox.tick(input);
      if (sandbox.dead) throw sandbox.error ?? new Error('The game worker stopped');
      applyOutput(adapter, output);
      world.step(input.dt, boot.physics.substeps ?? 1);
      bodies.read(world);
      adapter.applyBodyRows(bodies.rows, bodies.count);
      if (poses.length < bodies.count * TRANSFORM_STRIDE)
        poses = new Float32Array(bodies.rows.length);
      let count = 0;
      for (let i = 0; i < bodies.count; i++) {
        const record = adapter.world.get(entityOfBody(bodies.rows[i * 15]));
        if (!record) continue;
        const at = count++ * TRANSFORM_STRIDE;
        poses[at] = record.entity;
        poses[at + 1] = TRANSFORM_FLAGS.POSITION | TRANSFORM_FLAGS.ROTATION;
        poses.set(record.position, at + 2);
        poses.set(record.rotation, at + 5);
      }
      if (poseView.buffer !== poses.buffer || poseView.length !== count * TRANSFORM_STRIDE)
        poseView = poses.subarray(0, count * TRANSFORM_STRIDE);
      result.output = output;
      result.poses = poseView;
      return result;
    },
    async dispose() {
      sandbox.shutdown();
      adapter.dispose();
      await engine.dispose();
    },
  };
}
