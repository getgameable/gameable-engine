import { beforeEach, describe, expect, it } from 'vitest';

import { joined, payloads, rig, roomFrame } from './net/netTesting';
import { prefab, resetPrefabRegistry } from './prefab';
import { hold, stubInput } from './testing';
import { createThirdPersonController } from './thirdPerson';
import type { GameContext } from './defineGame';
import type { AddBodyCmd, MoveCharacterCmd } from './types';

const AUTHORITY = '{"net":{"role":"authority"}}';

describe('createThirdPersonController().updatePlayers', () => {
  beforeEach(() => {
    resetPrefabRegistry();
  });

  it('drives the entity a player possesses, not the one they joined with', () => {
    const body = { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' } as const;
    const Avatar = prefab({ name: 'avatar', body, health: 100 });
    const Car = prefab({ name: 'car', body, health: 100 });
    const controller = createThirdPersonController();
    let car = 0;
    const { guest } = rig(
      {
        player: { prefab: Avatar },
        init: (ctx) => {
          controller.reset(ctx);
        },
        systems: [
          {
            on: 'authority',
            run: (ctx: GameContext) => {
              if (ctx.frame === 2) {
                car = ctx.spawn(Car, { x: 5, y: 0, z: 0 });
                ctx.players.get(0)?.possess(car);
              }
              controller.updatePlayers(ctx);
            },
          },
        ],
      },
      AUTHORITY,
    );
    const w = stubInput();
    hold(w, 'W');
    const players = [{ player: 0, seq: 0, input: w }];
    const bodies = new Map<number, number>();
    const moved: number[] = [];
    for (let frame = 0; frame < 5; frame += 1) {
      const out = guest.tick(roomFrame(frame, frame === 0 ? [joined(0)] : [], players));
      for (const c of payloads<AddBodyCmd>(out.commands, 'add-body')) bodies.set(c.body, c.entity);
      if (frame === 4) {
        for (const c of payloads<MoveCharacterCmd>(out.commands, 'move-character')) {
          moved.push(bodies.get(c.body) ?? -1);
        }
      }
    }
    expect(car).not.toBe(0);
    expect(moved).toEqual([car]);
    expect(controller.stateOf(0)?.vz).toBeLessThan(0);
  });

  it('walks a player whose prefab has no health', () => {
    const body = { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' } as const;
    const Walker = prefab({ name: 'walker', body });
    const controller = createThirdPersonController();
    const { guest } = rig(
      {
        player: { prefab: Walker },
        init: (ctx) => {
          controller.reset(ctx);
        },
        systems: [
          {
            on: 'authority',
            run: (ctx: GameContext) => {
              controller.updatePlayers(ctx);
            },
          },
        ],
      },
      AUTHORITY,
    );
    const w = stubInput();
    hold(w, 'W');
    const players = [{ player: 0, seq: 0, input: w }];
    for (let frame = 0; frame < 5; frame += 1) {
      guest.tick(roomFrame(frame, frame === 0 ? [joined(0)] : [], players));
    }
    expect(controller.stateOf(0)?.vz).toBeLessThan(0);
  });

  it('starts the possessed entity from rest: the seat state resets on an entity change', () => {
    const body = { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' } as const;
    const Avatar = prefab({ name: 'avatar', body, health: 100 });
    const Car = prefab({ name: 'car', body, health: 100 });
    const controller = createThirdPersonController();
    const speeds: number[] = [];
    const { guest } = rig(
      {
        player: { prefab: Avatar },
        init: (ctx) => {
          controller.reset(ctx);
        },
        systems: [
          {
            on: 'authority',
            run: (ctx: GameContext) => {
              if (ctx.frame === 40)
                ctx.players.get(0)?.possess(ctx.spawn(Car, { x: 5, y: 0, z: 0 }));
              controller.updatePlayers(ctx);
              speeds.push(-(controller.stateOf(0)?.vz ?? 0));
            },
          },
        ],
      },
      AUTHORITY,
    );
    const w = stubInput();
    hold(w, 'W');
    const players = [{ player: 0, seq: 0, input: w }];
    for (let frame = 0; frame <= 40; frame += 1) {
      guest.tick(roomFrame(frame, frame === 0 ? [joined(0)] : [], players));
    }
    // 39 steps of W: at the 3.2 m/s default walk speed. The car's first step
    // starts from rest: one step of the default 10 m/s^2 acceleration.
    expect(speeds[39]).toBeCloseTo(3.2, 1);
    expect(speeds[40]).toBeCloseTo(10 / 60, 3);
  });

  it('turns the velocity the way asked at once, and eases only its speed', () => {
    // A reversal at speed is a turn, not a stop and a start: the speed stays, the way flips
    // in one step. (Eased as a vector it passed through zero, and the movement system
    // answered a held S with a stop take before the start the other way.)
    const body = { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' } as const;
    const Avatar = prefab({ name: 'avatar', body, health: 100 });
    const controller = createThirdPersonController();
    const trace: { vz: number; speed: number }[] = [];
    const { guest } = rig(
      {
        player: { prefab: Avatar },
        init: (ctx) => {
          controller.reset(ctx);
        },
        systems: [
          {
            on: 'authority',
            run: (ctx: GameContext) => {
              controller.updatePlayers(ctx);
              const state = controller.stateOf(0);
              trace.push({ vz: state?.vz ?? 0, speed: state?.speed ?? 0 });
            },
          },
        ],
      },
      AUTHORITY,
    );
    const w = stubInput();
    hold(w, 'W');
    const s = stubInput();
    hold(s, 'S');
    const none = stubInput();
    // 40 steps of W, 20 of S, then nothing.
    for (let frame = 0; frame <= 60; frame += 1) {
      const input = frame <= 40 ? w : frame <= 60 ? s : none;
      guest.tick(roomFrame(frame, frame === 0 ? [joined(0)] : [], [{ player: 0, seq: 0, input }]));
    }
    // At speed ahead (-z), then at the same speed back (+z) the very next step.
    expect(trace[40].vz).toBeCloseTo(-3.2, 1);
    expect(trace[41].vz).toBeCloseTo(3.2, 1);
    // The speed never dropped on the way round.
    for (let i = 40; i <= 60; i += 1) expect(trace[i].speed).toBeCloseTo(3.2, 1);
  });

  it('never divides by a pace of 0: a run-only game lets go of Shift with W held', () => {
    // walkSpeed 0, runSpeed 6: Shift up while W is still down asks a pace of 0 with speed left
    // over; it eases down along the way it goes, never 0/0 (NaN)
    const body = { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' } as const;
    const Avatar = prefab({ name: 'avatar', body, health: 100 });
    const controller = createThirdPersonController();
    const trace: { vz: number; speed: number }[] = [];
    const { guest } = rig(
      {
        rules: { walkSpeed: 0, runSpeed: 6 },
        player: { prefab: Avatar },
        init: (ctx) => {
          controller.reset(ctx);
        },
        systems: [
          {
            on: 'authority',
            run: (ctx: GameContext) => {
              controller.updatePlayers(ctx);
              const state = controller.stateOf(0);
              trace.push({ vz: state?.vz ?? 0, speed: state?.speed ?? 0 });
            },
          },
        ],
      },
      AUTHORITY,
    );
    const run = stubInput();
    hold(run, 'W');
    hold(run, 'Shift');
    const walk = stubInput();
    hold(walk, 'W');
    for (let frame = 0; frame <= 60; frame += 1) {
      const input = frame <= 30 ? run : walk;
      guest.tick(roomFrame(frame, frame === 0 ? [joined(0)] : [], [{ player: 0, seq: 0, input }]));
    }
    expect(trace[30].speed).toBeGreaterThan(1);
    for (const t of trace) {
      expect(Number.isFinite(t.vz)).toBe(true);
      expect(Number.isFinite(t.speed)).toBe(true);
    }
    expect(trace[60].speed).toBe(0);
  });

  it('eases to a stop at the deceleration once the keys are up', () => {
    const body = { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' } as const;
    const Avatar = prefab({ name: 'avatar', body, health: 100 });
    const controller = createThirdPersonController();
    const speeds: number[] = [];
    const { guest } = rig(
      {
        player: { prefab: Avatar },
        init: (ctx) => {
          controller.reset(ctx);
        },
        systems: [
          {
            on: 'authority',
            run: (ctx: GameContext) => {
              controller.updatePlayers(ctx);
              speeds.push(controller.stateOf(0)?.speed ?? 0);
            },
          },
        ],
      },
      AUTHORITY,
    );
    const w = stubInput();
    hold(w, 'W');
    const none = stubInput();
    for (let frame = 0; frame <= 60; frame += 1) {
      const input = frame <= 40 ? w : none;
      guest.tick(roomFrame(frame, frame === 0 ? [joined(0)] : [], [{ player: 0, seq: 0, input }]));
    }
    // From 3.2 m/s down by the default 14 m/s^2: 0.233 m/s a step, still until 0.05 m/s.
    expect(speeds[40]).toBeCloseTo(3.2, 1);
    expect(speeds[41]).toBeCloseTo(3.2 - 14 / 60, 2);
    expect(speeds[50]).toBeCloseTo(3.2 - (10 * 14) / 60, 2);
    expect(speeds[60]).toBe(0);
  });

  it('freezes only the players the predicate names: one talks, the other walks', () => {
    const body = { shape: 'capsule', dims: [0.3, 0.9], kind: 'character' } as const;
    const Avatar = prefab({ name: 'avatar', body, health: 100 });
    const controller = createThirdPersonController();
    const { guest } = rig(
      {
        player: { prefab: Avatar },
        init: (ctx) => {
          controller.reset(ctx);
        },
        systems: [
          {
            on: 'authority',
            run: (ctx: GameContext) => {
              controller.updatePlayers(ctx, (player) => player.id === 0);
            },
          },
        ],
      },
      AUTHORITY,
    );
    const w = stubInput();
    hold(w, 'W');
    const players = [
      { player: 0, seq: 0, input: w },
      { player: 1, seq: 0, input: w },
    ];
    for (let frame = 0; frame < 10; frame += 1) {
      guest.tick(roomFrame(frame, frame === 0 ? [joined(0), joined(1)] : [], players));
    }
    expect(controller.stateOf(0)?.vz).toBeCloseTo(0, 5);
    expect(controller.stateOf(1)?.vz).toBeLessThan(0);
  });
});
