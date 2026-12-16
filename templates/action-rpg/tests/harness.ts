import {
  BODY_STRIDE,
  createGuest,
  type Command,
  type GameContext,
  type GameEvent,
  type Guest,
  type HostFrameInput,
} from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  endFrame,
  press,
  release,
  type MutableInputState,
} from 'gameable/test';

import cast from '../src/cast.json';
import game from '../src/game';
import type { ActionHud } from '../src/hud';

const GRAVITY = 9.81;

interface FakeBody {
  body: number;
  entity: number;
  character: boolean;
  floorY: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

interface Harness {
  guest: Guest;
  input: MutableInputState;
  bodies: FakeBody[];
  commands: { tag: string; val: unknown }[];
  hud: () => ActionHud | null;
  cameras: { position: { x: number; y: number; z: number }; fovYDeg: number }[];
  step(frames?: number): void;
  run<T>(action: (ctx: GameContext) => T): T;
  tell(line: string): void;
  start(): void;
  tap(key: string): void;
  body(entity: number): FakeBody;
}

export function boot(onInit?: (ctx: GameContext) => void): Harness {
  const host = createMockHost({
    seed: 0xa11c3,
    nowMs: () => 0,
    assets: [
      ...cast.heroes.map((h) => `char.hero.${h.id}`),
      'char.soldier',
      'sfx.hit',
      'sfx.fall',
      'sfx.swing',
      'sfx.rise',
    ],
    raycast: () => null,
  });
  let action: ((ctx: GameContext) => void) | null = null;
  const guest = createGuest(host, {
    ...game,
    systems: [
      ...(game.systems ?? []),
      (ctx) => {
        const pendingAction = action;
        action = null;
        pendingAction?.(ctx);
      },
    ],
    init(ctx) {
      game.init?.(ctx);
      onInit?.(ctx);
    },
  });
  guest.init(createGameConfig({ seed: 0xa11c3n, fixedHz: 60 }));
  const input = createInputState();
  const bodies: FakeBody[] = [];
  const commands: { tag: string; val: unknown }[] = [];
  const cameras: Harness['cameras'] = [];
  const buffer = new Float32Array(64 * BODY_STRIDE);
  let pending: GameEvent[] = [];
  let hudJson: string | undefined;
  let frame = 0;

  function applyCommands(output: { commands: readonly Command[] }): void {
    for (const command of output.commands) {
      commands.push({ tag: command.tag, val: command.val });
      if (command.tag === 'add-body') {
        const c = command.val;
        bodies.push({
          body: c.body,
          entity: c.entity,
          character: c.kind === 'character',
          floorY: c.position.y,
          x: c.position.x,
          y: c.position.y,
          z: c.position.z,
          vx: 0,
          vy: 0,
          vz: 0,
        });
      } else if (command.tag === 'remove-body') {
        const index = bodies.findIndex((b) => b.body === command.val);
        if (index >= 0) bodies.splice(index, 1);
      } else if (command.tag === 'move-character') {
        const c = command.val;
        const record = bodies.find((b) => b.body === c.body);
        if (record) {
          record.vx = c.desiredVelocity.x;
          record.vz = c.desiredVelocity.z;
          if (c.jump) record.vy = 5;
        }
      } else if (command.tag === 'set-body-transform') {
        const c = command.val;
        const record = bodies.find((b) => b.body === c.body);
        if (record) {
          record.x = c.position.x;
          record.y = c.position.y;
          record.z = c.position.z;
          record.floorY = c.position.y;
        }
      }
    }
  }

  function packBodies(dt: number): number {
    bodies.sort((a, b) => a.body - b.body);
    for (const [index, record] of bodies.entries()) {
      if (record.character) record.vy -= GRAVITY * dt;
      record.x += record.vx * dt;
      record.y += record.vy * dt;
      record.z += record.vz * dt;
      if (record.character && record.y <= record.floorY) {
        record.y = record.floorY;
        record.vy = 0;
      }
      const base = index * BODY_STRIDE;
      buffer[base] = record.body;
      buffer[base + 1] = record.x;
      buffer[base + 2] = record.y;
      buffer[base + 3] = record.z;
      buffer[base + 4] = 0;
      buffer[base + 5] = 0;
      buffer[base + 6] = 0;
      buffer[base + 7] = 1;
      buffer[base + 8] = record.vx;
      buffer[base + 9] = record.vy;
      buffer[base + 10] = record.vz;
      buffer[base + 11] = 0;
      buffer[base + 12] = 0;
      buffer[base + 13] = 0;
      buffer[base + 14] = record.character ? (record.y <= record.floorY ? 1 : 4) : 0;
    }
    return bodies.length;
  }

  function step(frames = 1): void {
    const dt = 1 / 60;
    for (let i = 0; i < frames; i += 1) {
      const rows = packBodies(dt);
      const frameInput: HostFrameInput = createFrameInput({
        frame,
        dt,
        elapsed: frame * dt,
        input,
        bodies: buffer.subarray(0, rows * BODY_STRIDE),
        events: pending,
      });
      pending = [];
      const output = guest.tick(frameInput);
      applyCommands(output);
      if (output.hud !== undefined) hudJson = output.hud;
      if (output.camera)
        cameras.push({ position: { ...output.camera.position }, fovYDeg: output.camera.fovYDeg });
      endFrame(input);
      frame += 1;
    }
  }

  const harness: Harness = {
    guest,
    input,
    bodies,
    commands,
    cameras,
    hud: () => (hudJson === undefined ? null : (JSON.parse(hudJson) as ActionHud)),
    step,
    run<T>(callback: (ctx: GameContext) => T): T {
      let result!: T;
      action = (ctx) => {
        result = callback(ctx);
      };
      step();
      return result;
    },
    tell(line) {
      pending.push({ tag: 'conversation-event', val: { entity: 0, kind: 'status', text: line } });
    },
    start() {
      pending.push({ tag: 'start', val: { reason: 'capture' } });
    },
    tap(key) {
      press(input, key);
      step(1);
      release(input, key);
      step(1);
    },
    body(entity) {
      const record = bodies.find((b) => b.entity === entity);
      if (!record) throw new Error(`entity ${String(entity)} has no body`);
      return record;
    },
  };
  // The commands `init` queued (the four heroes with their bodies) land in frame 0.
  step(1);
  return harness;
}

/** The page's lines a real host sends once each hero stands. */
export function heroesStand(h: Harness): void {
  h.tell(`setup:${String(cast.heroes.length)},0`);
  h.tell('aspect:1.778');
  for (let i = 0; i < cast.heroes.length; i += 1) {
    h.tell(`frame:${String(i)},0,1.58,3.8,0,1.05,0,37.85`);
    h.tell(`drawn:${String(i)}`);
  }
  h.step(2);
}

export function chooseAndPlay(h: Harness): void {
  heroesStand(h);
  h.start();
  h.step(2);
  h.tell('play:4.0,9.1,12,52');
  h.step(2);
}
