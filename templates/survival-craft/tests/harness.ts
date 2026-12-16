import {
  actors,
  createGuest,
  Transform,
  type GameEvent,
  type Command,
  type GameContext,
} from 'gameable';
import {
  createMockHost,
  createGameConfig,
  createFrameInput,
  createInputState,
  endFrame,
  press,
  release,
} from 'gameable/test';
import game from '../src/game';
export function boot(rules: Record<string, number> = {}, start = true, saved?: string) {
  const host = createMockHost({
    seed: 123,
    assets: ['env.arena', 'char.hero'],
    raycast: () => null,
  });
  let failure: Error | undefined;
  let inspect: (() => void) | null = null;
  let action: ((ctx: GameContext) => void) | null = null;
  const guest = createGuest(host, {
    ...game,
    snapshot() {
      const call = inspect;
      inspect = null;
      call?.();
      return game.snapshot?.();
    },
    rules: { ...game.rules, ...rules },
    systems: [
      ...game.systems!,
      (ctx) => {
        if (action) {
          const call = action;
          action = null;
          try {
            call(ctx);
          } catch (error) {
            failure = error instanceof Error ? error : new Error(String(error));
          }
        }
      },
    ],
  });
  guest.init(createGameConfig({ fixedHz: 60, seed: 123n }));
  const input = createInputState();
  let frame = 0;
  let begin = start;
  const commands: Command[] = [];
  const events: GameEvent[] = [];
  if (saved)
    events.push({
      tag: 'ui',
      val: { kind: 'submit', id: 'survival-craft:load', value: saved, target: '', x: 0, y: 0 },
    });
  const env = {
    guest,
    input,
    commands,
    read<T>(call: () => T): T {
      let value!: T;
      inspect = () => {
        value = call();
      };
      guest.snapshot();
      return value;
    },
    step(count = 1) {
      for (let i = 0; i < count; i++) {
        const output = guest.tick(
          createFrameInput({
            frame,
            dt: 1 / 60,
            elapsed: frame / 60,
            input,
            events: begin ? [...events, { tag: 'start', val: { reason: 'playtest' } }] : events,
          }),
        );
        commands.push(...output.commands);
        if (failure) {
          const error = failure;
          failure = undefined;
          throw error;
        }
        if (guest.dead) throw new Error('Guest stopped during scenario');
        for (const command of output.commands) {
          if (command.tag === 'set-body-transform') {
            const c = command.val;
            const entity = guest.state.bodyIndex.bodyToEntity[c.body];
            if (entity > 0) {
              Transform.x[entity] = c.position.x;
              Transform.y[entity] = c.position.y;
              Transform.z[entity] = c.position.z;
            }
          }
        }
        events.length = 0;
        begin = false;
        frame++;
        endFrame(input);
      }
    },
    start() {
      begin = true;
      env.step();
    },
    run(call: (ctx: GameContext) => void) {
      action = call;
      env.step();
    },
    tap(key: string) {
      press(input, key);
      env.step();
      release(input, key);
      env.step();
    },
    place(x: number, z: number) {
      Transform.x[guest.state.player] = x;
      Transform.z[guest.state.player] = z;
    },
    camp() {
      return actors.named('camp')!;
    },
  };
  env.step();
  return env;
}
