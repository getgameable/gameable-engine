/** Real guest loop with scripted host physics answers; no renderer or Jolt. */
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  press,
  release,
} from 'gameable/test';
import { actors, createGuest, Transform, type Command, type GameContext } from 'gameable';
import game from '../src/game';
export function boot(start = true) {
  const host = createMockHost({
    seed: 23,
    nowMs: () => 0,
    assets: ['env.arena', 'char.enemy', 'sfx.step', 'prop.partition'],
    raycast: () => null,
  });
  const input = createInputState();
  const commands: Command[] = [];
  let frame = 0;
  let model: Record<string, unknown> = {};
  let action: ((ctx: GameContext) => void) | undefined;
  let observe: ((ctx: GameContext) => void) | undefined;
  const guest = createGuest(host, {
    ...game,
    systems: [(ctx) => action?.(ctx), ...(game.systems ?? []), (ctx) => observe?.(ctx)],
  });
  guest.init(createGameConfig({ seed: 23n, fixedHz: 60 }));
  function step(count = 1) {
    for (let i = 0; i < count; i++) {
      const output = guest.tick(
        createFrameInput({
          frame,
          dt: 1 / 60,
          elapsed: frame / 60,
          input,
          events: frame === 0 && start ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
        }),
      );
      for (const command of output.commands) commands.push(structuredClone(command));
      if (output.hud) model = JSON.parse(output.hud) as Record<string, unknown>;
      frame++;
      endFrame(input);
    }
  }
  function act(fn: (ctx: GameContext) => void) {
    action = fn;
    step();
    action = undefined;
  }
  function check(fn: (ctx: GameContext) => void) {
    observe = fn;
    step();
    observe = undefined;
  }
  function key(code: string) {
    press(input, code);
    step();
    release(input, code);
    step();
  }
  function player(x: number, z: number) {
    act((ctx) => {
      Transform.x[ctx.player] = x;
      Transform.z[ctx.player] = z;
    });
  }
  function parkMonster() {
    act((ctx) => {
      actors.named('listener')!.setPosition(ctx, { x: 100, y: 1.15, z: 100 });
    });
  }
  step(2);
  return {
    guest,
    host,
    commands,
    input,
    step,
    act,
    check,
    key,
    player,
    parkMonster,
    hud: () => model,
  };
}
