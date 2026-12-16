import { actors, BODY_STRIDE, createGuest, type Command, type GameEvent } from 'gameable';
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

interface Body {
  body: number;
  entity: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
}
export function boot(start = true, saved?: string) {
  const host = createMockHost({
    seed: 41,
    nowMs: () => 0,
    assets: ['env.arena', 'char.hero', 'char.guide'],
    raycast: () => null,
  });
  let probe: (() => void) | undefined;
  const guest = createGuest(host, {
    ...game,
    systems: [...game.systems!, () => probe?.()],
  });
  guest.init(createGameConfig({ seed: 41n, fixedHz: 60 }));
  const input = createInputState();
  const bodies: Body[] = [];
  const commands: Command[] = [];
  const buffer = new Float32Array(64 * BODY_STRIDE);
  let frame = 0;
  let hud = '';
  function step(frames = 1, events: GameEvent[] = []) {
    for (let n = 0; n < frames; n++) {
      bodies.sort((a, b) => a.body - b.body);
      for (let i = 0; i < bodies.length; i++) {
        const b = bodies[i];
        b.x += b.vx / 60;
        b.z += b.vz / 60;
        const offset = i * BODY_STRIDE;
        buffer[offset] = b.body;
        buffer[offset + 1] = b.x;
        buffer[offset + 2] = b.y;
        buffer[offset + 3] = b.z;
        buffer[offset + 7] = 1;
        buffer[offset + 8] = b.vx;
        buffer[offset + 10] = b.vz;
        buffer[offset + 14] = 1;
      }
      const out = guest.tick(
        createFrameInput({
          frame,
          dt: 1 / 60,
          elapsed: frame / 60,
          input,
          bodies: buffer.subarray(0, bodies.length * BODY_STRIDE),
          events: n === 0 ? events : [],
        }),
      );
      if (out.hud) hud = out.hud;
      for (const c of out.commands) {
        // Guest commands are pooled; retain values before the next frame reuses them.
        commands.push(structuredClone(c));
        if (c.tag === 'add-body')
          bodies.push({
            body: c.val.body,
            entity: c.val.entity,
            x: c.val.position.x,
            y: c.val.position.y,
            z: c.val.position.z,
            vx: 0,
            vz: 0,
          });
        if (c.tag === 'move-character') {
          const b = bodies.find((b) => b.body === c.val.body);
          if (b) {
            b.vx = c.val.desiredVelocity.x;
            b.vz = c.val.desiredVelocity.z;
          }
        }
        if (c.tag === 'set-body-transform') {
          const b = bodies.find((b) => b.body === c.val.body);
          if (b) {
            b.x = c.val.position.x;
            b.y = c.val.position.y;
            b.z = c.val.position.z;
          }
        }
      }
      endFrame(input);
      frame++;
    }
  }
  function read<T>(query: () => T): T {
    let result!: T;
    let error: unknown;
    probe = () => {
      try {
        result = query();
      } catch (caught) {
        error = caught;
      }
    };
    step();
    probe = undefined;
    if (error instanceof Error) throw error;
    if (error) throw new Error('Guest probe failed', { cause: error });
    return result;
  }
  function place(name = 'pad0') {
    const p = read(() => actors.named(name)!.position);
    const b = bodies.find((b) => b.entity === guest.state.player)!;
    b.x = p.x;
    b.z = p.z + 1;
    b.vx = 0;
    b.vz = 0;
    step();
  }
  function tap(key: string) {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  function action(id: string, value: string) {
    step(1, [{ tag: 'ui', val: { id, value, kind: 'click', target: '', x: 0, y: 0 } }]);
  }
  step();
  if (saved !== undefined) action('load-save', saved);
  if (start) step(1, [{ tag: 'start', val: { reason: 'playtest' } }]);
  return {
    guest,
    read,
    host,
    input,
    bodies,
    commands,
    step,
    place,
    tap,
    action,
    hud: () => {
      step(16);
      return JSON.parse(hud) as Record<string, string | number | boolean>;
    },
  };
}
