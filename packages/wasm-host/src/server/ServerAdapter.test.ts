import { describe, expect, it } from 'vitest';
import type { PhysicsService } from '@gameable/physics-jolt';
import type { AddBodyCmd, CameraState, Command, FrameOutput } from '@gameable/sdk';

import { applyOutput } from '../apply';
import { createServerAdapter } from './createServerAdapter';

/** @returns A physics stand-in recording calls. */
function fakePhysics(): PhysicsService & { calls: string[] } {
  const calls: string[] = [];
  const rec =
    (name: string) =>
    (...a: unknown[]) => {
      calls.push(`${name}:${JSON.stringify(a[0])}`);
    };
  return {
    calls,
    addBody: rec('addBody'),
    removeBody: rec('removeBody'),
    setTransform: rec('setTransform'),
    setVelocity: rec('setVelocity'),
    applyImpulse: rec('applyImpulse'),
    setEnabled: rec('setEnabled'),
    moveCharacter: rec('moveCharacter'),
    groundState: () => 'on-ground',
  } as never;
}

const spawn = (entity: number): Command => ({
  tag: 'spawn' as const,
  val: {
    entity,
    asset: 7,
    position: { x: 1, y: 2, z: 3 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    scale: { x: 1, y: 1, z: 1 },
    parent: undefined,
    visible: true,
    name: 'crate',
  },
});

/**
 * A whole `add-body`, as the guest's WIT decoding always delivers one.
 *
 * @param body Body id.
 * @param entity Entity id.
 * @returns The command.
 */
const addBody = (body: number, entity: number): Command => ({
  tag: 'add-body',
  val: {
    body,
    entity,
    kind: 'dynamic',
    shape: { kind: 'box', halfExtents: { x: 0.5, y: 0.5, z: 0.5 }, asset: undefined },
    position: { x: 0, y: 1, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    mass: 1,
    friction: 0.5,
    restitution: 0,
    linearDamping: 0.05,
    angularDamping: 0.05,
    layer: { defaultLayer: true },
    mask: { defaultLayer: true },
    flags: {},
  } satisfies AddBodyCmd,
});

/** A whole camera; the adapter copies every field of it. */
const CAMERA: CameraState = {
  mode: 'first-person',
  projection: 'perspective',
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  target: undefined,
  fovYDeg: 75,
  near: 0.1,
  far: 1000,
  follow: undefined,
  armLength: 0,
  offset: { x: 0, y: 0, z: 0 },
};

const out = (commands: Command[], transforms = new Float32Array(12)): FrameOutput => ({
  transforms,
  localCommands: [],
  commands,
  camera: CAMERA,
  hud: undefined,
});

describe('createServerAdapter', () => {
  it('records a spawn and its transform', () => {
    const a = createServerAdapter(fakePhysics());
    a.beginTick();
    // Transforms are applied before commands, so a row for an entity spawned
    // in the same output finds no record; the row lands on the next tick, as
    // it does on the page.
    applyOutput(a, out([spawn(5)]));
    a.beginTick();
    const rows = new Float32Array([5, 1 | 2 | 4, 9, 8, 7, 0, 0, 0, 1, 2, 2, 2]);
    applyOutput(a, out([], rows));
    const rec = a.world.entities.get(5);
    expect(rec?.asset).toBe(7);
    expect(Array.from(rec?.position ?? [])).toEqual([9, 8, 7]);
    expect(rec?.name).toBe('crate');
  });

  it('writes only the lanes a transform row flags, and bumps serial', () => {
    const a = createServerAdapter(fakePhysics());
    a.beginTick();
    applyOutput(a, out([spawn(5)]));
    const spawnedAt = a.world.entities.get(5)?.serial ?? -1;
    a.beginTick();
    applyOutput(a, out([], new Float32Array([5, 1, 9, 8, 7, 0, 1, 0, 0, 4, 4, 4])));
    const rec = a.world.entities.get(5);
    expect(Array.from(rec?.position ?? [])).toEqual([9, 8, 7]);
    expect(Array.from(rec?.rotation ?? [])).toEqual([0, 0, 0, 1]);
    expect(Array.from(rec?.scale ?? [])).toEqual([1, 1, 1]);
    expect(rec?.serial).toBeGreaterThan(spawnedAt);
  });

  it('forwards physics commands and maps bodies to entities', () => {
    const p = fakePhysics();
    const a = createServerAdapter(p);
    a.beginTick();
    applyOutput(a, out([spawn(5), addBody(11, 5)]));
    expect(p.calls[0]).toMatch(/^addBody:/);
    expect(a.world.entityOfBody(11)).toBe(5);
    expect(a.world.entities.get(5)?.body).toBe(11);
    a.applyBodyRows(new Float32Array([11, 0, 4, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]), 1);
    expect(a.world.entities.get(5)?.position[1]).toBe(4);
  });

  it('maps add-body to the physics world as the page does', () => {
    const p = fakePhysics();
    const a = createServerAdapter(p);
    a.beginTick();
    applyOutput(a, out([spawn(5), addBody(11, 5)]));
    const args = JSON.parse(p.calls[0].slice('addBody:'.length)) as Record<string, unknown>;
    expect(args).toMatchObject({
      id: 11,
      shape: 'box',
      dims: [0.5, 0.5, 0.5],
      position: [0, 1, 0],
      rotation: [0, 0, 0, 1],
      kind: 'dynamic',
      layer: 1,
      mask: 1,
    });
  });

  it('keeps a rotation the guest authored this tick over the body row', () => {
    const a = createServerAdapter(fakePhysics());
    a.beginTick();
    applyOutput(a, out([spawn(5), addBody(11, 5)]));
    a.beginTick();
    applyOutput(a, out([], new Float32Array([5, 2, 0, 0, 0, 0, 1, 0, 0, 1, 1, 1])));
    a.applyBodyRows(new Float32Array([11, 3, 3, 3, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]), 1);
    const rec = a.world.entities.get(5);
    expect(Array.from(rec?.position ?? [])).toEqual([3, 3, 3]);
    expect(Array.from(rec?.rotation ?? [])).toEqual([0, 1, 0, 0]);
    a.beginTick();
    a.applyBodyRows(new Float32Array([11, 3, 3, 3, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1]), 1);
    expect(Array.from(rec?.rotation ?? [])).toEqual([0, 0, 0, 1]);
  });

  it('keeps say and play-sound as transient, cleared by beginTick', () => {
    const a = createServerAdapter(fakePhysics());
    a.beginTick();
    applyOutput(
      a,
      out([{ tag: 'say', val: { entity: 1, text: 'hi', audio: undefined, visemes: undefined } }]),
    );
    expect(a.transient.map((c) => c.tag)).toEqual(['say']);
    a.beginTick();
    expect(a.transient).toEqual([]);
  });

  it('copies transient commands and reuses the copies next tick', () => {
    const a = createServerAdapter(fakePhysics());
    const position = { x: 1, y: 2, z: 3 };
    const sound: Command = {
      tag: 'play-sound',
      val: { sound: 3, asset: 4, position, volume: 1, pitch: 1, looping: false, bus: 'sfx' },
    };
    a.beginTick();
    applyOutput(a, out([sound]));
    const first = a.transient[0];
    position.x = 99;
    expect(first).toEqual({ ...sound, val: { ...sound.val, position: { x: 1, y: 2, z: 3 } } });
    a.beginTick();
    applyOutput(a, out([sound]));
    expect(a.transient[0]).toBe(first);
    expect(first.tag === 'play-sound' && first.val.position?.x).toBe(99);
  });

  it('copies the camera and HUD onto player 0', () => {
    const a = createServerAdapter(fakePhysics());
    const camera = {
      mode: 'third-person',
      projection: 'perspective',
      position: { x: 1, y: 2, z: 3 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      target: undefined,
      fovYDeg: 60,
      near: 0.1,
      far: 500,
      follow: 5,
      armLength: 4,
      offset: { x: 0, y: 1, z: 0 },
    } satisfies CameraState;
    a.beginTick();
    applyOutput(a, { ...out([]), camera, hud: '{"hp":3}' });
    camera.position.x = 42;
    expect(a.perPlayer[0].camera?.position.x).toBe(1);
    expect(a.perPlayer[0].camera?.follow).toBe(5);
    expect(a.perPlayer[0].hud).toBe('{"hp":3}');
    a.beginTick();
    applyOutput(a, out([]));
    expect(a.perPlayer[0].hud).toBe('{"hp":3}');
  });

  it('despawn removes the record and its body mapping', () => {
    const a = createServerAdapter(fakePhysics());
    a.beginTick();
    applyOutput(a, out([spawn(5), addBody(11, 5), { tag: 'despawn', val: 5 }]));
    expect(a.world.entities.has(5)).toBe(false);
    expect(a.world.entityOfBody(11)).toBe(0);
  });

  it('remove-body forgets the body on the record and in physics', () => {
    const p = fakePhysics();
    const a = createServerAdapter(p);
    a.beginTick();
    applyOutput(a, out([spawn(5), addBody(11, 5), { tag: 'remove-body', val: 11 }]));
    expect(a.world.entities.get(5)?.body).toBeUndefined();
    expect(a.world.entityOfBody(11)).toBe(0);
    expect(p.calls).toContain('removeBody:11');
  });

  it('records animation and character state on the entity', () => {
    const a = createServerAdapter(fakePhysics());
    a.beginTick();
    applyOutput(
      a,
      out([
        spawn(5),
        {
          tag: 'set-anim',
          val: { entity: 5, clip: 'walk', looping: true, speed: 2, fadeMs: 0, weight: 1 },
        },
        {
          tag: 'spawn-character',
          val: {
            entity: 5,
            bundle: 9,
            position: { x: 0, y: 0, z: 0 },
            rotation: { x: 0, y: 0, z: 0, w: 1 },
          },
        },
        {
          tag: 'set-character-state',
          val: { entity: 5, state: 'run', velocity: { x: 1, y: 0, z: 0 }, grounded: false },
        },
      ]),
    );
    const rec = a.world.entities.get(5);
    expect(rec?.anim).toEqual({ clip: 'walk', looping: true, speed: 2 });
    expect(rec?.character).toEqual({
      bundle: 9,
      state: 'run',
      grounded: false,
      velocity: { x: 1, y: 0, z: 0 },
    });
  });

  it('warns once for commands a server cannot honour', () => {
    const warnings: string[] = [];
    const a = createServerAdapter(fakePhysics(), { warn: (m) => warnings.push(m) });
    a.beginTick();
    const lock: Command = { tag: 'set-pointer-lock', val: true };
    applyOutput(a, out([lock, lock, { tag: 'set-time-scale', val: 0.5 }]));
    expect(warnings).toHaveLength(2);
  });

  it("forwards the thing command to a things door, and warns once without one (a made world's things are a page's)", () => {
    const warnings: string[] = [];
    const asked: string[] = [];
    const a = createServerAdapter(fakePhysics(), {
      warn: (m) => warnings.push(m),
      things: {
        thing: (action, thing, x, y, z) => {
          asked.push(`${action} ${String(thing)} ${String(x)},${String(y)},${String(z)}`);
        },
      },
    });
    a.beginTick();
    const drive: Command = {
      tag: 'thing',
      val: { action: 'drive', thing: 3, vector: { x: 0.5, y: 0, z: 1 } },
    };
    applyOutput(a, out([drive, drive]));
    expect(asked).toEqual(['drive 3 0.5,0,1', 'drive 3 0.5,0,1']);
    expect(warnings).toEqual([]);
    const b = createServerAdapter(fakePhysics(), { warn: (m) => warnings.push(m) });
    b.beginTick();
    applyOutput(b, out([drive, drive]));
    expect(warnings).toHaveLength(1);
  });

  it("forwards ride to the things door and writes each rider's entity onto its seat after the rows (a seat's first step a teleport)", () => {
    const warnings: string[] = [];
    const rides: string[] = [];
    let snapNext = true;
    const a = createServerAdapter(fakePhysics(), {
      warn: (m) => warnings.push(m),
      things: {
        thing: () => undefined,
        ride: (thing, entity, options) => {
          rides.push(`${String(thing)} ${String(entity)} ${JSON.stringify(options)}`);
          return true;
        },
        riders: (write) => {
          write(5, 1, 2, 3, 0, 0.7071068, 0, 0.7071068, snapNext);
          snapNext = false;
        },
      },
    });
    a.beginTick();
    applyOutput(
      a,
      out([
        spawn(5),
        {
          tag: 'ride',
          val: { thing: 2, entity: 5, fitKnees: true, seatShift: { x: 0, y: 0.02, z: -0.08 } },
        },
      ]),
    );
    expect(rides).toEqual(['2 5 {"fitKnees":true,"seatShift":{"x":0,"y":0.02,"z":-0.08}}']);
    const record = a.world.get(5);
    expect(record).toBeDefined();
    if (record === undefined) return;
    const before = record.poseSerial;
    a.applyBodyRows(new Float32Array(0), 0);
    expect(Array.from(record.position)).toEqual([1, 2, 3]);
    expect(Array.from(record.rotation).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([
      0, 0.707107, 0, 0.707107,
    ]);
    expect(record.teleportedAt).toBe(a.world.frame);
    a.beginTick();
    a.applyBodyRows(new Float32Array(0), 0);
    expect(record.poseSerial).toBeGreaterThan(before);
    expect(record.teleportedAt).toBeLessThan(a.world.frame);
    expect(warnings).toEqual([]);
    const b = createServerAdapter(fakePhysics(), { warn: (m) => warnings.push(m) });
    b.beginTick();
    applyOutput(b, out([{ tag: 'ride', val: { thing: 2, entity: 5, fitKnees: false } }]));
    expect(warnings).toHaveLength(1);
  });

  it('forwards eject, hit and recover to the riders door, writes a thrown rider on its hips after the rows, and says fell and recovered', () => {
    const warnings: string[] = [];
    const asked: string[] = [];
    let thrownNow = false;
    const a = createServerAdapter(fakePhysics(), {
      warn: (m) => warnings.push(m),
      riders: {
        eject: (entity, linear, angular, centre) => {
          asked.push(
            `eject ${String(entity)} ${linear.join(',')} ${angular.join(',')} ${centre === null ? 'hips' : centre.join(',')}`,
          );
          thrownNow = true;
          return true;
        },
        hit: (entity, at, direction, strength) => {
          asked.push(
            `hit ${String(entity)} ${at.join(',')} ${direction.join(',')} ${String(strength)}`,
          );
          return thrownNow;
        },
        recover: (entity) => {
          asked.push(`recover ${String(entity)}`);
          thrownNow = false;
          return { position: [4, 0, 6], rotation: [0, 0, 0, 1] };
        },
        thrown: (write, say) => {
          if (!thrownNow) return;
          write(5, 1, 0.5, 2, 0, 0, 0, 1);
          say(5, 'fell');
        },
      },
    });
    a.beginTick();
    applyOutput(
      a,
      out([
        spawn(5),
        {
          tag: 'eject-character',
          val: { entity: 5, linear: { x: 10, y: 0, z: 0 }, angular: { x: 0, y: 1, z: 0 } },
        },
        {
          tag: 'hit-character',
          val: {
            entity: 5,
            at: { x: 1, y: 1, z: 2 },
            direction: { x: 1, y: 0, z: 0 },
            strength: { tag: 'push', val: 270 },
          },
        },
      ]),
    );
    expect(asked).toEqual(['eject 5 10,0,0 0,1,0 hips', 'hit 5 1,1,2 1,0,0 270']);
    const record = a.world.get(5);
    expect(record).toBeDefined();
    if (record === undefined) return;
    a.applyBodyRows(new Float32Array(0), 0);
    expect(Array.from(record.position)).toEqual([1, 0.5, 2]);
    expect(
      a.events.filter((e) => e.tag === 'anim-event').map((e) => JSON.stringify(e.val)),
    ).toEqual(['{"entity":5,"clip":"ragdoll","name":"fell","time":0}']);
    a.beginTick();
    applyOutput(a, out([{ tag: 'recover-character', val: 5 }]));
    expect(asked[2]).toBe('recover 5');
    expect(Array.from(record.position)).toEqual([4, 0, 6]);
    expect(record.teleportedAt).toBe(a.world.frame);
    // (the events stay on the list until the loop drains them)
    expect(a.events.filter((e) => e.tag === 'anim-event').map((e) => e.val.name)).toEqual([
      'fell',
      'recovered',
    ]);
    // A blow on a rider that is not thrown: a page's (the body is drawn there), said once.
    applyOutput(
      a,
      out([
        {
          tag: 'hit-character',
          val: {
            entity: 5,
            at: { x: 1, y: 1, z: 2 },
            direction: { x: 1, y: 0, z: 0 },
            strength: { tag: 'big' },
          },
        },
      ]),
    );
    expect(warnings).toHaveLength(1);
    const b = createServerAdapter(fakePhysics(), { warn: (m) => warnings.push(m) });
    b.beginTick();
    applyOutput(
      b,
      out([
        {
          tag: 'eject-character',
          val: { entity: 5, linear: { x: 1, y: 0, z: 0 }, angular: { x: 0, y: 0, z: 0 } },
        },
      ]),
    );
    expect(warnings).toHaveLength(2);
  });

  it('forwards a seated move, its stop and its target to the riders door and sends its moments as motion events', () => {
    const asked: string[] = [];
    let pendingMoment = false;
    const a = createServerAdapter(fakePhysics(), {
      riders: {
        eject: () => true,
        hit: () => true,
        recover: () => null,
        thrown: () => undefined,
        seatedMove: (entity, ask) => {
          asked.push(
            `move ${String(entity)} ${ask.move} ${ask.side} ${ask.hands} ${String(ask.rate)} ${ask.target?.join(',') ?? 'none'}`,
          );
          pendingMoment = true;
          return true;
        },
        stopSeatedMove: (entity) => {
          asked.push(`stop ${String(entity)}`);
          return true;
        },
        seatedTarget: (entity, target) => {
          asked.push(`target ${String(entity)} ${target?.join(',') ?? 'none'}`);
        },
        moves: (say) => {
          if (!pendingMoment) return;
          pendingMoment = false;
          say(5, {
            kind: 'contact',
            name: 'kick',
            reason: 'out-of-range',
            limb: 3,
            point: [1, 2, 3],
            velocity: [4, 0, 0],
            facing: 1.5,
            amount: 0.2,
          });
        },
      },
    });
    a.beginTick();
    applyOutput(
      a,
      out([
        spawn(5),
        {
          tag: 'seated-move',
          val: {
            entity: 5,
            move: 'kick',
            side: 'right',
            rate: 1,
            hands: 'hold',
            hold: false,
            target: { x: 1, y: 2, z: 3.5 },
          },
        },
        { tag: 'seated-target', val: { entity: 5, target: { x: 1, y: 2, z: 3.4 } } },
        { tag: 'stop-seated-move', val: 5 },
      ]),
    );
    expect(asked).toEqual(['move 5 kick right hold 1 1,2,3.5', 'target 5 1,2,3.4', 'stop 5']);
    a.applyBodyRows(new Float32Array(0), 0);
    const moments = a.events
      .filter((e) => e.tag === 'motion-event')
      .map((e) => JSON.stringify(e.val));
    expect(moments).toEqual([
      '{"entity":5,"kind":"contact","name":"kick","reason":"out-of-range","limb":3,"object":-1,"point":{"x":1,"y":2,"z":3},"velocity":{"x":4,"y":0,"z":0},"facing":1.5,"amount":0.2}',
    ]);
  });

  it('snapshot is JSON with plain arrays', () => {
    const a = createServerAdapter(fakePhysics());
    a.beginTick();
    applyOutput(a, out([spawn(5)]));
    const json = JSON.stringify(a.world.snapshot());
    expect(
      (JSON.parse(json) as { entities: { position: number[] }[] }).entities[0].position,
    ).toEqual([1, 2, 3]);
  });
});
