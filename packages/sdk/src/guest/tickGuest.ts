import { roundCameraState } from '../camera/round';
import { stepCameraManagers } from '../cameraManager';
import { cameraEffectsUi } from '../cameraManager/transport';
import { beginSpawnStep } from '../spawnBudget';
/**
 * The guest's `tick`, in the fixed order `runtime.ts` documents: decode the
 * frame, ingest the bodies, the built-in look and velocity systems, the user
 * systems and `update`, the camera rig, then pack the output.
 */
import { afterGameplayStep } from '../gameplay/hooks';
import { stepActors } from '../actors/lifecycle';
import { stepActorAttachments } from '../actors/attachment';
import { ingestVehicles } from '../packing';
import { Transform } from '../ecs';
import { copyInput } from '../inputLanes';
import { checkRealm, setActiveRuntime } from '../state';
import { ingestWorldEvents } from '../world';
import { preferPlacedStart } from '../worldStart';
import { guard } from './parts';
import type { FrameInput, FrameOutput } from '../types';
import type { GuestParts } from './parts';

/** How many consecutive failing ticks before the guest declares itself dead. */
const FAILURE_LIMIT = 8;

/**
 * Decode `frame-input` into the runtime's preallocated storage.
 *
 * @param parts The guest.
 * @param frameInput The incoming record.
 */
function decode({ rt, spawner, net, data, definition }: GuestParts, frameInput: FrameInput): void {
  rt.frame = Number(frameInput.frame);
  rt.dt = frameInput.dt;
  rt.elapsed = frameInput.elapsed;
  copyInput(rt, frameInput.input);
  rt.players.decode(frameInput.players);
  rt.contacts = frameInput.contacts;
  rt.events = frameInput.events;
  rt.ui.events.length = 0;
  for (let i = 0; i < frameInput.events.length; i += 1) {
    const event = frameInput.events[i];
    if (event.tag === 'pause-reasons') {
      rt.pauseReasons.length = 0;
      for (let j = 0; j < event.val.length; j++) rt.pauseReasons.push(event.val[j]);
    }
    if (event.tag === 'resized') {
      rt.viewport.width = event.val.width;
      rt.viewport.height = event.val.height;
    }
    if (event.tag === 'start') rt.started = true;
    if (event.tag !== 'ui') continue;
    rt.ui.events.push(event.val);
    if (event.val.kind === 'change' || event.val.kind === 'submit')
      rt.ui.values.set(event.val.id, event.val.value);
  }
  // A made world's list and its moves, before any system asks about a thing.
  if (frameInput.events.length > 0) {
    ingestWorldEvents(rt, frameInput.events);
    // A start the person placed is the spawn, before a world system reads it.
    preferPlacedStart(rt, definition, frameInput.events);
  }
  // A walk to a spot is walked on the host: where it ended (arrived, or gave up) is where
  // the character now stands, and the game's own record of its place follows. Nothing is
  // sent back: the host has it there already.
  const events = frameInput.events;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (event.tag === 'beat') {
      rt.music.beat = event.val.beat;
      rt.music.bar = event.val.bar;
      rt.music.beatInBar = event.val.beatInBar;
      rt.music.lateMs = event.val.lateMs;
      rt.music.arrivedAt = rt.elapsed;
      rt.music.hasBeat = true;
    }
    if (event.tag !== 'motion-event') continue;
    if (event.val.name !== 'walk' && event.val.name !== 'face') continue;
    if (event.val.kind !== 'arrived' && event.val.kind !== 'failed') continue;
    const entity = event.val.entity;
    // (refused at once, nothing walked: no takes have it, or it sits on something)
    if (event.val.reason === 'not-available' || event.val.reason === 'seated') continue;
    Transform.x[entity] = event.val.point.x;
    Transform.z[entity] = event.val.point.z;
    const half = event.val.facing * 0.5;
    Transform.qx[entity] = 0;
    Transform.qy[entity] = Math.sin(half);
    Transform.qz[entity] = 0;
    Transform.qw[entity] = Math.cos(half);
  }
  rt.players.applyEvents(rt.events, rt.net.role === 'authority' ? spawner : null);
  rt.players.refresh();
  net.beginTick();
  data.beginTick(rt.events);
}

/**
 * Run the user systems and `update`, and count a failing tick.
 *
 * @param parts The guest.
 */
