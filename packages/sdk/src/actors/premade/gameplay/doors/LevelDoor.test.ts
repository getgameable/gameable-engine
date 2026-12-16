import { expect, it } from 'vitest';
import {
  createInputState,
  simulate,
  createFrameInput,
  hashFrameOutput,
} from '@gameable/test-harness';
import { Transform as T, Velocity } from '../../../../ecs';
import { prefab } from '../../../../prefab';
import { LevelDoor, type LevelDoorProps } from './LevelDoor';
import { arriveAtLevelStart } from './levelArrival';
import { closeDoor, openDoor } from './doorApi';
import { boot } from '../testUtils';
import { actors } from '../../../query';
import { defineActor } from '../../../registry';
import { scene } from '../../../components';
import { actorState } from '../../../state';
import type { ActorHandle } from '../../../types';
import type { LevelFile } from '../../../level';
import '../../world/PlayerStart';
import '../../world/TargetPoint';

let serial = 0;
function setup(
  props: Partial<LevelDoorProps> = {},
  options: {
    authority?: boolean;
    veto?: boolean;
    redirect?: boolean;
    target?: boolean;
    secondDoor?: boolean;
  } = {},
) {
  const events: number[] = [];
  let door!: ActorHandle<LevelDoorProps>;
  let current = '';
  let loads = 0;
  let yaw = 0;
  let restoredDoor: ActorHandle<LevelDoorProps> | undefined;
  let inspectArrival = false;
  const offsets: number[] = [];
  const cls = defineActor(`LevelDoorTest${String(serial++)}`, {
    ...LevelDoor.spec,
    onTravel(self, who, ctx) {
      expect(ctx.levels.current).toBe('entry');
      expect(actorState().stepping).toBe(true);
      events.push(who);
      if (options.veto) self.props.toLevel = '';
      if (options.redirect) self.props.toLevel = 'alternate';
    },
  });
  const probe = defineActor(`LevelDoorLoadProbe${String(serial++)}`, {
    components: { root: scene() },
    construct() {
      expect(actorState().stepping).toBe(false);
      loads++;
    },
  });
  const entry: LevelFile = {
    format: 1,
    actors: [
      {
        class: cls.name,
        name: 'exit',
        position: [0, 0, 0],
        props: { startOpen: true, toLevel: 'next', toPlayerStart: 'arrival', ...props },
      },
      ...(options.secondDoor
        ? [
            {
              class: cls.name,
              name: 'exit2',
              position: [0, 0, 0] as const,
              props: { startOpen: true, toLevel: 'next' },
            },
          ]
        : []),
    ],
  };
  const next: LevelFile = {
    format: 1,
    actors: [
      { class: 'PlayerStart', name: 'first', position: [5, 1, 6] },
      {
        class: options.target ? 'TargetPoint' : 'PlayerStart',
        name: 'arrival',
        position: [10, 2, 12],
        yaw: 90,
      },
      { class: probe.name, position: [0, 0, 0] },
    ],
  };
  const env = boot(
    {
      levels: { entry, next, alternate: next },
      player: { prefab: prefab({ body: { kind: 'character', shape: 'capsule' } }) },
      init() {
        door = actors.named('exit') as ActorHandle<LevelDoorProps>;
      },
      restore() {
        restoredDoor = actors.named('exit') as ActorHandle<LevelDoorProps> | undefined;
      },
      systems: [
        (ctx) => {
          current = ctx.levels.current ?? '';
          yaw = ctx.camera.look.yaw;
          restoredDoor = actors.named('exit') as ActorHandle<LevelDoorProps> | undefined;
          if (inspectArrival) {
            const start = actors.named('arrival')!;
            for (let index = 0; index < 5; index++) {
              arriveAtLevelStart(ctx, ctx.player, start, index);
              offsets.push(T.z[ctx.player]);
            }
            inspectArrival = false;
          }
        },
      ],
    },
    { authority: options.authority },
  );
  if (options.authority)
    simulate(env.guest, {
      frames: 1,
      script() {
        return {
          players: [1, 2].map((player) => ({ player, seq: 0, input: createInputState() })),
          events: [1, 2].map((player) => ({
            tag: 'player-joined' as const,
            val: { player, name: String(player) },
          })),
        };
      },
    });
  const players = options.authority ? env.ctx.players.list.map((p) => p.entity) : [env.ctx.player];
  for (const e of players) T.z[e] = 0.2;
  env.run();
  function cross(both = false) {
    T.z[players[0]] = -0.2;
    if (both) T.z[players[1]] = -0.2;
    return env.run();
  }
  return {
    ...env,
    door,
    players,
    events,
    cross,
    offsets,
    current: () => current,
    loads: () => loads,
    yaw: () => yaw,
    restoredDoor: () => restoredDoor,
    inspectArrival() {
      inspectArrival = true;
    },
  };
}

it.each(['swing', 'slide'] as const)(
  'travels through an open %s door after ticking, to the named start',
  (opens) => {
    const env = setup({ opens });
    const e = env.players[0];
    Velocity.x[e] = 3;
    const out = env.cross();
    expect(env.events).toEqual([e]);
    expect(env.current()).toBe('next');
    expect(env.loads()).toBe(1);
    expect(env.door.alive).toBe(false);
    expect([T.x[e], T.y[e], T.z[e]]).toEqual([10, 2, 12]);
    expect(T.qy[e]).toBeCloseTo(Math.SQRT1_2);
    expect(Velocity.x[e]).toBe(0);
    expect(env.yaw()).toBeCloseTo(Math.PI / 2);
    expect(out.commandTags.flat()).toContain('set-body-transform');
    env.run(2);
    expect(env.events).toHaveLength(1);
  },
);

