import { describe, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { settings } from './vehicleTestSettings';
import { CommandBuffer } from './commands';
import { makeVehicleState } from './vehicleTypes';
import { createGuest } from './runtime';
import { defineGame } from './defineGame';
import { physics } from './physics';
import { prefab, despawn } from './prefab';
import { RigidBody } from './ecs';
import { ingestVehicles } from './packing';

const controls = { throttle: 0.8, steer: -0.4, brake: 0, handbrake: 0 };

describe('vehicle commands', () => {
  it('owns rounded settings, state, controls and reset pose in pooled slots', () => {
    const commands = new CommandBuffer();
    const initial = makeVehicleState();
    initial.wheels[0].spin = 0.123456789;
    commands.addVehicle(1, settings, initial);
    commands.setVehicleInput(1, controls, 0.9);
    commands.resetVehicle(1, { x: 0, y: 1, z: 2 }, { x: 0, y: 0, z: 0, w: 1 });
    const first = commands.list.slice();
    const c = first[0];
    expect(c.tag).toBe('add-vehicle');
    if (c.tag !== 'add-vehicle') throw new Error('wrong tag');
    expect(c.val.settings).not.toBe(settings);
    expect(c.val.initialState.wheels[0].spin).toBe(Math.fround(initial.wheels[0].spin));
    const wheels = c.val.initialState.wheels;
    commands.reset();
    commands.addVehicle(2, settings, initial);
    commands.setVehicleInput(2, controls, 1);
    commands.resetVehicle(2, { x: 3, y: 4, z: 5 }, { x: 0, y: 0, z: 0, w: 1 });
    for (let i = 0; i < 3; i++) expect(commands.list[i]).toBe(first[i]);
    expect(c.val.initialState.wheels).toBe(wheels);
    expect(c.val.body).toBe(2);
  });

  it('decodes into retained wheel objects and snapshots/restores integration history lazily', () => {
    const host = createMockHost();
    const guest = createGuest(
      host,
      defineGame({
        init() {
          physics.vehicle.create(2, settings);
        },
        update() {
          physics.vehicle.setInput(2, controls);
        },
      }),
    );
    guest.init(createGameConfig());
    try {
      const state = guest.state.vehicles.get(2)!.state;
      const wheel = state.wheels[0];
      const rows = new Float32Array(24);
      rows[0] = 1;
      rows[1] = 22;
      rows[2] = 2;
      rows[3] = 7;
      rows[4] = 15;
      rows[5] = 0.2;
      rows[6] = 1;
      rows[7] = 1;
      rows[8] = 0.1;
      rows[9] = 3;
      rows[10] = 0.4;
      rows[11] = 0.6;
      guest.tick(createFrameInput({ vehicles: rows }));
      expect(state.speed).toBe(7);
      expect(state.reversing).toBe(true);
      expect(state.wheels[0]).toBe(wheel);
      expect(wheel.spin).toBe(3);
      const saved = guest.snapshot();
      guest.restore(saved);
      rows[9] = 99; // Stale telemetry from the host before the snapshot was restored.
      const out = guest.tick(createFrameInput({ vehicles: rows }));
      const add = out.commands.find((c) => c.tag === 'add-vehicle');
      expect(add?.val.initialState.wheels[0].spin).toBe(3);
      expect(out.commands.map((c) => c.tag)).toEqual([
        'remove-vehicle',
        'add-vehicle',
        'set-vehicle-input',
      ]);
      const next = guest.tick(createFrameInput());
      expect(next.commands.map((c) => c.tag)).toEqual(['set-vehicle-input']);
    } finally {
      guest.shutdown();
    }
  });

  it('accepts absent/unknown lanes and rejects malformed v1 data', () => {
    const guest = createGuest(createMockHost(), defineGame({}));
    guest.init(createGameConfig());
    try {
      expect(() => {
        ingestVehicles(guest.state);
      }).not.toThrow();
      expect(() => {
        ingestVehicles(guest.state, [99]);
      }).not.toThrow();
      expect(() => {
        ingestVehicles(guest.state, [1, 23]);
      }).toThrow(/Malformed/);
      expect(() => {
        ingestVehicles(guest.state, [1, 22, 2]);
      }).toThrow(/Malformed/);
    } finally {
      guest.shutdown();
    }
  });
});

it('forgets an attachment when its body is despawned without an explicit remove', () => {
  const chassis = prefab({ body: { kind: 'dynamic', shape: 'box', dims: [1, 1, 1], mass: 1200 } });
  let entity = 0;
  const guest = createGuest(
    createMockHost(),
    defineGame({
      init(ctx) {
        entity = ctx.spawn(chassis, { x: 0, y: 1, z: 0 });
        physics.vehicle.create(RigidBody.handle[entity], settings);
      },
      update() {
        despawn(entity);
      },
    }),
  );
  guest.init(createGameConfig());
  try {
    const out = guest.tick(createFrameInput());
    expect(out.commands.some((c) => c.tag === 'remove-body')).toBe(true);
    expect(guest.state.vehicleList).toHaveLength(0);
    expect(guest.state.vehicles.size).toBe(0);
  } finally {
    guest.shutdown();
  }
});

it('clamps finite controls before f32 conversion and rejects nonfinite intent', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      init() {
        physics.vehicle.create(1, settings);
        physics.vehicle.setInput(1, { throttle: 1e80, steer: -1e80, brake: 2, handbrake: -1 }, 2);
        expect(() => {
          physics.vehicle.setInput(1, { ...controls, throttle: NaN });
        }).toThrow(/finite/);
      },
    }),
  );
  guest.init(createGameConfig());
  try {
    const c = guest.state.commands.list.find((c) => c.tag === 'set-vehicle-input');
    expect(c?.val.controls).toEqual({ throttle: 1, steer: -1, brake: 1, handbrake: 0 });
    expect(c?.val.gripScale).toBe(1);
  } finally {
    guest.shutdown();
  }
});

it('lazily releases attachments absent from the restored snapshot', () => {
  let create = false;
  const guest = createGuest(
    createMockHost(),
    defineGame({
      update() {
        if (create) {
          physics.vehicle.create(1, settings);
          create = false;
        }
      },
    }),
  );
  guest.init(createGameConfig());
  try {
    const saved = guest.snapshot();
    create = true;
    guest.tick(createFrameInput());
    expect(guest.state.vehicles.size).toBe(1);
    guest.restore(saved);
    expect(guest.state.commands.list).toHaveLength(0);
    expect(guest.tick(createFrameInput()).commands).toContainEqual({
      tag: 'remove-vehicle',
      val: 1,
    });
    expect(guest.tick(createFrameInput()).commands).toHaveLength(0);
  } finally {
    guest.shutdown();
  }
});
