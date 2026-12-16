/** A modular race client and real Jolt world, driven without a room or browser. */
import { createHeadlessEngine } from 'gameable/core/headless';
import type { FrameTiming } from 'gameable/core';
import { createClientLoop } from 'gameable/net/client';
import { physics } from 'gameable/physics';
import { Object3D, Scene } from 'three/webgpu';
import type { InputState } from 'gameable/input';
import { keyIndex } from 'gameable/sdk/keycodes';
import { AUTHORITY_SENDER } from 'gameable/sdk/wire';
import { createDirectSandbox, createGameSlot } from 'gameable/host';
import { createMockHost } from 'gameable/test';
import { BODY_STRIDE, type AddBodyCmd, type CameraState } from 'gameable';
import { bodyAdapter, fakeInput } from '../../../packages/net/src/client/predictTesting';
import { ScriptedNet } from '../../../packages/net/src/client/scriptedNet';
import { encodeRows } from '../../../packages/net/src/protocol/rowsFunctions';
import { PlayerRowFlag, RowFlag } from '../../../packages/net/src/protocol/constants';
import { PlayerCommands } from '../../../packages/wasm-host/src/adapter/PlayerCommands';
import game from '../../race-modular/src/game';
import { settings } from './predictionSettings';
const MAX_ENTITIES = settings.world.maxEntities;
const SPAWNS = settings.gameplay.spawns;
const MOVERS = settings.gameplay.movers;
const PHYSICS_OPTIONS = { gravity: settings.physics.gravity as [number, number, number] };
import { installPredictionCourse } from '../src/predictionCourse';
import { predictionMovers } from '../src/predictionMovers';
import { renderedAdapter } from './predictionRenderedAdapter';

export const LOCAL_ENTITY = 40;
export const REMOTE_ENTITY = 41;
export const MOVER_ENTITY_BASE = 80;

