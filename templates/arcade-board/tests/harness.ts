import { createGuest, type GameContext, type GameEvent } from 'gameable';
import {
  createMockHost,
  createGameConfig,
  createInputState,
  createFrameInput,
  endFrame,
  press,
  release,
} from 'gameable/test';
import game from '../src/game';
import cast from '../src/cast.json';
import type { ArcadeHud } from '../src/hud';
export function boot() {
  const host = createMockHost({
    seed: 42,
    assets: cast.heroes.map((h) => `char.hero.${h.id}`),
    raycast: () => null,
  });
  const originalLog = host.log.bind(host);
  host.log = (level, message) => {
    originalLog(level, message);
    if (level === 'error') throw new Error(message);
  };
  let action: (() => void) | undefined;
  let ctx!: GameContext;
  const guest = createGuest(host, {
    ...game,
    systems: [
      () => {
        const pendingAction = action;
        action = undefined;
        pendingAction?.();
      },
      ...(game.systems ?? []),
    ],
    init(c) {
      game.init?.(c);
      ctx = c;
    },
  });
  guest.init(createGameConfig({ seed: 42n, fixedHz: 60 }));
  const input = createInputState();
  let frame = 0;
  let pending: GameEvent[] = [];
  let hud: ArcadeHud | null = null;
  function step(n = 1) {
    for (let i = 0; i < n; i++) {
      const out = guest.tick(
        createFrameInput({ frame, elapsed: frame / 60, dt: 1 / 60, input, events: pending }),
      );
      pending = [];
      if (out.hud !== undefined) hud = JSON.parse(out.hud) as ArcadeHud;
      frame++;
      endFrame(input);
    }
  }
  step();
  return {
    guest,
    ctx,
    act(fn: () => void) {
      action = fn;
      step();
    },
    step,
    hud: () => hud!,
    start() {
      pending.push({ tag: 'start', val: { reason: 'capture' } });
      step(65);
    },
    tell(text: string) {
      pending.push({ tag: 'conversation-event', val: { entity: 0, kind: 'status', text } });
      step();
    },
    tap(key: string) {
      press(input, key);
      step();
      release(input, key);
      step();
    },
  };
}
