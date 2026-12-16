import { afterEach, expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import type { VehicleSettings } from '../../../vehicleTypes';
import { createGuest } from '../../../runtime';
import { defineGame, type GameContext } from '../../../defineGame';
import { setActiveRuntime } from '../../../state';
import { RigidBody } from '../../../ecs';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { scene } from '../../components';
import { possess, setSeat, unPossess } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { vehicleMovement, vehicleStateOf, setVehicleInput, resetVehicle } from './vehicleMovement';
import { vehicleSettings } from './vehicleSettings';

let serial = 0;
afterEach(() => setActiveRuntime(null));
function setup() {
  let pawn!: ActorHandle, controller!: ActorHandle, ctx!: GameContext;
  const Car = defineActor(`MovementCar${String(serial++)}`, {
    props: { mass: 900, halfExtents: [1, 0.3, 2] as const },
    components: { root: vehicleMovement((p) => p.props) },
  });
  const Controller = defineActor(`MovementController${String(serial++)}`, {
    components: { root: scene() },
  });
  const guest = createGuest(
    createMockHost(),
    defineGame({
      world: { maxEntities: 64 },
      init(c) {
        ctx = c;
        pawn = spawnActor(c, Car, { position: { x: 0, y: 1, z: 0 }, name: 'car' });
        controller = spawnActor(c, Controller, { position: { x: 0, y: 0, z: 0 } });
        setSeat(controller, 0);
        possess(c, controller, pawn);
      },
    }),
  );
  guest.init(createGameConfig());
  setActiveRuntime(guest.state);
  return { guest, pawn, controller, ctx };
}
it('creates a CCD dynamic Vehicle chassis from selector settings and consumes/clamps intent once', () => {
  const t = setup();
  setVehicleInput(t.pawn, { throttle: 3, steer: -3, brake: 2, handbrake: -1 });
  const out = t.guest.tick(createFrameInput());
  expect(out.commands.find((c) => c.tag === 'add-body')?.val).toMatchObject({
    kind: 'dynamic',
    mass: 900,
    flags: { ccd: true, reportContacts: true },
    shape: { halfExtents: { x: 1, z: 2 } },
  });
  expect(out.commands.find((c) => c.tag === 'add-body')?.val.shape.halfExtents.y).toBeCloseTo(0.3);
  expect(out.commands.find((c) => c.tag === 'add-vehicle')?.val.settings.mass).toBe(900);
  expect(out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls).toEqual({
    throttle: 1,
    steer: -1,
    brake: 1,
    handbrake: 0,
  });
  const borrowed = vehicleStateOf(t.pawn);
  expect(vehicleStateOf(t.pawn)).toBe(borrowed);
  expect(
    t.guest.tick(createFrameInput({ frame: 1 })).commands.find((c) => c.tag === 'set-vehicle-input')
      ?.val.controls,
  ).toEqual({ throttle: 0, steer: 0, brake: 0, handbrake: 1 });
  expect(() => {
    setVehicleInput(t.pawn, { throttle: NaN, steer: 0, brake: 0, handbrake: 0 });
  }).toThrow();
  t.guest.shutdown();
});
it('parks on unpossess/freeze and removes the attachment on destroy', () => {
  const t = setup();
  t.guest.tick(createFrameInput());
  for (const mode of ['pawn', 'controller', 'unpossess']) {
    t.pawn.state.frozen = mode === 'pawn';
    t.controller.state.frozen = mode === 'controller';
    setVehicleInput(t.pawn, { throttle: 1, steer: 1, brake: 0, handbrake: 0 });
    if (mode === 'unpossess') unPossess(t.ctx, t.controller);
    const out = t.guest.tick(createFrameInput());
    expect(out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls).toEqual({
      throttle: 0,
      steer: 0,
      brake: 0,
      handbrake: 1,
    });
  }
  const body = RigidBody.handle[t.pawn.entity];
  destroyActor(t.ctx, t.pawn);
  expect(
    t.guest.state.commands.list.some((c) => c.tag === 'remove-vehicle' && c.val === body),
  ).toBe(true);
  expect(t.guest.state.vehicles.size).toBe(0);
  t.guest.shutdown();
});
it('restores lazily without duplicate attachments and resets saved telemetry/input', () => {
  const t = setup();
  t.guest.tick(createFrameInput());
  const state = t.guest.state.vehicles.get(RigidBody.handle[t.pawn.entity])!.state;
  state.wheels[0].spin = 9;
  setVehicleInput(t.pawn, { throttle: 1, steer: 1, brake: 0, handbrake: 0 });
  const saved = t.guest.snapshot();
  t.guest.restore(saved);
  const out = t.guest.tick(createFrameInput());
  expect(out.commands.filter((c) => c.tag === 'add-vehicle')).toHaveLength(1);
  expect(out.commands.find((c) => c.tag === 'add-vehicle')?.val.initialState.wheels[0].spin).toBe(
    9,
  );
  expect(out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls.throttle).toBe(0);
  const restored = actors.named('car')!;
  resetVehicle(t.ctx, restored, { x: 8, y: 1, z: 2 }, Math.PI / 2);
  expect(vehicleStateOf(restored)?.wheels[0].spin).toBe(0);
  expect(t.guest.state.commands.list.find((c) => c.tag === 'reset-vehicle')?.val.position).toEqual({
    x: 8,
    y: 1,
    z: 2,
  });
  const next = t.guest.tick(createFrameInput());
  expect(next.commands.filter((c) => c.tag === 'add-vehicle')).toHaveLength(0);
  t.guest.shutdown();
});
it.each(['arcade', 'grippy', 'drift'] as const)(
  'matches host %s presets and allows explicit overrides',
  async (preset) => {
    const path = '../../../../../physics-jolt/src/vehicle/handlingSettings.ts';
    const { resolveVehicleSettings } = (await import(/* @vite-ignore */ path)) as {
      resolveVehicleSettings(preset: string): VehicleSettings;
    };
    expect(vehicleSettings({ handling: preset })).toEqual(resolveVehicleSettings(preset));
    expect(vehicleSettings({ handling: preset, maxSpeed: 22 }).maxSpeed).toBe(22);
  },
);
it('rejects invalid geometry, curves, wheels and limits at declaration', () => {
  expect(() => vehicleMovement({ mass: -1 })).toThrow();
  expect(() => vehicleMovement({ maxSpeed: NaN })).toThrow();
  expect(() => vehicleMovement({ wheels: [] as never })).toThrow();
  expect(() =>
    vehicleMovement({
      steeringBySpeed: [
        [1, 1],
        [0, 1],
      ],
    }),
  ).toThrow();
});