export async function predictedClient(seat = 0, release = true, render = false) {
  const input = fakeInput();
  const slot = createGameSlot();
  const scene = new Scene();
  const movers = predictionMovers(settings.gameplay, () => scene);
  const engine = await createHeadlessEngine({
    modules: [input, physics(PHYSICS_OPTIONS), movers, slot.module],
    fixedHz: 60,
  });
  const world = engine.get('physics');
  installPredictionCourse(world, settings.gameplay);
  const beforeJoinBodies = world.bodyCount;
  const net = new ScriptedNet();
  net.maxPlayers = 12;
  const rendered = render ? renderedAdapter(engine, scene, net) : undefined;
  const adapter = rendered?.adapter ?? bodyAdapter(() => world);
  const roots = new Map<number, Object3D>();
  if (!rendered) {
    const spawn = adapter.spawn.bind(adapter);
    adapter.spawn = (entity, asset, position, rotation, scale, flags) => {
      spawn(entity, asset, position, rotation, scale, flags);
      const root = new Object3D();
      root.name = flags.name ?? '';
      root.position.set(position.x, position.y, position.z);
      root.quaternion.set(rotation.x, rotation.y, rotation.z, rotation.w);
      roots.set(entity, root);
      scene.add(root);
    };
    const write = adapter.setTransformFromHost.bind(adapter);
    adapter.setTransformFromHost = (entity, flags, position, rotation, scale) => {
      write(entity, flags, position, rotation, scale);
      const root = roots.get(entity);
      if (!root) return;
      if (flags & RowFlag.POSITION) root.position.set(position[0], position[1], position[2]);
      if (flags & RowFlag.ROTATION)
        root.quaternion.set(rotation[0], rotation[1], rotation[2], rotation[3]);
    };
    const despawn = adapter.despawn.bind(adapter);
    adapter.despawn = (entity) => {
      despawn(entity);
      roots.get(entity)?.removeFromParent();
      roots.delete(entity);
    };
  }
  const players = new PlayerCommands({ localPlayer: () => net.localPlayer }, () => undefined);
  const shown: CameraState[] = [];
  players.show({
    setCamera: (camera) => shown.push(structuredClone(camera)),
    setHud: () => undefined,
  });
  const begin = adapter.beginFixedStep.bind(adapter);
  const add = adapter.addBody.bind(adapter);
  let body = 0;
  let ownEntity = 0;
  const ownPosition = new Float32Array(3);
  adapter.beginFixedStep = () => {
    begin();
    players.beginStep();
  };
  adapter.setPlayerCamera = players.methods.setPlayerCamera;
  adapter.setCamera = (camera) => {
    if (!players.ownsCamera) shown.push(structuredClone(camera));
  };
  adapter.addBody = (args: AddBodyCmd) => {
    if (args.kind === 'character' && args.body !== 0) {
      body = args.body;
      ownEntity = args.entity;
    }
    add(args);
  };
  const applyBodies = adapter.applyBodyRows.bind(adapter);
  adapter.applyBodyRows = (rows, count) => {
    applyBodies(rows, count);
    for (let i = 0; i < count; i += 1)
      if (rows[i * BODY_STRIDE] === body)
        ownPosition.set(rows.subarray(i * BODY_STRIDE + 1, i * BODY_STRIDE + 4));
  };
  const sandbox = createDirectSandbox({
    mode: 'direct',
    game,
    host: createMockHost({ assets: game.assets }),
  });
  await slot.attach(
    createClientLoop(engine, adapter, net, sandbox, {
      predict: true,
      entityBase: MAX_ENTITIES,
    }),
    engine.ctx,
  );
  engine.step(0);
  net.welcome(seat);
  net.localEntity = LOCAL_ENTITY;
  // The welcome's draw-only player spawns: no remote bodies enter page physics.
  for (const entity of [LOCAL_ENTITY, REMOTE_ENTITY])
    net.cmd({
      tag: 'spawn',
      val: {
        entity,
        asset: undefined,
        position: { x: SPAWNS[seat][0], y: SPAWNS[seat][1], z: SPAWNS[seat][2] },
        rotation: { x: 0, y: 0, z: 0, w: 1 },
        scale: { x: 1, y: 1, z: 1 },
        visible: true,
      },
    });
  if (rendered)
    for (const entity of [LOCAL_ENTITY, REMOTE_ENTITY]) {
      net.cmd({
        tag: 'add-body',
        val: {
          body: 0,
          entity,
          kind: 'character',
          shape: { kind: 'capsule', halfExtents: { x: 0.35, y: 0.8, z: 0.35 } },
          position: { x: SPAWNS[seat][0], y: SPAWNS[seat][1], z: SPAWNS[seat][2] },
          rotation: { x: 0, y: 0, z: 0, w: 1 },
          mass: 75,
          friction: 0.5,
          restitution: 0,
          linearDamping: 0,
          angularDamping: 0,
          layer: {},
          mask: {},
          flags: {},
        },
      });
      net.cmd({
        tag: 'spawn-character',
        val: {
          entity,
          bundle: 1,
          position: { x: SPAWNS[seat][0], y: SPAWNS[seat][1], z: SPAWNS[seat][2] },
          rotation: { x: 0, y: 0, z: 0, w: 1 },
        },
      });
    }
  for (let i = 0; i < MOVERS.length; i += 1) {
    const p = MOVERS[i];
    net.cmd({
      tag: 'spawn',
      val: {
        entity: MOVER_ENTITY_BASE + i,
        name: p.id,
        asset: undefined,
        position: { x: p.position[0], y: p.position[1], z: p.position[2] },
        rotation: {
          x: p.collider.rotation[0],
          y: p.collider.rotation[1],
          z: p.collider.rotation[2],
          w: p.collider.rotation[3],
        },
        scale: { x: 1, y: 1, z: 1 },
        visible: true,
      },
    });
  }
  let seq = 0;
  let time = 0;
  let authorityFrame = 0;
  const pushRows = net.pushRows.bind(net);
  net.pushRows = (frame, rows) => {
    // Explicit entity rows and player trailers share one authority clock.
    authorityFrame = Math.max(authorityFrame, frame);
    pushRows(frame, rows);
  };
  const pose = new Float32Array(7);
  const state = (engine.modules.tryGet('input') as { state: InputState }).state;
  function frame(dt = 1 / 60): FrameTiming {
    time += dt * 1000;
    const timing = engine.step(time);
    if (timing.substeps > 0) state.keysPressed.fill(0);
    seq += timing.substeps;
    return timing;
  }
  function trailer(
    position: ArrayLike<number>,
    flags: number = PlayerRowFlag.GROUNDED,
    velocity: ArrayLike<number> = [0, 0, 0],
    ackLag = 0,
  ): void {
    const out = new DataView(new ArrayBuffer(128));
    const length = encodeRows(out, ++authorityFrame, seq - ackLag, {
      count: 0,
      entity: () => 0,
      flags: () => 0,
      position: () => position,
      rotation: () => [0, 0, 0, 1],
      scale: () => [1, 1, 1],
      player: { entity: LOCAL_ENTITY, flags, position, velocity },
    });
    net.pushFrame(new Uint8Array(out.buffer.slice(0, length)));
  }
  function freeze(frozen: boolean): void {
    net.msg(AUTHORITY_SENDER, 'race-freeze', JSON.stringify({ frozen }));
  }
  function press(key: string): void {
    input.hold(key);
    const bit = keyIndex(key);
    state.keysPressed[bit >> 5] |= 1 << (bit & 31);
  }
  function drawn(): number[] {
    return (
      adapter.rows
        .filter((r) => r.entity === LOCAL_ENTITY && r.flags & RowFlag.POSITION)
        .at(-1)
        ?.position.slice(0, 3) ?? [NaN, NaN, NaN]
    );
  }
  // Settle on the actual course, then receive the initial authority placement.
  for (let i = 0; i < 12; i += 1) frame();
  world.readBodyPose(body, pose, 0);
  trailer(pose.subarray(0, 3));
  if (release) freeze(false);
  frame();
  return {
    engine,
    world,
    beforeJoinBodies,
    net,
    adapter,
    sandbox,
    input,
    shown,
    ownPosition,
    scene,
    movers,
    rendered,
    get body() {
      return body;
    },
    get ownEntity() {
      return ownEntity;
    },
    frame,
    trailer,
    freeze,
    press,
    drawn,
    close: () => engine.dispose(),
  };
}
