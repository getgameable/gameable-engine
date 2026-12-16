import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createThirdPersonController,
  prefab,
  resetPrefabRegistry,
  type InputState,
  type MoveCharacterCmd,
} from '@gameable/sdk';
import { createPhysicsWorld, loadJolt, type JoltModule } from '@gameable/physics-jolt';
import { createInputState, createMockHost, press } from '@gameable/test-harness';
import {
  createGuest,
  defineGame,
  type Command,
  type FrameInput,
  type FrameOutput,
  type GameContext,
  type GameEvent,
  type GameSpec,
  type PlayerInput,
} from '@gameable/sdk';
import type { InputSnapshot, LoopEngine } from '@gameable/wasm-host';
import type { HostContext } from '@gameable/core';
import { TOUCH_PAD_INDEX } from '@gameable/sdk/keycodes';
import { bodyAdapter } from './predictTesting';

import { INPUT_FRAME_BYTES } from '../protocol/constants';
import { InputCodec } from '../protocol/InputCodec';
import { RoomInputs } from '../server/room/RoomInputs';
import { RoomPlayer } from '../server/room/RoomPlayer';
import { fakePhysics } from '../server/room/replicatorTesting';
import { ClientLoop } from './ClientLoop';
import type { NetService } from './NetService';

// Build a real SDK guest and capture the context its update saw.
function rig(spec: GameSpec, options?: string) {
  let context: GameContext | undefined;
  const host = createMockHost({ strictAssets: false });
  const guest = createGuest(
    host,
    defineGame({
      ...spec,
      update: (ctx) => {
        context = ctx;
        spec.update?.(ctx);
      },
    }),
  );
  guest.init({
    seed: 12345,
    fixedHz: 60,
    viewportWidth: 800,
    viewportHeight: 600,
    devMode: true,
    options,
  });
  return { guest, host, ctx: () => context! };
}

// Mutable input with pointer lock on.
function stubInput() {
  const state = createInputState();
  state.mouse.locked = true;
  return state;
}

const hold = press;

// One room join event.
function joined(player: number): GameEvent {
  return { tag: 'player-joined', val: { player, name: 'test', data: undefined } };
}

// The input frame shared by the controller regression paths.
function roomFrame(
  frame: number,
  events: readonly GameEvent[] = [],
  players: readonly PlayerInput[] = [],
): FrameInput {
  return {
    frame,
    dt: Math.fround(1 / 60),
    elapsed: Math.fround(frame / 60),
    input: stubInput(),
    bodies: new Float32Array(0),
    contacts: [],
    events,
    players,
  };
}

// Keep the requested command payloads.
function payloads<T>(commands: readonly Command[], tag: Command['tag']): T[] {
  return commands.filter((command) => command.tag === tag).map((command) => command.val as T);
}

// Real, unobstructed Jolt character; disposed after each test.
function thirdPersonPhysics(jolt: JoltModule) {
  const world = createPhysicsWorld(jolt, { gravity: [0, 0, 0], maxBodies: 8 });
  const rows = new Float32Array(15);
  const pose = new Float32Array(7);
  let body = 0;
  return {
    world,
    rows: () => rows.subarray(0, world.readBodies(rows) * 15),
    advance: (bodyId: number) => {
      world.step(1 / 60);
      world.readBodyPose(bodyId, pose, 0);
      return pose;
    },
    step: (output: FrameOutput) => {
      for (const command of output.commands) {
        if (command.tag === 'add-body') {
          const args = command.val;
          body = args.body;
          world.addBody({
            id: body,
            shape: 'capsule',
            kind: 'character',
            dims: [args.shape.halfExtents.x, args.shape.halfExtents.y],
            position: [args.position.x, args.position.y, args.position.z],
            rotation: [0, 0, 0, 1],
            mass: args.mass,
            friction: args.friction,
            restitution: args.restitution,
            layer: 1,
            mask: 0xffff,
            flags: { lockRotation: true, noSleep: true },
          });
        } else if (command.tag === 'move-character') {
          const v = command.val.desiredVelocity;
          world.moveCharacter(command.val.body, [v.x, v.y, v.z]);
        }
      }
      world.step(1 / 60);
      world.readBodyPose(body, pose, 0);
      return pose;
    },
  };
}