function runUserCode(parts: GuestParts): void {
  const { rt, host, ctx, systems, systemLabels, update } = parts;
  let ok = true;
  for (let i = 0; i < systems.length; i += 1) {
    ok = guard(host, systemLabels[i], systems[i], ctx) && ok;
  }
  if (update) ok = guard(host, 'update()', update, ctx) && ok;

  if (ok) {
    rt.failures = 0;
  } else {
    rt.failures += 1;
    if (rt.failures >= FAILURE_LIMIT) {
      rt.dead = true;
      host.log(
        'error',
        `guest is dead: ${String(FAILURE_LIMIT)} consecutive failing ticks. Rebuild the sandbox.`,
      );
    }
  }
}

/**
 * The guest's WIT `tick`.
 *
 * @param parts The guest.
 * @param frameInput This step's `frame-input`.
 * @returns The reused `frame-output`; a dead guest's carries no new work.
 */
export function tickGuest(parts: GuestParts, frameInput: FrameInput): FrameOutput {
  const { rt, output } = parts;
  checkRealm(rt);
  if (rt.dead) {
    output.transforms = rt.packer.pack();
    output.commands = rt.commands.list;
    output.localCommands = rt.localCommands.list;
    output.hud = undefined;
    output.ui = undefined;
    return output;
  }

  const previous = setActiveRuntime(rt);
  try {
    beginSpawnStep();
    if (rt.carryCommands) {
      rt.carryCommands = false;
    } else {
      rt.commands.reset();
      rt.localCommands.reset();
    }
    rt.hud.pending = undefined;

    decode(parts, frameInput);
    rt.bodyIndex.ingest(frameInput.bodies, rt.thingByBody);
    // The host may still be handing over its pre-restore telemetry. Retain the
    // saved integrator state for pending rebinds, then accept the next step.
    ingestVehicles(rt, frameInput.vehicles);
    for (let i = 0; i < rt.vehicleRemovals.length; i++) {
      const body = rt.vehicleRemovals[i];
      if (!rt.vehicles.has(body)) rt.commands.removeVehicle(body);
    }
    rt.vehicleRemovals.length = 0;
    for (let i = 0; i < rt.vehicleList.length; i++) {
      const record = rt.vehicleList[i];
      if (!record.bound) {
        rt.commands.removeVehicle(record.body);
        rt.commands.addVehicle(record.body, record.settings, record.state);
        record.bound = true;
      }
    }
    parts.builtins.look();
    parts.builtins.velocity();
    rt.camera.cameraCut = false;
    rt.cameraWritten = false;
    guard(parts.host, 'actors', stepActors, parts.ctx);
    runUserCode(parts);
    for (let i = 0; i < afterGameplayStep.length; i++)
      afterGameplayStep[i](parts.ctx, parts.definition);
    guard(parts.host, 'actor attachments', stepActorAttachments, parts.ctx);
    // the declared rig, unless the game placed the camera itself this tick
    if (!cameraWritten(rt)) parts.builtins.camera();
    guard(parts.host, 'camera managers', stepCameraManagers, parts.ctx);

    output.transforms = rt.packer.pack();
    output.commands = rt.commands.list;
    output.localCommands = rt.localCommands.list;
    const look =
      (rt.net.role === 'client' ? rt.players.handle(rt.net.localPlayer)?.camera.look : undefined) ??
      rt.look;
    output.look.yaw = Math.fround(look.yaw);
    output.look.pitch = Math.fround(look.pitch);
    roundCameraState(rt.camera);
    for (let i = 0; i < rt.commands.list.length; i++) {
      const command = rt.commands.list[i];
      if (command.tag === 'set-player-camera') roundCameraState(command.val.camera);
    }
    output.camera = rt.camera;
    output.hud = rt.hud.pending;
    output.ui = rt.ui.pending;
    if (rt.inputActionsPending) {
      // Metadata travels once, even when init/update also writes a UI model.
      const model = output.ui ? (JSON.parse(output.ui) as Record<string, unknown>) : {};
      model.inputActions = rt.inputActions.touchButtons;
      output.ui = JSON.stringify(model);
      rt.inputActionsPending = false;
    }
    output.ui = cameraEffectsUi(output.ui);
    rt.ui.pending = undefined;
    return output;
  } finally {
    setActiveRuntime(previous);
  }
}

/**
 * Whether the game's code placed the camera this tick. A function, not a field read: the write happens inside the
 * game's systems, where the type checker cannot follow it.
 *
 * @param rt The runtime.
 * @returns True when the built-in rig should stand aside.
 */
function cameraWritten(rt: { cameraWritten: boolean }): boolean {
  return rt.cameraWritten;
}
