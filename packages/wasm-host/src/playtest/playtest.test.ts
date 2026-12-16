import { describe, expect, it } from 'vitest';

import { createGuest, defineGame, playtest, prefab } from '@gameable/sdk';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  hashFrameOutput,
  packBodies,
  press,
  release,
  type MutableInputState,
} from '@gameable/test-harness';

import { boxWorld, type Box } from '../testing/boxWorld';
import { moveClass, type PlaytestInput } from './actions';
import { createPlaytest, type PlaytestController } from './playtest';
import type { Movement } from './jumps';
import { OBS } from './schema';
import { Policy } from './policy';
import { summarise } from './summary';

const Box = prefab({ asset: 'box', body: { shape: 'box', kind: 'dynamic' } });

/** A tiny game whose output depends on its input, its seeded rng, and that marks a death. */
const game = defineGame({
  assets: ['box'],
  spawns: [{ prefab: Box, position: [0, 0, 0] }],
  systems: [
    (ctx) => {
      if (ctx.input.isDown('W')) ctx.physics.applyImpulse(1, 0, 0, -1);
      if (ctx.input.pressed('Space')) ctx.physics.applyImpulse(1, 0, 2, 0);
      ctx.hud.set({ roll: Math.floor(ctx.rng.float() * 1000), frame: ctx.frame });
      if (ctx.frame === 30) playtest.death('lava');
      if (ctx.frame === 50) playtest.win('flag');
    },
  ],
});

/**
 * Run the game for some frames with a playtest tapping it, as the host loop does.
 *
 * @param controller The playtest.
 * @param frames Frames.
 * @param script What a person presses.
 * @returns Every frame's output hash.
 */
function run(
  controller: PlaytestController,
  frames: number,
  script?: (frame: number, input: MutableInputState) => void,
): number[] {
  const host = createMockHost({ seed: 5, assets: ['box'] });
  const guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: 5n }));
  const state = createInputState();
  const hashes: number[] = [];
  for (let frame = 0; frame < frames; frame += 1) {
    script?.(frame, state);
    const snapshot: PlaytestInput = {
      down: state.keys.down,
      pressed: state.keys.pressed,
      released: state.keys.released,
      mods: state.mods,
      mouse: state.mouse,
      gamepads: state.gamepads,
      focused: state.focused,
    };
    controller.input(snapshot);
    const input = createFrameInput({
      frame,
      input: {
        ...state,
        keys: { down: snapshot.down, pressed: snapshot.pressed, released: snapshot.released },
      },
    });
    const out = guest.tick(input);
    hashes.push(hashFrameOutput(out));
    controller.stepped(new Float32Array(0), 0, out, 1 / 60);
    endFrame(state);
  }
  return hashes;
}

/**
 * A person's play: forward for a while, two jumps.
 *
 * @param frame The frame.
 * @param input Their input.
 */
function person(frame: number, input: MutableInputState): void {
  if (frame === 3) press(input, 'W');
  if (frame === 12 || frame === 40) press(input, 'Space');
  if (frame === 14 || frame === 42) release(input, 'Space');
  if (frame === 35) release(input, 'W');
}

describe('playtest.hazard', () => {
  it('queues a hazard mark with its entity, radius and place', () => {
    const marked = defineGame({
      assets: ['box'],
      spawns: [{ prefab: Box, position: [0, 0, -3] }],
      systems: [
        (ctx) => {
          if (ctx.frame === 1) playtest.hazard(5, 0.5, { x: 1, y: 2, z: 3 });
        },
      ],
    });
    const host = createMockHost({ seed: 5, assets: ['box'] });
    const guest = createGuest(host, marked);
    guest.init(createGameConfig({ seed: 5n }));
    const state = createInputState();
    let found: unknown = null;
    for (let frame = 0; frame < 3; frame += 1) {
      const out = guest.tick(createFrameInput({ frame, input: state }));
      for (const c of out.commands)
        if (c.tag === 'playtest' && c.val.kind === 'hazard')
          found = { ...c.val, position: { ...c.val.position } };
      endFrame(state);
    }
    expect(found).toMatchObject({
      kind: 'hazard',
      value: 0.5,
      entity: 5,
      position: { x: 1, y: 2, z: 3 },
    });
  });
});

