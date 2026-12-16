import { createGuest, type GameEvent } from 'gameable';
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
import type { StrategyHud } from '../src/game';
import cast from '../src/cast.json';

// A flat y=0 floor supports the production characterMovement solver. Picking
// returns a scripted collider, while mouse position still drives SDK ground rays.
const characterAssets = cast.heroes.map((h) => `char.hero.${h.id}`);
export function boot() {
  let picked = 0;
  const host = createMockHost({
    assets: [...characterAssets, 'char.soldier', 'cube-muted', 'cube-dark'],
    raycast(p, d, max) {
      if (picked && max > 100)
        return {
          entity: picked,
          body: picked,
          distance: 10,
          point: { x: p.x + d.x * 10, y: 1, z: p.z + d.z * 10 },
          normal: { x: 0, y: 1, z: 0 },
        };
      if (d.y >= 0) return null;
      const distance = p.y / -d.y;
      if (distance < 0 || distance > max) return null;
      return {
        entity: 0,
        body: 0,
        distance,
        point: { x: p.x + d.x * distance, y: 0, z: p.z + d.z * distance },
        normal: { x: 0, y: 1, z: 0 },
      };
    },
    shapeCast(shape, p, _r, d, max) {
      if (d.y >= 0) return null;
      const bottom =
        p.y - shape.halfExtents.y - (shape.kind === 'capsule' ? shape.halfExtents.x : 0);
      const distance = Math.max(0, bottom / -d.y);
      if (distance > max) return null;
      return {
        entity: 0,
        body: 0,
        distance,
        point: { x: p.x, y: 0, z: p.z },
        normal: { x: 0, y: 1, z: 0 },
      };
    },
  });
  let inspect: (() => void) | undefined;
  const guest = createGuest(host, {
    ...game,
    update(ctx) {
      game.update?.(ctx);
      inspect?.();
      inspect = undefined;
    },
  });
  guest.init(createGameConfig({ viewportWidth: 1000, viewportHeight: 800 }));
  const input = createInputState();
  input.mouse.locked = false;
  input.mouse.x = 500;
  input.mouse.y = 400;
  let frame = 0,
    events: GameEvent[] = [],
    hud: StrategyHud;
  const outputs: ReturnType<typeof guest.tick>[] = [];
  const commands: { tag: string; val: unknown }[] = [];
  function step(count = 1) {
    for (let i = 0; i < count; i++) {
      const out = guest.tick(createFrameInput({ frame: frame++, input, events }));
      events = [];
      outputs.push(out);
      for (const command of out.commands)
        commands.push(JSON.parse(JSON.stringify(command)) as { tag: string; val: unknown });
      if (out.hud !== undefined) hud = JSON.parse(out.hud) as StrategyHud;
      endFrame(input);
      for (const pad of input.gamepads) {
        pad.pressed = 0;
        pad.released = 0;
      }
    }
  }
  function tell(text: string) {
    events.push({ tag: 'conversation-event', val: { entity: 0, kind: 'status', text } });
    step();
  }
  function click(entity = 0, button = 1, x = input.mouse.x, y = input.mouse.y) {
    picked = entity;
    input.mouse.x = x;
    input.mouse.y = y;
    input.mouse.pressed = button;
    input.mouse.buttons = button;
    step();
    input.mouse.released = button;
    input.mouse.buttons = 0;
    step();
    picked = 0;
  }
  function tap(key: string) {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  step();
  return {
    read<T>(fn: () => T): T {
      let result: T;
      inspect = () => {
        result = fn();
      };
      step();
      return result!;
    },
    guest,
    input,
    outputs,
    commands,
    host,
    step,
    tell,
    click,
    tap,
    hud: () => hud!,
    start() {
      events.push({ tag: 'start', val: { reason: 'playtest' } });
      step(2);
    },
  };
}