/** Exercise the real loop's input preparation without a renderer or a socket. */
class InputPage extends ClientLoop {
  receive(): void {
    this.beginStep();
  }
  read(state: InputState): InputSnapshot {
    const snapshot = this.args.inputState;
    snapshot.down = state.keys.down as Uint32Array;
    snapshot.pressed = state.keys.pressed as Uint32Array;
    snapshot.released = state.keys.released as Uint32Array;
    Object.assign(snapshot.mouse, state.mouse);
    snapshot.gamepads = state.gamepads;
    snapshot.focused = state.focused;
    this.readInput();
    return snapshot;
  }

  run(frame: number, rows: Float32Array, events: readonly GameEvent[]): void {
    Object.assign(this.args, {
      frame,
      dt: Math.fround(1 / 60),
      elapsed: frame / 60,
      bodies: rows,
      bodyCount: rows.length / 15,
      events,
      players: this.readPlayers(),
    });
    this.step(this.encoder.encode(this.args));
  }
}

const CLIENT = '{"net":{"role":"client","localPlayer":1,"predict":true}}';
const AUTHORITY = '{"net":{"role":"authority"}}';
const SENSITIVITY = 0.0024;
const TICKS = 90;
const cleanup: (() => void)[] = [];
afterEach(() => {
  while (cleanup.length > 0) cleanup.pop()!();
});

