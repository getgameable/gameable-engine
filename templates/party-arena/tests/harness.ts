import { createGuest, Transform, RigidBody, type GameContext } from 'gameable';
import {
  createMockHost,
  createGameConfig,
  createFrameInput,
  createInputState,
  press,
  release,
  endFrame,
} from 'gameable/test';
import game from '../src/game';
import { roundState } from '../src/content';
import { roster } from '../src/roster';
export function boot(start = true) {
  let ctx!: GameContext,
    frame = 0;
  const input = createInputState();
  const commands: { tag: string; val: unknown }[] = [];
  let pending: (() => void) | null = null;
  const guest = createGuest(createMockHost({ assets: game.assets as string[] }), {
    ...game,
    systems: [
      ...(game.systems ?? []),
      () => {
        const action = pending;
        pending = null;
        action?.();
      },
    ],
    init(context) {
      ctx = context;
      game.init?.(context);
    },
  });
  guest.init(createGameConfig());
  const velocity = new Map<number, { x: number; z: number }>();
  let hud = '';
  function step(count = 1) {
    for (let i = 0; i < count; i++) {
      for (const [entity, v] of velocity) {
        Transform.x[entity] += v.x / 60;
        Transform.z[entity] += v.z / 60;
      }
      velocity.clear();
      const output = guest.tick(
        createFrameInput({
          frame,
          elapsed: frame / 60,
          input,
          events: start && frame === 1 ? [{ tag: 'start', val: { reason: 'capture' } }] : [],
        }),
      );
      for (const command of output.commands) {
        commands.push({ tag: command.tag, val: command.val });
        if (command.tag === 'set-body-transform' || command.tag === 'move-character') {
          const c = command.val;
          for (let entity = 1; entity < 512; entity++) {
            if (RigidBody.handle[entity] !== c.body) continue;
            if (command.tag === 'set-body-transform') {
              Transform.x[entity] = command.val.position.x;
              Transform.y[entity] = command.val.position.y;
              Transform.z[entity] = command.val.position.z;
            } else
              velocity.set(entity, {
                x: command.val.desiredVelocity.x,
                z: command.val.desiredVelocity.z,
              });
            break;
          }
        }
      }
      if (output.hud !== undefined) hud = output.hud;
      endFrame(input);
      frame++;
    }
  }
  function tap(key: string) {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  function until(phase: string, round = roundState.round) {
    for (let i = 0; i < 12000 && (roundState.phase !== phase || roundState.round !== round); i++)
      step();
    if (roundState.phase !== phase || roundState.round !== round)
      throw new Error(`Did not reach ${phase} ${round}`);
  }
  function place(id: number, x: number, y: number, z: number) {
    const entity = roster[id].entity;
    velocity.delete(entity);
    Transform.x[entity] = x;
    Transform.y[entity] = y;
    Transform.z[entity] = z;
  }
  function run<T>(fn: () => T): T {
    let result!: T;
    pending = () => {
      result = fn();
    };
    step();
    return result;
  }
  step(3);
  return {
    run,
    ctx,
    guest,
    step,
    tap,
    until,
    place,
    commands,
    hud: () => JSON.parse(hud) as { text: Record<string, string>; message: string },
  };
}