it.each(['party', 'player'] as const)('%s travel selects which room players move', (travel) => {
  const env = setup({ travel }, { authority: true });
  env.cross();
  expect(env.events).toEqual([env.players[0]]);
  expect(T.x[env.players[0]]).toBe(10);
  expect(T.x[env.players[1]]).toBe(travel === 'party' ? 10 : 0);
  expect(T.z[env.players[1]]).toBeCloseTo(travel === 'party' ? 11 : 0.2);
});

it('loads once when two players cross two doors in the same frame', () => {
  const env = setup({}, { authority: true, secondDoor: true });
  env.cross(true);
  expect(env.events).toEqual([env.players[0]]);
  expect(env.loads()).toBe(1);
  expect(env.current()).toBe('next');
});

it.each([{ startOpen: false }, { startOpen: false, lockedBy: 'key' }, { lockedBy: 'key' }])(
  'never travels through a closed or locked door: %j',
  (props) => {
    const env = setup(props);
    env.cross();
    expect(env.events).toEqual([]);
    expect(env.current()).toBe('entry');
    expect(env.loads()).toBe(0);
  },
);

it.each([true, false])('clearing toLevel vetoes loading; handler=%s', (veto) => {
  const env = setup(veto ? {} : { toLevel: '' }, { veto });
  env.cross();
  T.z[env.players[0]] = 0.2;
  env.run();
  expect(env.events).toEqual([env.players[0]]);
  expect(env.loads()).toBe(0);
  expect(env.current()).toBe('entry');
});

it('supports redirects, named TargetPoints and the first PlayerStart fallback', () => {
  const redirected = setup({}, { redirect: true, target: true });
  redirected.cross();
  expect(redirected.current()).toBe('alternate');
  expect(T.x[redirected.players[0]]).toBe(10);
  const first = setup({ toPlayerStart: '' });
  first.cross();
  expect(T.x[first.players[0]]).toBe(5);
});

it('shows the travel prompt while open, including stayOpen doors', () => {
  const env = setup({ stayOpen: true, travelPrompt: 'Walk through to descend' });
  expect(LevelDoor.spec.interactPrompt!(env.door, 0, env.ctx)).toBe('Walk through to descend');
});

it('accepts an opening door but rejects a closing door when requireOpen is true', () => {
  const opening = setup({ startOpen: false, seconds: 10 });
  openDoor(opening.ctx, opening.door);
  opening.cross();
  expect(opening.loads()).toBe(1);
  const closing = setup({ seconds: 10 });
  closeDoor(closing.ctx, closing.door);
  closing.cross();
  expect(closing.loads()).toBe(0);
});

it('can explicitly allow a closed unlocked door, while locks still prevent travel', () => {
  const allowed = setup({ startOpen: false, requireOpen: false });
  allowed.cross();
  expect(allowed.loads()).toBe(1);
  const locked = setup({ startOpen: false, requireOpen: false, lockedBy: 'key' });
  locked.cross();
  expect(locked.loads()).toBe(0);
});

it('spreads arrivals alternately along the rotated start local X axis', () => {
  const env = setup();
  env.cross();
  env.inspectArrival();
  env.run();
  expect(env.offsets).toEqual([12, 11, 13, 10, 14]);
});

it('restores crossing history, travel state, arrival and events', () => {
  const env = setup({ opens: 'slide' });
  const before = JSON.parse(JSON.stringify(env.door.state)) as Record<string, unknown>;
  const saved = env.guest.snapshot();
  T.z[env.players[0]] = -0.2;
  const frameHash = hashFrameOutput(env.guest.tick(createFrameInput({ frame: 20 })));
  const expected = [T.x[env.players[0]], T.y[env.players[0]], T.z[env.players[0]], env.yaw()];
  const events = [...env.events];
  env.guest.restore(saved);
  env.events.length = 0;
  // The restore hook captures the live handle; loading destroyed the original handle.
  expect(env.restoredDoor()?.state).toEqual(before);
  T.z[env.players[0]] = -0.2;
  // The whole frame, prompts included, replays identically (interactable saves its prompt state).
  expect(hashFrameOutput(env.guest.tick(createFrameInput({ frame: 20 })))).toBe(frameHash);
  expect([T.x[env.players[0]], T.y[env.players[0]], T.z[env.players[0]], env.yaw()]).toEqual(
    expected,
  );
  expect(env.events).toEqual(events);
  expect(env.current()).toBe('next');
  expect(env.loads()).toBe(2);
  env.run(2);
  expect(env.events).toEqual(events);
});

it.each([{ toLevel: 'missing' }, { toPlayerStart: 'missing' }])(
  'a bad LevelDoor destination keeps the old level and warns: %o',
  (props) => {
    const env = setup(props);
    env.cross();
    expect(env.door.alive).toBe(true);
    expect(env.current()).toBe('entry');
    expect(env.loads()).toBe(0);
    expect(
      env.host.log_.some(
        (line) => line.level === 'warn' && line.msg.startsWith('GAMEABLE_TRAVEL_FAILED: exit -> '),
      ),
    ).toBe(true);
  },
);