describe('third-person predicted and authority camera-relative walking', () => {
  beforeEach(resetPrefabRegistry);

  for (const coalesced of [false, true]) {
    for (const yaw of [Math.PI / 2, Math.PI, -Math.PI + 0.01]) {
      it(`agrees after orbiting to ${String(yaw)} and moving the unlocked mouse (coalesced=${String(coalesced)})`, async () => {
        const jolt = await loadJolt();
        const predictedPhysics = thirdPersonPhysics(jolt);
        const authorityPhysics = thirdPersonPhysics(jolt);
        cleanup.push(
          () => {
            predictedPhysics.world.dispose();
          },
          () => {
            authorityPhysics.world.dispose();
          },
        );
        const Body = prefab({
          name: 'walker',
          body: { shape: 'capsule', dims: [0.35, 0.8], kind: 'character' },
        });
        const localController = createThirdPersonController();
        const serverController = createThirdPersonController();
        let own = 0;
        // Reach the requested velocity within one step: coalescing changes the
        // number of simulation ticks, while this test compares control at each ack.
        const client = rig(
          {
            rules: { acceleration: 10000, deceleration: 10000 },
            player: { sensitivity: SENSITIVITY },
            init: (ctx) => {
              localController.reset(ctx);
              own = ctx.spawn(Body, { x: 0, y: 0, z: 0 });
            },
            systems: [
              {
                on: 'client',
                run: (ctx) => {
                  localController.updateLocal(ctx, own);
                },
              },
            ],
          },
          CLIENT,
        );
        cleanup.push(() => {
          client.guest.shutdown();
        });
        const room = new RoomPlayer(1, 'test', 'p1', 'test', 0);
        const inputs = new RoomInputs();
        inputs.add(1);
        const codec = new InputCodec();
        const buffer = new DataView(new ArrayBuffer(INPUT_FRAME_BYTES));
        const decoded = new RoomPlayer(1, 'test', 'p1', 'test', 0).pending;
        let local: FrameOutput;
        let sent = 0;
        const stepped: (() => void)[] = [];
        const predictionWorld = Object.assign(predictedPhysics.world, {
          debugWireframe: () => undefined,
        });
        const adapter = bodyAdapter(() => predictionWorld);
        const net = {
          localPlayer: 1,
          localEntity: 1,
          sendHz: 60,
          start: () => undefined,
          welcomes: 0,
          drainCommands: () => undefined,
          drainRows: (sink: import('./NetService').FramedRowSink) => {
            sink.player?.({
              entity: 1,
              seq: 0,
              spawn: 1,
              position: new Float32Array(3),
              velocity: new Float32Array(3),
              flags: 0,
            });
          },
          sendInput: (seq: number, snapshot: InputSnapshot) => {
            // The send must follow the guest's camera constraints for this exact sequence.
            expect(snapshot.control?.yaw).toBe(local.look?.yaw);
            expect(snapshot.control?.pitch).toBe(local.look?.pitch);
            sent = seq;
            const bytes = codec.encode(buffer, seq, snapshot);
            expect(codec.decode(new Uint8Array(buffer.buffer, 0, bytes), decoded)).not.toBeNull();
            // Simulate pointer deltas lost in transit: absolute look must still agree.
            decoded.mouse.dx = decoded.mouse.dy = 0;
            room.absorb(seq, decoded);
          },
        } as unknown as NetService;
        const page = new InputPage(
          {
            modules: {
              tryGet: (id: string) => (id === 'physics' ? predictedPhysics.world : undefined),
              fixedUpdateHooks: [],
            },
            events: {
              on: (_name: string, callback: () => void) => {
                stepped.push(callback);
                return () => undefined;
              },
            },
          } as unknown as LoopEngine,
          adapter,
          net,
          {
            dead: false,
            error: null,
            mode: 'direct',
            tick: (input) => {
              local = client.guest.tick({ ...input, frame: Number(input.frame) });
              return local;
            },
            init: () => undefined,
            shutdown: () => undefined,
            snapshot: () => new Uint8Array(0),
            restore: () => undefined,
          },
          { predict: true },
        );
        page.init({ config: { fixedHz: 60 } } as HostContext);
        const keys = stubInput();
        const predicted = { x: 0, z: 0 };
        const authoritative = { x: 0, z: 0 };
        const received: { input: InputState; seq: number }[] = [];
        const velocities: { x: number; z: number }[] = [];
        const looks: { yaw: number; pitch: number }[] = [];
        const step = (frame: number, walking = false): void => {
          page.receive();
          page.read(keys);
          page.run(frame, predictedPhysics.rows(), frame === 0 ? [joined(1)] : []);
          expect(sent).toBe(frame + 1);
          // Predictor applied the local guest's body commands through the page adapter.
          const position = predictedPhysics.advance(1);
          for (const callback of stepped) callback();
          looks.push({ ...local.look! });
          const a = payloads<MoveCharacterCmd>(local.commands, 'move-character')[0].desiredVelocity;
          velocities.push({ x: a.x, z: a.z });
          // Exercise both RoomPlayer coalescing and RoomInputs coalescing.
          if (!coalesced || frame < 3 || frame % 2 === 0) {
            inputs.absorb(1, room.pendingSeq, room.pending);
            room.consumed();
          }
          if (!coalesced || frame < 3 || frame % 4 === 0 || frame === TICKS + 2) {
            inputs.absorb(1, room.pendingSeq, room.pending);
            room.consumed();
            received.push({ input: structuredClone(inputs.snapshotFor(1)), seq: inputs.seqFor(1) });
            inputs.consumed();
            expect(inputs.appliedFor(1)).toBe(sent);
          }
          if (!walking) return;
          predicted.x = position[0];
          predicted.z = position[2];
        };
        step(0); // Both seat controllers have now initialized their cameras.
        // Whole wire pixels, including the codec's rounding at the wrap boundary.
        keys.mouse.dx = Math.round(-yaw / SENSITIVITY);
        step(1);
        const cameraYaw = client.ctx().localPlayer!.camera.look.yaw;
        const forward = { x: -Math.sin(cameraYaw), z: -Math.cos(cameraYaw) };
        // Unlocked pointer motion must not turn either player's control rotation.
        keys.mouse.locked = false;
        keys.mouse.dx = Math.round(Math.PI / SENSITIVITY);
        step(2);
        keys.mouse.locked = true;
        keys.mouse.dx = 0;
        hold(keys, 'W');
        for (let frame = 3; frame < TICKS + 3; frame += 1) {
          // Touch-only middle section, with no keyboard fallback in the room.
          keys.keys.down.fill(0);
          if (frame >= 33 && frame < 63) {
            keys.gamepads = [
              {
                index: TOUCH_PAD_INDEX,
                connected: true,
                axes: [0.35, -0.8, 0, 0, 0, 0],
                buttons: 0,
                pressed: 0,
                released: 0,
              },
            ];
          } else {
            keys.gamepads = [];
            hold(keys, 'W');
          }
          // Pitch hits a game clamp, then reverses within one coalesced room tick.
          keys.mouse.dy = frame === 34 ? 10000 : frame === 35 ? -200 : 0;
          step(frame, true);
        }
        const localState = localController.stateOf(1)!;
        const facing = localState.facing;
        expect(client.host.log_).toEqual([]);
        client.guest.shutdown(); // Direct guests share ECS stores: replay in a fresh realm epoch.
        const authority = rig(
          {
            rules: { acceleration: 10000, deceleration: 10000 },
            player: { prefab: Body, sensitivity: SENSITIVITY },
            init: (ctx) => {
              serverController.reset(ctx);
            },
            systems: [
              {
                on: 'authority',
                run: (ctx) => {
                  serverController.updatePlayers(ctx);
                },
              },
            ],
          },
          AUTHORITY,
        );
        cleanup.push(() => {
          authority.guest.shutdown();
        });
        for (let frame = 0; frame < received.length; frame += 1) {
          const remoteFrame = roomFrame(frame, frame === 0 ? [joined(1)] : [], [
            { player: 1, seq: received[frame].seq, input: received[frame].input },
          ]);
          remoteFrame.bodies = authorityPhysics.rows();
          const out = authority.guest.tick(remoteFrame);
          const position = authorityPhysics.step(out);
          const ack = received[frame].seq;
          expect(authority.ctx().players.get(1)!.seq).toBe(ack);
          expect(authority.ctx().players.get(1)!.camera.look.yaw).toBeCloseTo(
            looks[ack - 1].yaw,
            6,
          );
          expect(authority.ctx().players.get(1)!.camera.look.pitch).toBeCloseTo(
            looks[ack - 1].pitch,
            6,
          );
          if (ack < 4) continue;
          const b = payloads<MoveCharacterCmd>(out.commands, 'move-character')[0].desiredVelocity;
          authoritative.x = position[0];
          authoritative.z = position[2];
          expect(b.x).toBeCloseTo(velocities[ack - 1].x, 5);
          expect(b.z).toBeCloseTo(velocities[ack - 1].z, 5);
        }
        for (const position of [predicted, authoritative]) {
          expect(position.x * forward.x + position.z * forward.z).toBeGreaterThan(
            coalesced ? 1 : 4,
          );
        }
        if (!coalesced) {
          expect(predicted.x).toBeCloseTo(authoritative.x, 5);
          expect(predicted.z).toBeCloseTo(authoritative.z, 5);
        }
        const remote = serverController.stateOf(1)!;
        expect(Math.sin(facing)).toBeCloseTo(forward.x, 5);
        expect(Math.cos(facing)).toBeCloseTo(forward.z, 5);
        expect(Math.sin(remote.facing)).toBeCloseTo(forward.x, 5);
        expect(Math.cos(remote.facing)).toBeCloseTo(forward.z, 5);
        expect(authority.host.log_).toEqual([]);
      });
    }
  }
});

