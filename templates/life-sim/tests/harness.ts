import {
  actors,
  createGuest,
  getAttribute,
  countItem,
  hasTag,
  gameState,
  type GameContext,
  type GameEvent,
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
import { life, resident, type LifeState } from '../src/state';
export function boot(days = 7, actionsPerMoment = 2, seed = 134, lifeSave: unknown = null) {
  let pending: ((ctx: GameContext) => void) | undefined;
  let observed!: LifeState & {
    mood: number;
    energy: number;
    hunger: number;
    coins: number;
    seated: boolean;
    tired: boolean;
    phase: string;
    targets: number[];
  };
  const host = createMockHost({ seed, assets: game.assets as string[], raycast: () => null });
  const input = createInputState();
  const guest = createGuest(host, {
    ...game,
    rules: { ...game.rules, days, actionsPerMoment },
    systems: [
      (ctx) => {
        const action = pending;
        pending = undefined;
        action?.(ctx);
      },
      ...game.systems!,
      () => {
        const actor = resident();
        if (!actor) return;
        observed = {
          ...(JSON.parse(JSON.stringify(life())) as LifeState),
          mood: getAttribute(actor, 'mood'),
          energy: getAttribute(actor, 'energy'),
          hunger: getAttribute(actor, 'hunger'),
          coins: countItem(actor, 'coin'),
          seated: hasTag(actor, 'state.seated'),
          tired: hasTag(actor, 'state.tired'),
          phase: gameState()!.props.phase,
          targets: ['arden', 'brook', 'cleo', 'dev'].map((id) => {
            const ai = actors.named(`${id}.ai`)!;
            return (ai.state.aiMovement as { target: { entity: number } }).target.entity;
          }),
        };
      },
    ],
  });
  const config = createGameConfig({
    seed: BigInt(seed),
    fixedHz: 60,
    options: JSON.stringify({ lifeSave }),
  });
  guest.init(config);
  let frame = 0;
  function step(action?: (ctx: GameContext) => void, events: GameEvent[] = []) {
    pending = action;
    const output = guest.tick(createFrameInput({ frame: frame++, input, events }));
    endFrame(input);
    return output;
  }
  step();
  return {
    guest,
    host,
    input,
    config,
    step,
    get state() {
      return observed;
    },
    start() {
      return step(undefined, [{ tag: 'start', val: { reason: 'playtest' } }]);
    },
    tap(key: string) {
      press(input, key);
      step();
      release(input, key);
      step();
    },
  };
}
