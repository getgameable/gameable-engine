import { beforeEach, expect, it } from 'vitest';
import {
  actors,
  createGuest,
  staminaOf,
  RigidBody,
  Transform,
  isDoorOpen,
  doorState,
  type FrameOutput,
  type RayHit,
} from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  press,
  release,
} from 'gameable/test';
import game from '../src/game';
import { survival } from '../src/state';

let frame = 0;
let input = createInputState();
let wall: RayHit | null = null;
let guest: ReturnType<typeof createGuest>;
let output: FrameOutput;
const named = new Map<string, ReturnType<typeof actors.named>>();
function step(n = 1, start = false) {
  for (let i = 0; i < n; i++) {
    output = guest.tick(
      createFrameInput({
        frame: frame++,
        input,
        events: start && i === 0 ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
      }),
    );
    endFrame(input);
  }
  return output;
}
function place(x: number, z: number) {
  Transform.x[guest.state.player] = x;
  Transform.z[guest.state.player] = z;
}
beforeEach(() => {
  frame = 0;
  wall = null;
  input = createInputState();
  named.clear();
  guest = createGuest(
    createMockHost({
      assets: [
        'env.arena',
        'char.enemy',
        'sfx.pickup',
        'sfx.step',
        'cube-muted',
        'sphere-mint',
        'sphere-white',
      ],
      raycast: () => wall,
    }),
    {
      ...game,
      systems: [
        ...game.systems!,
        () => {
          for (const name of ['survivor', 'stalker', 'stalkerBrain', 'exit', 'wall7'])
            named.set(name, actors.named(name));
        },
      ],
    },
  );
  guest.init(createGameConfig());
  step();
});
it('boots without combat, waits for start, and walks/sprints through input', () => {
  press(input, 'W');
  press(input, 'Shift');
  step();
  expect(survival.battery).toBe(100);
  expect(survival.sprinting).toBe(false);
  step(2, true);
  expect(survival.sprinting).toBe(true);
  expect(staminaOf(named.get('survivor')!).value).toBeLessThan(5);
  const movement = output.commands
    .filter((c) => c.tag === 'move-character')
    .find((c) => c.val.body === RigidBody.handle[guest.state.player]);
  expect(movement).toBeDefined();
  expect(game.actions?.fire).toBeUndefined();
  step(310);
  expect(staminaOf(named.get('survivor')!).exhausted).toBe(true);
  expect(survival.sprinting).toBe(false);
  release(input, 'Shift');
  step(700);
  expect(staminaOf(named.get('survivor')!).value).toBe(5);
});
it('toggles F, drains only when on, stops at empty and refills from a premade pickup once', () => {
  step(1, true);
  press(input, 'F');
  step();
  expect(survival.light).toBe(false);
  const charge = survival.battery;
  step(60);
  expect(survival.battery).toBe(charge);
  release(input, 'F');
  step();
  press(input, 'F');
  step();
  expect(survival.light).toBe(true);
  survival.battery = 0.001;
  step();
  expect(survival.battery).toBe(0);
  expect(survival.light).toBe(false);
  place(5, 7);
  step();
  expect(survival.battery).toBe(40);
  step();
  expect(survival.battery).toBe(40);
});
it('requires three distinct items, opens with E and wins only beyond the open exit', () => {
  step(1, true);
  place(0, -9.8);
  press(input, 'E');
  step();
  expect(doorState(named.get('exit')! as never).locked).toBe(true);
  release(input, 'E');
  for (const [x, z] of [
    [-8, 6],
    [8, 0],
    [-8, -7],
  ]) {
    place(x, z);
    step();
  }
  expect(survival.items).toBe(3);
  place(0, -9.8);
  step();
  press(input, 'E');
  step();
  release(input, 'E');
  step(40);
  expect(isDoorOpen(named.get('exit')!)).toBe(true);
  expect(survival.outcome).toBe('');
  place(0, -11.8);
  step();
  expect(survival.outcome).toBe('ESCAPED');
});
it('hears sprinting behind the sight cone and forgets after six seconds without stimuli', () => {
  step(1, true);
  place(-8, -10);
  press(input, 'W');
  press(input, 'Shift');
  step(3);
  const brain = named.get('stalkerBrain')!;
  expect((brain.state.hunt as { memory: number }).memory).toBeGreaterThan(5);
  release(input, 'Shift');
  release(input, 'W');
  place(0, 10);
  step(370);
  expect((brain.state.hunt as { memory: number }).memory).toBe(0);
});
it('sees in the forward cone, respects occlusion, and catches at close range', () => {
  step(1, true);
  place(-8, -4);
  step(2);
  const brain = named.get('stalkerBrain')!;
  expect((brain.state.hunt as { memory: number }).memory).toBeGreaterThan(5);
  wall = {
    body: 999,
    entity: named.get('wall7')!.entity,
    distance: 1,
    point: { x: -8, y: 1, z: -7 },
    normal: { x: 0, y: 0, z: -1 },
  };
  step(370);
  expect((brain.state.hunt as { memory: number }).memory).toBe(0);
  place(-8, -8);
  step();
  expect(survival.outcome).toBe('CAUGHT');
});

it('keeps hunting movement active instead of aborting it every frame', () => {
  step(1, true);
  place(-8, -4);
  step(3);
  const body = RigidBody.handle[named.get('stalker')!.entity];
  expect(body).toBeGreaterThan(0);
  for (let i = 0; i < 5; i++) {
    step();
    const moves = output.commands.filter((c) => c.tag === 'move-character' && c.val.body === body);
    const last = moves.at(-1);
    expect(last?.tag).toBe('move-character');
    if (last?.tag === 'move-character')
      expect(Math.hypot(last.val.desiredVelocity.x, last.val.desiredVelocity.z)).toBeGreaterThan(1);
  }
});
