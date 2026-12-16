/** The host's body rows and commands, with explicit placement instead of fake collision. */
import {
  actors,
  BODY_STRIDE,
  RigidBody,
  createGuest,
  type GameContext,
  type RayHit,
} from 'gameable';
import {
  createMockHost,
  createInputState,
  createFrameInput,
  createGameConfig,
  endFrame,
  press,
  release,
} from 'gameable/test';
import game from '../src/game';

export function boot(started = true) {
  let ctx!: GameContext;
  let hit: RayHit | null = null;
  const host = createMockHost({
    assets: ['env.arena', 'char.hero', 'cube-muted', 'cube-mint', 'sphere-mint'],
    raycast: () => hit,
  });
  const named = new Map<string, NonNullable<ReturnType<typeof actors.named>>>();
  const guest = createGuest(host, {
    ...game,
    init(c) {
      game.init?.(c);
      ctx = c;
    },
    systems: [
      ...(game.systems ?? []),
      () => {
        for (const name of ['star1', 'ferry', 'spinner']) {
          const actor = actors.named(name);
          if (actor) named.set(name, actor);
        }
      },
    ],
  });
  guest.init(createGameConfig());
  const input = createInputState();
  const body = new Float32Array(BODY_STRIDE);
  body[0] = RigidBody.handle[guest.state.player];
  body[1] = 0;
  body[2] = 11.4;
  body[3] = 0;
  body[7] = 1;
  body[14] = 1;
  let frame = 0;
  let hud = '';
  const running = started;
  function step(frames = 1) {
    let out!: ReturnType<typeof guest.tick>;
    for (let i = 0; i < frames; i++) {
      out = guest.tick(
        createFrameInput({
          frame,
          elapsed: frame / 60,
          input,
          bodies: body,
          events: running && frame === 0 ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
        }),
      );
      if (out.hud !== undefined) hud = out.hud;
      for (const c of out.commands) {
        if (c.tag === 'set-body-transform' && c.val.body === body[0]) {
          body[1] = c.val.position.x;
          body[2] = c.val.position.y;
          body[3] = c.val.position.z;
        }
      }
      frame++;
      endFrame(input);
    }
    return out;
  }
  function tap(key: string) {
    press(input, key);
    const out = structuredClone(step());
    release(input, key);
    step();
    return out;
  }
  function place(x: number, y: number, z: number) {
    body[1] = x;
    body[2] = y;
    body[3] = z;
    return step();
  }
  step();
  return {
    guest,
    ctx,
    body,
    input,
    step,
    tap,
    place,
    named,
    wall(value: RayHit | null) {
      hit = value;
    },
    get hud() {
      return JSON.parse(hud) as { text: Record<string, string>; message?: string };
    },
  };
}
