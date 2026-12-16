/** Mirrors the base template's fake physics: integrate guest velocity and echo body rows. */
import { BODY_STRIDE, createGuest, type Command, type GameEvent } from 'gameable';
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
import type { SaveRecord } from '../src/save';
export interface Model {
  zone: string;
  coins: number;
  role: string;
  outfit: string;
  happiness: number;
  fishing: string;
  bar: number;
  result: string;
  ended: boolean;
  saveReady: boolean;
  save: SaveRecord;
}
interface Body {
  id: number;
  entity: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
}
export function boot(seed = 123, saved = 'null', start = true) {
  const host = createMockHost({
    seed,
    assets: ['char.visit', 'char.visitor1', 'char.visitor2', 'char.pet', 'commons.block'],
    raycast: () => null,
    nowMs: () => 0,
  });
  const guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: BigInt(seed), fixedHz: 60 }));
  const input = createInputState(),
    bodies: Body[] = [],
    commands: Command[] = [];
  let frame = 0,
    model = {} as Model;
  function step(frames = 1, events: GameEvent[] = []) {
    for (let i = 0; i < frames; i++) {
      const packed = new Float32Array(bodies.length * BODY_STRIDE);
      bodies.forEach((b, index) => {
        b.x += b.vx / 60;
        b.z += b.vz / 60;
        const at = index * BODY_STRIDE;
        packed[at] = b.id;
        packed[at + 1] = b.x;
        packed[at + 2] = b.y;
        packed[at + 3] = b.z;
        packed[at + 7] = 1;
        packed[at + 8] = b.vx;
        packed[at + 10] = b.vz;
        packed[at + 14] = 1;
      });
      const output = guest.tick(
        createFrameInput({
          frame,
          elapsed: frame / 60,
          dt: 1 / 60,
          input,
          bodies: packed,
          events: i === 0 ? events : [],
        }),
      );
      for (const c of output.commands) {
        commands.push(structuredClone(c));
        if (c.tag === 'add-body')
          bodies.push({
            id: c.val.body,
            entity: c.val.entity,
            x: c.val.position.x,
            y: c.val.position.y,
            z: c.val.position.z,
            vx: 0,
            vz: 0,
          });
        if (c.tag === 'move-character') {
          const b = bodies.find((body) => body.id === c.val.body);
          if (b) {
            b.vx = c.val.desiredVelocity.x;
            b.vz = c.val.desiredVelocity.z;
          }
        }
        if (c.tag === 'set-body-transform') {
          const b = bodies.find((body) => body.id === c.val.body);
          if (b) {
            b.x = c.val.position.x;
            b.y = c.val.position.y;
            b.z = c.val.position.z;
          }
        }
      }
      if (output.hud !== undefined) model = JSON.parse(output.hud) as Model;
      endFrame(input);
      frame++;
    }
  }
  function tell(text: string) {
    step(1, [{ tag: 'conversation-event', val: { entity: 1, kind: 'status', text } }]);
  }
  function command(text: string) {
    tell('town:' + text);
  }
  function place(x: number, z: number) {
    const b = bodies.find((body) => body.entity === guest.state.player)!;
    b.x = x;
    b.z = z;
    b.vx = b.vz = 0;
    step(2);
  }
  function tap(key: string) {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  function startGame() {
    step(1, [{ tag: 'start', val: { reason: 'playtest' } }]);
  }
  step(2);
  tell('load:' + saved);
  if (start) startGame();
  return {
    guest,
    commands,
    bodies,
    step,
    tell,
    command,
    place,
    tap,
    startGame,
    get model() {
      return model;
    },
    get frame() {
      return frame;
    },
  };
}
export function earn(h: ReturnType<typeof boot>, times = 2) {
  h.place(0, 0);
  h.command('role:cook');
  h.place(6, 0);
  for (let i = 0; i < times; i++) {
    h.command('work');
    h.step(121);
  }
}
export function timedCatch(h: ReturnType<typeof boot>) {
  h.place(0, -8);
  h.command('cast');
  while (h.model.fishing === 'waiting') h.step();
  while (h.model.bar < 0.48) h.step();
  h.command('reel');
}
