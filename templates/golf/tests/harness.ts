import type { PhysicsDriver } from './physics';
import { BODY_STRIDE, createGuest, type Command, type GameContext, type GameEvent } from 'gameable';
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
import manifest from '../src/assets.json';
import { golf, roster } from '../src/state';

interface Body {
  id: number;
  entity: number;
  kind: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  enabled: boolean;
}
/** Mirrors host body commands. This mock is not Jolt; only Jolt integration is outside this unit suite. */
export function boot(start = true, driver?: PhysicsDriver) {
  const host = createMockHost({ seed: 123, assets: manifest.assets.map((asset) => asset.id) });
  let action: ((ctx: GameContext) => void) | undefined;
  const guest = createGuest(host, {
    ...game,
    systems: [
      ...game.systems!,
      (ctx) => {
        const fn = action;
        action = undefined;
        fn?.(ctx);
      },
    ],
  });
  guest.init(createGameConfig({ seed: 123n, fixedHz: 60 }));
  const bodies = new Map<number, Body>();
  const commands: Command[] = [];
  const buffer = new Float32Array(256 * BODY_STRIDE);
  const input = createInputState();
  let frame = 0;
  let hud = '';
  let camera: unknown;
  function apply(command: Command) {
    driver?.apply(command);
    commands.push(structuredClone(command));
    if (command.tag === 'add-body' && command.val.body !== 0) {
      const c = command.val;
      bodies.set(c.body, {
        id: c.body,
        entity: c.entity,
        kind: c.kind,
        x: c.position.x,
        y: c.position.y,
        z: c.position.z,
        vx: 0,
        vy: 0,
        vz: 0,
        enabled: true,
      });
    } else if (command.tag === 'remove-body') bodies.delete(command.val);
    else if (command.tag === 'set-body-transform') {
      const b = bodies.get(command.val.body);
      if (b) Object.assign(b, command.val.position);
    } else if (command.tag === 'set-body-velocity') {
      const b = bodies.get(command.val.body);
      if (b && command.val.linear) {
        b.vx = command.val.linear.x;
        b.vy = command.val.linear.y;
        b.vz = command.val.linear.z;
      }
    } else if (command.tag === 'apply-impulse') {
      const b = bodies.get(command.val.body);
      if (b) {
        b.vx += command.val.impulse.x;
        b.vy += command.val.impulse.y;
        b.vz += command.val.impulse.z;
      }
    } else if (command.tag === 'set-body-enabled') {
      const b = bodies.get(command.val.body);
      if (b) b.enabled = command.val.enabled;
    }
  }
  function step(n = 1, events: GameEvent[] = []) {
    for (let tick = 0; tick < n; tick++) {
      let count = 0;
      if (driver) {
        count = driver.read(buffer);
        for (let i = 0; i < count; i++) {
          const j = i * BODY_STRIDE;
          const b = bodies.get(buffer[j]);
          if (b)
            Object.assign(b, {
              x: buffer[j + 1],
              y: buffer[j + 2],
              z: buffer[j + 3],
              vx: buffer[j + 8],
              vy: buffer[j + 9],
              vz: buffer[j + 10],
            });
        }
      } else
        for (const b of bodies.values()) {
          if (b.kind === 'dynamic' && b.enabled) {
            const previousY = b.y;
            b.vy -= 9.81 / 60;
            b.x += b.vx / 60;
            b.y += b.vy / 60;
            b.z += b.vz / 60;
            const centre = Math.round(b.x / 14) * 14;
            if (
              Math.abs(b.x - centre) < 4.9 &&
              Math.abs(b.z) < 10 &&
              previousY >= 3.42 &&
              b.y < 3.43 &&
              b.vy < 0
            ) {
              b.y = 3.43;
              b.vy = 0;
            }
          }
          const j = count++ * BODY_STRIDE;
          buffer[j] = b.id;
          buffer[j + 1] = b.x;
          buffer[j + 2] = b.y;
          buffer[j + 3] = b.z;
          buffer[j + 4] = buffer[j + 5] = buffer[j + 6] = 0;
          buffer[j + 7] = 1;
          buffer[j + 8] = b.vx;
          buffer[j + 9] = b.vy;
          buffer[j + 10] = b.vz;
        }
      const output = guest.tick(
        createFrameInput({
          frame,
          dt: 1 / 60,
          elapsed: frame / 60,
          input,
          bodies: buffer.subarray(0, count * BODY_STRIDE),
          events: tick === 0 ? events : [],
        }),
      );
      for (const command of output.commands) apply(command);
      if (output.hud !== undefined) hud = output.hud;
      camera = structuredClone(output.camera);
      endFrame(input);
      frame++;
    }
  }
  function run(fn: (ctx: GameContext) => void) {
    action = fn;
    step();
  }
  function tap(key: string) {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  function ball(seat = golf.turn) {
    const b = [...bodies.values()].find((b) => b.entity === roster[seat].ball!.entity);
    if (!b) throw new Error('ball missing');
    return b;
  }
  step();
  if (start) {
    step(1, [{ tag: 'start', val: { reason: 'playtest' } }]);
    step(122);
  }
  return {
    guest,
    bodies,
    commands,
    input,
    step,
    run,
    tap,
    ball,
    hud: () => JSON.parse(hud) as Record<string, unknown>,
    camera: () => camera,
  };
}
