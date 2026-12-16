import {
  BODY_STRIDE,
  createGuest,
  gameState,
  teamOf,
  teamScore,
  playerControllerOf,
  pawnOf,
  type Command,
  type GameStateProps,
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

interface Body {
  body: number;
  entity: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  character: boolean;
  dynamic: boolean;
}
/** Mock host integrates issued physics commands, including impulses at the ball's configured mass. */
export function boot(halfSeconds = 60, tieBreak = false, start = true) {
  const host = createMockHost({ assets: ['env.arena', 'char.hero', 'char.guide'] });
  let state: GameStateProps;
  const scores = [0, 0, 0];
  let humanTeam = 0;
  let pawn = 0;
  const guest = createGuest(host, {
    ...game,
    rules: { ...game.rules, halfSeconds, tieBreak, kickoffSeconds: 0.1 },
    systems: [
      ...game.systems!,
      () => {
        state = { ...gameState()!.props };
        scores[1] = teamScore(1);
        scores[2] = teamScore(2);
        humanTeam = teamOf(0);
        const controller = playerControllerOf(0);
        pawn = controller ? pawnOf(controller) : 0;
      },
    ],
  });
  guest.init(createGameConfig());
  const input = createInputState();
  const bodies: Body[] = [];
  const commands: Command[] = [];
  const buffer = new Float32Array(128 * BODY_STRIDE);
  let frame = 0;
  let hud = '';
  function apply(command: Command) {
    commands.push(command);
    if (command.tag === 'add-body') {
      const c = command.val;
      bodies.push({
        body: c.body,
        entity: c.entity,
        ...c.position,
        vx: 0,
        vy: 0,
        vz: 0,
        character: c.kind === 'character',
        dynamic: c.kind === 'dynamic',
      });
    } else if (command.tag === 'move-character') {
      const b = bodies.find((b) => b.body === command.val.body);
      if (b) {
        b.vx = command.val.desiredVelocity.x;
        b.vz = command.val.desiredVelocity.z;
      }
    } else if (command.tag === 'set-body-transform') {
      const b = bodies.find((b) => b.body === command.val.body);
      if (b) Object.assign(b, command.val.position);
    } else if (command.tag === 'set-body-velocity') {
      const b = bodies.find((b) => b.body === command.val.body);
      if (b && command.val.linear) {
        b.vx = command.val.linear.x;
        b.vy = command.val.linear.y;
        b.vz = command.val.linear.z;
      }
    } else if (command.tag === 'apply-impulse') {
      const b = bodies.find((b) => b.body === command.val.body);
      if (b) {
        b.vx += command.val.impulse.x / 0.45;
        b.vy += command.val.impulse.y / 0.45;
        b.vz += command.val.impulse.z / 0.45;
      }
    }
  }
  function step(count = 1, begin = false) {
    for (let n = 0; n < count; n++) {
      bodies.sort((a, b) => a.body - b.body);
      bodies.forEach((b, i) => {
        b.x += b.vx / 60;
        b.z += b.vz / 60;
        if (b.dynamic) {
          b.vy -= 9.81 / 60;
          b.y = Math.max(4.25, b.y + b.vy / 60);
          if (b.y === 4.25) b.vy = 0;
        }
        const k = i * BODY_STRIDE;
        buffer[k] = b.body;
        buffer[k + 1] = b.x;
        buffer[k + 2] = b.y;
        buffer[k + 3] = b.z;
        buffer[k + 7] = 1;
        buffer[k + 8] = b.vx;
        buffer[k + 9] = b.vy;
        buffer[k + 10] = b.vz;
        buffer[k + 14] = 1;
      });
      const output = guest.tick(
        createFrameInput({
          frame,
          dt: 1 / 60,
          elapsed: frame / 60,
          input,
          bodies: buffer.subarray(0, bodies.length * BODY_STRIDE),
          events: begin && n === 0 ? [{ tag: 'start', val: { reason: 'playtest' } }] : [],
        }),
      );
      for (const c of output.commands) apply(c);
      if (output.hud !== undefined) hud = output.hud;
      endFrame(input);
      frame++;
    }
  }
  function tap(key: string) {
    press(input, key);
    step();
    release(input, key);
    step();
  }
  function place(entity: number, x: number, z: number, y?: number) {
    const b = bodies.find((b) => b.entity === entity)!;
    b.x = x;
    b.z = z;
    if (y !== undefined) b.y = y;
    b.vx = b.vy = b.vz = 0;
  }
  step(1, start);
  if (start) step(10);
  return {
    state: () => state,
    scores,
    team: () => humanTeam,
    pawn: () => pawn,
    guest,
    host,
    input,
    bodies,
    commands,
    step,
    tap,
    place,
    hud: () => JSON.parse(hud) as { text: Record<string, string>; message: string },
  };
}