describe('PlaytestController', () => {
  it('records a run, with the game marks, and replays it frame for frame', async () => {
    const recorder = createPlaytest({ game: 'tiny' });
    recorder.record();
    const original = run(recorder, 60, person);
    const trace = recorder.stop();
    expect(trace).not.toBeNull();
    if (trace === null) return;
    expect(trace.header.steps).toBe(60);
    expect(trace.header.meta.game).toBe('tiny');
    const kinds = trace.header.events.map((e) => [e.kind, e.note]);
    expect(kinds).toContainEqual(['death', 'lava']);
    expect(kinds).toContainEqual(['win', 'flag']);

    const player = createPlaytest();
    const done = player.replay(trace);
    // Nobody presses anything this time: the trace does.
    const replayed = run(player, 60);
    await done;
    expect(replayed).toEqual(original);
  });

  it('notices a fall, a respawn and a stuck player', () => {
    const controller = createPlaytest();
    controller.attach({ physics: null, entityOfBody: (body) => body, seed: 1, hz: 60 });
    controller.record();
    const heard: string[] = [];
    controller.on((notice) => {
      if (notice.type === 'event') heard.push(notice.event.kind);
    });
    const out = (follow: number) =>
      ({
        commands: [],
        localCommands: [],
        transforms: new Float32Array(0),
        camera: { follow },
        hud: undefined,
        look: undefined,
      }) as never;
    const input: PlaytestInput = {
      down: new Uint32Array(8),
      pressed: new Uint32Array(8),
      released: new Uint32Array(8),
      mods: { shift: false },
      mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
      focused: true,
    };
    const step = (x: number, y: number, ground: number, w: boolean): void => {
      input.down[0] = w ? 1 << 22 : 0; // KeyW
      controller.input(input);
      const rows = packBodies([
        {
          body: 7,
          position: [x, y, 0],
          linear: [0, ground === 1 ? 0 : -5, 0],
          groundState: ground,
        },
      ]);
      controller.stepped(rows, 1, out(7), 1 / 60);
    };
    // Pushing into a wall for three seconds.
    for (let i = 0; i < 180; i += 1) step(0, 0, 1, true);
    // Off a ledge, falling for five.
    for (let i = 0; i < 300; i += 1) step(0, -i * 0.2, 4, false);
    // Back at the start in one step.
    step(0, 0, 1, false);
    expect(heard).toContain('stuck');
    expect(heard).toContain('fell');
    expect(heard).toContain('respawn');
    const trace = controller.stop();
    const summary = summarise(trace?.header ?? { events: [], steps: 0, hz: 60, kind: 'human' });
    expect(summary.deaths).toBe(1);
    expect(summary.deathCauses).toEqual({ fell: 1 });
    expect(summary.stuckSpots).toHaveLength(1);
  });

  it('tells the agent which way the run first faced and how far back the start is', () => {
    const controller = createPlaytest();
    controller.attach({ physics: null, entityOfBody: (body) => body, seed: 1, hz: 60 });
    controller.record();
    const input: PlaytestInput = {
      down: new Uint32Array(8),
      pressed: new Uint32Array(8),
      released: new Uint32Array(8),
      mods: { shift: false },
      mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
      focused: true,
    };
    const out = (yaw: number) =>
      ({
        commands: [],
        localCommands: [],
        transforms: new Float32Array(0),
        camera: { follow: 3 },
        hud: undefined,
        look: { yaw, pitch: 0 },
      }) as never;
    const at = (x: number, z: number) =>
      packBodies([{ body: 3, position: [x, 0, z], groundState: 1 }]);
    // Facing -Z (yaw 0) at the start.
    controller.input(input);
    controller.stepped(at(0, 0), 1, out(0), 1 / 60);
    const first = controller.observation();
    expect(first[OBS.start]).toBeCloseTo(0, 5);
    expect(first[OBS.start + 1]).toBeCloseTo(1, 5);
    expect(first[OBS.start + 2]).toBeCloseTo(0, 5);
    // Turned to face +X (yaw -π/2), 10 m along -Z: the start's way is to the left, and it is 10 m back.
    controller.input(input);
    controller.stepped(at(0, -10), 1, out(-Math.PI / 2), 1 / 60);
    const later = controller.observation();
    expect(later[OBS.start]).toBeCloseTo(-1, 5);
    expect(later[OBS.start + 1]).toBeCloseTo(0, 5);
    expect(later[OBS.start + 2]).toBeCloseTo(Math.log1p(10) / 5, 5);
    controller.stop();
  });

  it('starts each life again at the start, or at the last checkpoint the game marked', async () => {
    const controller = createPlaytest();
    const placed: { body: number; x: number; z: number }[] = [];
    controller.attach({
      physics: null,
      entityOfBody: (body) => body,
      seed: 1,
      hz: 60,
      placePlayer: (body, position) => placed.push({ body, x: position.x, z: position.z }),
    });
    controller.setPolicy(Policy.create(8, 3));
    const heard: string[] = [];
    controller.on((notice) => {
      if (notice.type === 'event') heard.push(`${notice.event.kind} ${notice.event.note}`);
    });
    // Three lives of a second each: the first two end in a timeout.
    const result = controller.run({ episodes: 3, maxSeconds: 1, temperature: 0 });
    const input: PlaytestInput = {
      down: new Uint32Array(8),
      pressed: new Uint32Array(8),
      released: new Uint32Array(8),
      mods: { shift: false },
      mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
      focused: true,
    };
    const out = (commands: unknown[] = []) =>
      ({
        commands,
        localCommands: [],
        transforms: new Float32Array(0),
        camera: { follow: 3 },
        hud: undefined,
        look: { yaw: 0, pitch: 0 },
      }) as never;
    const at = (x: number) => packBodies([{ body: 3, position: [x, 0, 0], groundState: 1 }]);
    // The run starts at x = 1, and the player wanders towards x = 9 before the first life times out.
    for (let i = 0; i < 65; i += 1) {
      input.down = new Uint32Array(8);
      controller.input(input);
      controller.stepped(at(Math.min(9, 1 + i * 0.2)), 1, out(), 1 / 60);
    }
    expect(placed).toEqual([{ body: 3, x: 1, z: 0 }]);
    expect(heard).toContain('timeout ran out of time');
    expect(heard).toContain('restarted at the start');
    // The game marks a checkpoint at x = 5 in the second life: the third starts there.
    for (let i = 0; i < 65; i += 1) {
      input.down = new Uint32Array(8);
      controller.input(input);
      const checkpoint =
        i === 3
          ? [
              {
                tag: 'playtest',
                val: {
                  kind: 'checkpoint',
                  value: 0,
                  entity: 0,
                  position: { x: 5, y: 0, z: 0 },
                  note: 'mid',
                },
              },
            ]
          : [];
      controller.stepped(at(Math.min(9, 1 + i * 0.2)), 1, out(checkpoint), 1 / 60);
    }
    expect(placed).toEqual([
      { body: 3, x: 1, z: 0 },
      { body: 3, x: 5, z: 0 },
    ]);
    expect(heard).toContain('restarted at the last checkpoint');
    // The last life ends the run: nobody is moved after it.
    for (let i = 0; i < 65 && controller.mode === 'agent'; i += 1) {
      input.down = new Uint32Array(8);
      controller.input(input);
      controller.stepped(at(9), 1, out(), 1 / 60);
    }
    const { outcomes } = await result;
    expect(outcomes).toEqual(['timeout', 'timeout', 'timeout']);
    expect(placed).toHaveLength(2);
  });

  it('lets the agent play a number of lives', async () => {
    const controller = createPlaytest();
    controller.attach({ physics: null, entityOfBody: (body) => body, seed: 1, hz: 60 });
    controller.setPolicy(Policy.create(8, 3));
    const result = controller.run({ episodes: 2, maxSeconds: 1, temperature: 0 });
    const human = new Uint32Array(8);
    const input: PlaytestInput = {
      down: human,
      pressed: new Uint32Array(8),
      released: new Uint32Array(8),
      mods: { shift: false },
      mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
      focused: true,
    };
    const rows = packBodies([{ body: 3, position: [0, 0, 0], groundState: 1 }]);
    const out = {
      commands: [],
      localCommands: [],
      transforms: new Float32Array(0),
      camera: { follow: 3 },
      hud: undefined,
      look: { yaw: 0, pitch: 0 },
    } as never;
    for (let i = 0; i < 130 && controller.mode === 'agent'; i += 1) {
      input.down = human;
      controller.input(input);
      expect(input.down).not.toBe(human);
      controller.stepped(rows, 1, out, 1 / 60);
    }
    const { outcomes, trace, summary } = await result;
    expect(outcomes).toEqual(['timeout', 'timeout']);
    expect(trace.header.kind).toBe('agent');
    expect(summary.kind).toBe('agent');
    expect(summary.attempts).toBe(2);
    expect(controller.mode).toBe('play');
  });
  it('blames missing playtest.death only when the engine noticed every fall itself', () => {
    const at = (step: number, kind: string, note: string, game: boolean) => ({
      step,
      kind,
      value: 0,
      x: 0,
      y: 0,
      z: 0,
      note,
      game,
    });
    const theGame = summarise({
      events: [at(10, 'death', 'fell', true), at(400, 'death', 'fell', true)],
      steps: 800,
      hz: 60,
      kind: 'human',
    });
    expect(theGame.gameDeaths).toBe(2);
    expect(theGame.findings.some((f) => f.startsWith('Every death was a fall'))).toBe(false);
    const noticed = summarise({
      events: [at(10, 'fell', '', false), at(400, 'fell', '', false)],
      steps: 800,
      hz: 60,
      kind: 'human',
    });
    expect(noticed.findings.some((f) => f.startsWith('Every death was a fall'))).toBe(true);
  });

  describe('the route', () => {
    const input = (): PlaytestInput => ({
      down: new Uint32Array(8),
      pressed: new Uint32Array(8),
      released: new Uint32Array(8),
      mods: { shift: false },
      mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
      focused: true,
    });
    const out = (commands: unknown[] = []) =>
      ({
        commands,
        localCommands: [],
        transforms: new Float32Array(0),
        camera: { follow: 3 },
        hud: undefined,
        look: { yaw: 0, pitch: 0 },
      }) as never;
    const goalMark = (x: number, y: number, z: number) => ({
      tag: 'playtest',
      val: { kind: 'goal', value: 0, entity: 0, position: { x, y, z }, note: '' },
    });
    const at = (x: number, y: number, z: number) =>
      packBodies([{ body: 3, position: [x, y, z], groundState: 1 }]);

    /**
     * A controller over a level of boxes, the goal said before anything is recorded.
     *
     * @param boxes The level.
     * @param goal The goal.
     * @returns The controller.
     */
    function over(boxes: Box[], goal: [number, number, number]): PlaytestController {
      const controller = createPlaytest();
      controller.attach({
        physics: boxWorld(boxes),
        entityOfBody: (body) => body,
        seed: 1,
        hz: 60,
      });
      controller.input(input());
      controller.stepped(at(0, 12.9, 8), 1, out([goalMark(...goal)]), 1 / 60);
      return controller;
    }

    it('scans the level at the first footing and steers by the route', () => {
      const controller = over(
        [
          { x: [-2, 2], z: [6, 10], top: 12 },
          { x: [-2, 2], z: [0, 4], top: 12 },
          { x: [4, 8], z: [0, 4], top: 13 },
          { x: [4, 8], z: [-6, -2], top: 13 },
        ],
        [6, 15, -4],
      );
      expect(controller.status().route).toBeNull();
      controller.record();
      controller.input(input());
      controller.stepped(at(0, 12.9, 8), 1, out(), 1 / 60);
      expect(controller.status().route?.reachable).toBe(true);
      const obs = controller.observation();
      // Facing -Z, the next waypoint is ahead, across a jump.
      expect(obs[OBS.waypoint + 1] ?? 0).toBeGreaterThan(0.5);
      expect(obs[OBS.waypoint + 4]).toBe(1);
      const trace = controller.stop();
      // The goal was said before the run began, and the run knows it.
      expect(trace?.header.events[0]?.kind).toBe('goal');
      expect(
        summarise(trace?.header ?? { events: [], steps: 0, hz: 60, kind: 'human' }).hadGoal,
      ).toBe(true);
    });

    it('does not judge jumps by physics before movement is measured', () => {
      const controller = over(
        [
          { x: [-2, 2], z: [6, 10], top: 12 },
          { x: [-2, 2], z: [0, 4], top: 12 },
        ],
        [0, 13, 2],
      );
      controller.record();
      controller.input(input());
      controller.stepped(at(0, 12.9, 8), 1, out(), 1 / 60);
      expect(controller.status().route?.reachable).toBe(true);
      expect(controller.observation()[OBS.waypoint + 4]).toBe(1);
      const trace = controller.stop();
      const summary = summarise(trace?.header ?? { events: [], steps: 0, hz: 60, kind: 'human' });
      const { movement } = (
        controller as unknown as {
          moves: { movement: Movement };
        }
      ).moves;
      for (const missing of [
        { walkSpeed: 0, runSpeed: 0, jumpSpeed: 6, gravity: 9.81 },
        { walkSpeed: 2, runSpeed: 4, jumpSpeed: 0, gravity: 9.81 },
        { walkSpeed: 2, runSpeed: 4, jumpSpeed: 6, gravity: 0 },
      ]) {
        Object.assign(movement, missing);
        expect(controller.jumps()).toEqual([]);
        const verdict = controller.assess([{ player: 'pilot', summary }]);
        expect(verdict.possible).toBe('unknown');
        expect(verdict.levels[0]?.physics).toBeUndefined();
      }
      Object.assign(movement, { walkSpeed: 2, runSpeed: 4, jumpSpeed: 6, gravity: 9.81 });
      expect(controller.jumps().length).toBeGreaterThan(0);
    });

    it('says when the player gets to the goal, and when the goal moves on from under it', () => {
      const controller = over([{ x: [-2, 2], z: [-2, 10], top: 12 }], [0, 13, 0]);
      const heard: string[] = [];
      controller.on((n) => {
        if (n.type === 'event') heard.push(n.event.kind);
      });
      controller.record();
      controller.input(input());
      controller.stepped(at(0, 12.9, 8), 1, out(), 1 / 60);
      controller.input(input());
      controller.stepped(at(0, 12.9, 0.5), 1, out(), 1 / 60);
      // Once while it stays there.
      controller.input(input());
      controller.stepped(at(0, 12.9, 0.4), 1, out(), 1 / 60);
      expect(heard.filter((k) => k === 'reached-goal')).toHaveLength(1);
      // The game says the next goal while the player stands at this one: that is no second arrival.
      controller.input(input());
      controller.stepped(at(0, 12.9, 0.4), 1, out([goalMark(0, 13, 8)]), 1 / 60);
      expect(heard.filter((k) => k === 'reached-goal')).toHaveLength(1);
      const trace = controller.stop();
      const summary = summarise(trace?.header ?? { events: [], steps: 0, hz: 60, kind: 'human' });
      expect(summary.goalsReached).toBe(1);
    });

    it('lets the route pilot play with no policy, and learns from its runs when no one recorded one', async () => {
      const controller = over([{ x: [-2, 2], z: [-12, 10], top: 12 }], [0, 13, -10]);
      expect(controller.policy).toBeNull();
      const result = controller.pilot({ episodes: 1, maxSeconds: 1 });
      let z = 8;
      for (let i = 0; i < 100 && controller.mode === 'agent'; i += 1) {
        controller.input(input());
        z -= 0.05;
        controller.stepped(at(0, 12.9, z), 1, out(), 1 / 60);
      }
      const { trace, outcomes } = await result;
      expect(outcomes).toEqual(['timeout']);
      expect(trace.header.kind).toBe('pilot');
      expect(controller.traces).toContain(trace);
      // It walked on toward the goal, ahead.
      let forward = 0;
      for (let s = 0; s < trace.header.steps; s += 1)
        if (trace.actions[s * 6] === moveClass(0, 1)) forward += 1;
      expect(forward / trace.header.steps).toBeGreaterThan(0.9);
      // No one has recorded a run: Train learns from the pilot's.
      const trained = await controller.train(undefined, {
        epochs: 1,
        yieldTo: () => Promise.resolve(),
      });
      expect(trained.policy.meta.traces).toBe(1);
      expect(controller.policy).toBe(trained.policy);
    });

    it('scans the next level once the game has built it, and again while there is no route', () => {
      // The game builds level 2 a while after it says its goal; until then the old level stands.
      const one: Box[] = [{ x: [-2, 2], z: [-12, 10], top: 12 }];
      const two: Box[] = [{ x: [20, 24], z: [-12, 10], top: 12 }];
      let built = boxWorld(one);
      const controller = createPlaytest();
      controller.attach({
        physics: {
          raycastBatch: (rays, mask, hits, back) => built.raycastBatch(rays, mask, hits, back),
        },
        entityOfBody: (body) => body,
        seed: 1,
        hz: 60,
      });
      const step = (x: number, commands: unknown[] = []) => {
        controller.input(input());
        controller.stepped(at(x, 12.9, 8), 1, out(commands), 1 / 60);
      };
      step(0, [goalMark(0, 13, -10)]);
      controller.record();
      step(0);
      expect(controller.status().route?.reachable).toBe(true);
      // Level 2's goal is said; the player is put there 10 steps on, its platform 200 steps on.
      step(0, [goalMark(22, 13, -10)]);
      for (let i = 0; i < 10; i += 1) step(0);
      for (let i = 0; i < 60; i += 1) step(22);
      // Scanned once, too early: no route yet.
      expect(controller.status().route?.reachable).toBe(false);
      built = boxWorld(two);
      for (let i = 0; i < 200; i += 1) step(22);
      // Scanned again: the route is there, from where the player now stands.
      expect(controller.status().route?.reachable).toBe(true);
      controller.stop();
    });

    it('follows a hazard the game said, and goes around it or jumps a row of them', () => {
      const hazardMark = (entity: number, position?: { x: number; y: number; z: number }) => ({
        tag: 'playtest',
        val: { kind: 'hazard', value: 0, entity, position, note: '' },
      });
      // A long platform toward the goal, 4 m wide.
      const controller = over([{ x: [-2, 2], z: [-12, 10], top: 12 }], [0, 13, -10]);
      const heard: string[] = [];
      controller.on((n) => {
        if (n.type === 'event') heard.push(n.event.kind);
      });
      controller.record();
      // An enemy (entity 7, its body 7) in the middle of the way, 4 m ahead.
      const rows = (z: number) =>
        packBodies([
          { body: 3, position: [0, 12.9, z], groundState: 1 },
          { body: 7, position: [0, 12.4, 4], groundState: 1 },
        ]);
      controller.input(input());
      controller.stepped(rows(8), 2, out([hazardMark(7)]), 1 / 60);
      for (let i = 0; i < 70; i += 1) {
        controller.input(input());
        controller.stepped(rows(8), 2, out(), 1 / 60);
      }
      // The mark is not an event of the run.
      expect(heard).not.toContain('hazard');
      const route = (
        controller as unknown as {
          route: { jumpsFrom(m: unknown, x: number, z: number): unknown[] };
        }
      ).route;
      const map = (
        controller as unknown as {
          levelMap: { hazard: Uint8Array; cellAt(x: number, z: number): number };
        }
      ).levelMap;
      expect(map.hazard[map.cellAt(0, 4)]).toBe(1);
      // A way round it on either side: walked, no jump.
      expect(controller.status().route?.reachable).toBe(true);
      expect(route.jumpsFrom(map, 0, 8)).toHaveLength(0);
      // A row of spikes across the whole width, placed where the game says: jumped.
      for (const [i, x] of [-1.6, -0.8, 0, 0.8, 1.6].entries())
        controller.stepped(rows(8), 2, out([hazardMark(20 + i, { x, y: 12, z: 0 })]), 1 / 60);
      for (let i = 0; i < 70; i += 1) {
        controller.input(input());
        controller.stepped(rows(8), 2, out(), 1 / 60);
      }
      expect(controller.status().route?.reachable).toBe(true);
      expect(route.jumpsFrom(map, 0, 8).length).toBeGreaterThan(0);
      controller.stop();
    });

    it('forgets an enemy whose body is gone, and the pilot jumps a hazard in its way', async () => {
      const controller = over([{ x: [-2, 2], z: [-12, 10], top: 12 }], [0, 13, -10]);
      const mark = { tag: 'playtest', val: { kind: 'hazard', value: 0, entity: 7, note: '' } };
      const both = (z: number) =>
        packBodies([
          { body: 3, position: [0, 12.9, z], groundState: 1 },
          { body: 7, position: [0, 12.4, z - 1.2], groundState: 1 },
        ]);
      // The pilot, an enemy 1.2 m ahead and coming with it.
      const result = controller.pilot({ episodes: 1, maxSeconds: 0.5 });
      controller.input(input());
      controller.stepped(both(8), 2, out([mark]), 1 / 60);
      let jumped = false;
      for (let i = 0; i < 40 && controller.mode === 'agent'; i += 1) {
        controller.input(input());
        controller.stepped(both(8), 2, out(), 1 / 60);
      }
      const { trace } = await result;
      for (let s = 0; s < trace.header.steps; s += 1)
        if (trace.actions[s * 6 + 2] === 1) jumped = true;
      expect(jumped).toBe(true);
      // The enemy stomped: its body is gone, and so is the hazard.
      const hazards = (controller as unknown as { hazards: Map<number, unknown> }).hazards;
      expect(hazards.has(7)).toBe(true);
      controller.record();
      for (let i = 0; i < 40; i += 1) {
        controller.input(input());
        controller.stepped(
          packBodies([{ body: 3, position: [0, 12.9, 8], groundState: 1 }]),
          1,
          out(),
          1 / 60,
        );
      }
      expect(hazards.has(7)).toBe(false);
      controller.stop();
    });

    it('says when the goal cannot be reached, and where the route breaks', () => {
      const controller = over(
        [
          { x: [-2, 2], z: [6, 10], top: 12 },
          { x: [-2, 2], z: [-3, 1], top: 12 },
        ],
        [0, 13, -1],
      );
      controller.record();
      controller.input(input());
      controller.stepped(at(0, 12.9, 8), 1, out(), 1 / 60);
      expect(controller.status().route?.reachable).toBe(false);
      const trace = controller.stop();
      const summary = summarise(trace?.header ?? { events: [], steps: 0, hz: 60, kind: 'human' });
      expect(summary.noRoute).toContain('m away');
      expect(summary.findings.some((f) => f.startsWith('No route to the goal'))).toBe(true);
    });
  });

  it('takes its own move of the player, shown a few steps late, for no respawn', async () => {
    const controller = createPlaytest();
    const player = { x: 0, moveTo: Number.NaN, wait: 0 };
    controller.attach({
      physics: null,
      entityOfBody: (body) => body,
      seed: 1,
      hz: 60,
      // The host moves the body two steps after it is asked.
      placePlayer: (_body, position) => {
        player.moveTo = position.x;
        player.wait = 2;
      },
    });
    controller.setPolicy(Policy.create(8, 3));
    const outcomes: string[] = [];
    const kinds: string[] = [];
    controller.on((notice) => {
      if (notice.type === 'episode') outcomes.push(notice.outcome);
      if (notice.type === 'event') kinds.push(notice.event.kind);
    });
    const result = controller.run({ episodes: 2, maxSeconds: 1, temperature: 0 });
    const input: PlaytestInput = {
      down: new Uint32Array(8),
      pressed: new Uint32Array(8),
      released: new Uint32Array(8),
      mods: { shift: false },
      mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
      focused: true,
    };
    const out = {
      commands: [],
      localCommands: [],
      transforms: new Float32Array(0),
      camera: { follow: 3 },
      hud: undefined,
      look: { yaw: 0, pitch: 0 },
    } as never;
    for (let i = 0; i < 200 && controller.mode === 'agent'; i += 1) {
      controller.input(input);
      // It wanders 9 m away in the first life; the restart brings it back, late.
      if (player.wait > 0 && (player.wait -= 1) === 0) player.x = player.moveTo;
      else player.x += 0.15;
      controller.stepped(
        packBodies([{ body: 3, position: [player.x, 0, 0], groundState: 1 }]),
        1,
        out,
        1 / 60,
      );
    }
    await result;
    expect(outcomes).toEqual(['timeout', 'timeout']);
    expect(kinds).not.toContain('respawn');
  });

  it('practises: plays rounds from one start, keeps the best policy, and keeps none of its runs', async () => {
    const controller = createPlaytest();
    // The player drifts along x as it plays; a placement puts it where it was told.
    const player = { x: 2 };
    const placed: number[] = [];
    controller.attach({
      physics: null,
      entityOfBody: (body) => body,
      seed: 1,
      hz: 60,
      placePlayer: (_body, position) => {
        placed.push(position.x);
        player.x = position.x;
      },
    });
    controller.setPolicy(Policy.create(8, 3));
    const rounds: number[] = [];
    controller.on((notice) => {
      if (notice.type === 'practice') rounds.push(notice.round.round);
    });
    const state = { done: false };
    const practice = controller.practice({ rounds: 2, episodes: 1, maxSeconds: 1, speed: 1 });
    void practice.finally(() => {
      state.done = true;
    });
    const input: PlaytestInput = {
      down: new Uint32Array(8),
      pressed: new Uint32Array(8),
      released: new Uint32Array(8),
      mods: { shift: false },
      mouse: { dx: 0, dy: 0, wheel: 0, buttons: 0, pressed: 0, released: 0, locked: false },
      focused: true,
    };
    const out = {
      commands: [],
      localCommands: [],
      transforms: new Float32Array(0),
      camera: { follow: 3 },
      hud: undefined,
      look: { yaw: 0, pitch: 0 },
    } as never;
    for (let i = 0; i < 5000 && !state.done; i += 1) {
      if (controller.mode === 'agent') {
        controller.input(input);
        player.x += 0.01;
        controller.stepped(
          packBodies([{ body: 3, position: [player.x, 0, 0], groundState: 1 }]),
          1,
          out,
          1 / 60,
        );
      } else {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    const result = await practice;
    expect(result.rounds).toHaveLength(3);
    expect(rounds).toEqual([1, 2, 3]);
    expect(controller.traces).toHaveLength(0);
    expect(controller.policy).toBe(result.policy);
    expect(result.policy.meta.practiceRounds).toBe(3);
    expect(controller.mode).toBe('play');
    // The first round began at x 2.01: the next two began there again, and practice left the player there.
    expect(placed).toHaveLength(3);
    for (const x of placed) expect(x).toBeCloseTo(2.01, 5);
  });
});