it('page and room look stay in parity across a possess in the middle of the stream', () => {
  const client = rig(
    {
      init: (ctx) => {
        ctx.camera.look.pitch = -0.3;
      },
    },
    CLIENT,
  );
  const codec = new InputCodec();
  const wire = new DataView(new ArrayBuffer(INPUT_FRAME_BYTES));
  const decoded = new RoomPlayer(1, 'test', 'p1', 'test', 0).pending;
  let local: FrameOutput;
  let generation = 0;
  const net = {
    localPlayer: 1,
    localEntity: 0,
    welcomes: 0,
    sendHz: 60,
    start: () => undefined,
    drainCommands: () => undefined,
    drainRows: (sink: import('./NetService').FramedRowSink) => {
      sink.player?.({
        entity: 2,
        seq: 0,
        spawn: generation,
        position: new Float32Array(3),
        velocity: new Float32Array(3),
        flags: 0,
      });
    },
    sendInput: (seq: number, input: InputSnapshot) => {
      const bytes = codec.encode(wire, seq, input);
      codec.decode(new Uint8Array(wire.buffer, 0, bytes), decoded);
    },
  } as unknown as NetService;
  const page = new InputPage(
    {
      modules: { tryGet: () => undefined, fixedUpdateHooks: [] },
    } as unknown as LoopEngine,
    bodyAdapter(fakePhysics),
    net,
    {
      dead: false,
      error: null,
      mode: 'direct',
      tick: (input) => {
        local = client.guest.tick({ ...input, frame: Number(input.frame) });
        return local;
      },
      init: () => undefined,
      shutdown: () => undefined,
      snapshot: () => new Uint8Array(0),
      restore: () => undefined,
    },
  );
  const keys = stubInput();
  const stream: { input: InputState; look: { yaw: number; pitch: number } }[] = [];
  for (let frame = 0; frame < 30; frame += 1) {
    // The possess occurs after frame 15's input; its trailer arrives before frame 16.
    generation = frame >= 16 ? 1 : 0;
    page.receive();
    keys.mouse.dx = frame === 15 ? 0 : 8;
    page.read(keys);
    page.run(frame, new Float32Array(0), frame === 0 ? [joined(1)] : []);
    stream.push({
      input: {
        keys: {
          down: decoded.down.slice(),
          pressed: decoded.pressed.slice(),
          released: decoded.released.slice(),
        },
        mods: { ...decoded.mods },
        mouse: { x: 0, y: 0, ...decoded.mouse, locked: true },
        focused: true,
        gamepads: [],
        control: { ...decoded.control },
      },
      look: { ...local!.look! },
    });
  }
  client.guest.shutdown(); // Direct guests share component storage: replay in a fresh realm.
  const authority = rig(
    {
      init: (ctx) => {
        ctx.camera.look.pitch = -0.3;
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 15) ctx.players.get(1)!.possess(2);
        },
      ],
    },
    AUTHORITY,
  );
  for (let frame = 0; frame < stream.length; frame += 1) {
    const out = authority.guest.tick(
      roomFrame(frame, frame === 0 ? [joined(1)] : [], [
        { player: 1, seq: frame + 1, input: stream[frame].input },
      ]),
    );
    const player = authority.ctx().players.get(1)!;
    expect(out.commands.filter((c) => c.tag === 'set-player-entity')).toHaveLength(
      frame === 15 ? 1 : 0,
    );
    if (frame === 15) {
      expect(player.camera.look.yaw).toBe(0);
      continue; // The page learns this reset in the next rows frame.
    }
    expect(stream[frame].look.yaw).toBeCloseTo(player.camera.look.yaw, 6);
    expect(stream[frame].look.pitch).toBeCloseTo(player.camera.look.pitch, 6);
    expect(player.spawn).toBe(frame >= 15 ? 1 : 0);
  }
  authority.guest.shutdown();
});
