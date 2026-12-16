import { afterEach, expect, it } from 'vitest';
import { createFrameInput, createInputState, press } from '@gameable/test-harness';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { possess, setSeat, unPossess } from '../../framework/possession';
import type { GameContext } from '../../../defineGame';
import { bootFramework, origin } from './testHelpers';
import { PlayerController } from './PlayerController';
import { WheeledVehicle } from './WheeledVehicle';
import { bindVehicleInput } from './vehicleControls';
import { setVehicleInput } from '../components/vehicleMovement';
import { setActiveRuntime } from '../../../state';

let cleanup: (() => void) | undefined;
afterEach(() => {
  cleanup?.();
  setActiveRuntime(null);
});
function setup(role: 'solo' | 'authority' = 'solo', controllerFirst = false) {
  let pawn!: ActorHandle, controller!: ActorHandle, ctx!: GameContext;
  const t = bootFramework(
    {
      init(c) {
        ctx = c;
        if (controllerFirst) controller = spawnActor(c, PlayerController, { position: origin });
        pawn = spawnActor(c, WheeledVehicle, { position: { x: 0, y: 1, z: 0 } });
        if (!controllerFirst) controller = spawnActor(c, PlayerController, { position: origin });
        setSeat(controller, role === 'solo' ? 0 : 1);
        possess(c, controller, pawn);
        bindVehicleInput(controller, { brake: 'Control' });
      },
    },
    role,
  );
  cleanup = () => {
    t.guest.shutdown();
  };
  return { ...t, pawn, controller, ctx };
}
function controls(out: ReturnType<ReturnType<typeof setup>['guest']['tick']>) {
  return out.commands.find((c) => c.tag === 'set-vehicle-input')?.val.controls;
}
it.each([false, true])('collects input before the pawn, controllerFirst=%s', (controllerFirst) => {
  const t = setup('solo', controllerFirst),
    input = createInputState();
  press(input, 'W');
  press(input, 'D');
  press(input, 'Space');
  press(input, 'Control');
  const out = t.guest.tick(createFrameInput({ input }));
  expect(controls(out)?.throttle).toBeCloseTo(Math.SQRT1_2);
  expect(controls(out)?.steer).toBeCloseTo(Math.SQRT1_2);
  expect(controls(out)).toMatchObject({
    brake: 1,
    handbrake: 1,
  });
});
it('parks frozen pawns/controllers and unpossessed cars even when a caller submits input', () => {
  const t = setup(),
    input = createInputState();
  press(input, 'W');
  for (const mode of ['pawn', 'controller', 'unpossess']) {
    t.pawn.state.frozen = mode === 'pawn';
    t.controller.state.frozen = mode === 'controller';
    setActiveRuntime(t.guest.state);
    if (mode === 'unpossess') unPossess(t.ctx, t.controller);
    setVehicleInput(t.pawn, { throttle: 1, steer: 1, brake: 0, handbrake: 0 });
    expect(controls(t.guest.tick(createFrameInput({ input })))).toEqual({
      throttle: 0,
      steer: 0,
      brake: 0,
      handbrake: 1,
    });
  }
});
it('reads the correct room seat and clears throttle immediately on disconnect', () => {
  const t = setup('authority'),
    input = createInputState();
  press(input, 'W');
  const player = { seq: 0, player: 1, entity: t.pawn.entity, input };
  expect(controls(t.guest.tick(createFrameInput({ players: [player] })))?.throttle).toBe(1);
  expect(controls(t.guest.tick(createFrameInput({ frame: 1, players: [] })))).toEqual({
    throttle: 0,
    steer: 0,
    brake: 0,
    handbrake: 1,
  });
});
