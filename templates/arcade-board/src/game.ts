/** Guest composition. Layout, content and maze rules each have one editing surface. */
import {
  CameraActor,
  BlockingVolume,
  activateCamera,
  setViewTarget,
  defineGame,
  spawnActor,
  setYaw,
  playerControllerOf,
  playerStateOf,
  possess,
  type ActorHandle,
  type GameContext,
} from 'gameable';
import cast from './cast.json';
import { Mode, Walker } from './actors';
import { createRun, grid, homes, restart, stepRun, type Run } from './rules';
import { model, publish } from './hud';

export let run: Run;
export let mode: ActorHandle;
export let hero: ActorHandle;
export let view: ActorHandle<{ fov: number; activateOnStart: boolean }>;
export const chasers: ActorHandle[] = [];
const point = { x: 0, y: 0.9, z: 0 };
const wallProps = { halfExtents: [0.5, 0.6, 0.5] as [number, number, number] };
const wallSpawn = { position: point, props: wallProps };
const KEYS = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];
const WASD = ['W', 'D', 'S', 'A'];
function place(ctx: GameContext, actor: ActorHandle, cell: number): void {
  point.x = (cell % grid.width) + 0.5;
  point.y = 0.9;
  point.z = Math.floor(cell / grid.width) + 0.5;
  actor.setPosition(ctx, point);
}
function retry(): void {
  if (run.phase === 'over') (mode.props as { restartAfter: number }).restartAfter = 0.001;
  restart(run, chasers);
}
function inputSystem(ctx: GameContext): void {
  for (let i = 0; i < ctx.events.length; i++) {
    const event = ctx.events[i];
    if (event.tag !== 'conversation-event' || event.val.kind !== 'status') continue;
    const line = event.val.text;
    if (line.startsWith('high:')) {
      const high = Number(line.slice(5));
      if (Number.isSafeInteger(high) && high >= 0) run.high = Math.max(run.high, high);
    }
    if (line === 'retry' && run.phase === 'over') retry();
  }
  if (run.phase === 'ready' && ctx.started) retry();
  if (run.phase === 'over' && ctx.input.pressed('Enter')) retry();
  for (let d = 0; d < 4; d++)
    if (ctx.input.pressed(KEYS[d]) || ctx.input.pressed(WASD[d])) run.buffered = d;
  const stick = ctx.input.touch.stick('left');
  if (Math.abs(stick.x) > 0.5) run.buffered = stick.x > 0 ? 1 : 3;
  else if (Math.abs(stick.y) > 0.5) run.buffered = stick.y > 0 ? 0 : 2;
  const stats = playerStateOf(0);
  const controller = playerControllerOf(0);
  if (controller && ctx.player !== hero.entity) {
    possess(ctx, controller, hero.entity);
    setViewTarget(ctx, 0, view);
  }
  stepRun(ctx, run, chasers);
  mode.state.phase = run.phase;
  mode.state.wave = run.wave;
  if (stats) {
    (stats.props as { score: number }).score = run.score;
    stats.state.lives = run.lives;
    stats.state.highScore = run.high;
  }
  place(ctx, hero, run.cell);
  if (run.direction >= 0) setYaw(hero.entity, Math.PI - (run.direction * Math.PI) / 2);
  for (let i = 0; i < 4; i++) place(ctx, chasers[i], run.enemies[i]);
  publish(ctx, run);
}
export default defineGame({
  assets: cast.heroes.map((h) => `char.hero.${h.id}`),
  world: { gravity: 0, maxEntities: 512 },
  limits: { spawnsPerStep: 128 },
  init(ctx) {
    ctx.input.touch.stick('left');
    run = createRun();
    mode = spawnActor(ctx, Mode, { position: point });
    mode.state.run = run;
    mode.state.phase = 'ready';
    hero = spawnActor(ctx, Walker, {
      position: point,
      props: { character: `char.hero.${cast.heroes[0].id}` },
    });
    chasers.length = 0;
    for (let i = 0; i < 4; i++) {
      chasers.push(
        spawnActor(ctx, Walker, {
          position: point,
          props: { character: `char.hero.${cast.heroes[(i + 1) % cast.heroes.length].id}` },
        }),
      );
      place(ctx, chasers[i], homes[i]);
    }
    place(ctx, hero, run.cell);
    for (let z = 0; z < grid.height; z++)
      for (let x = 0; x < grid.width; x++) {
        if (grid.rows[z][x] !== '#') continue;
        point.x = x + 0.5;
        point.y = 0.6;
        point.z = z + 0.5;
        spawnActor(ctx, BlockingVolume, wallSpawn);
      }
    view = spawnActor(ctx, CameraActor, {
      position: { x: grid.width / 2, y: 23, z: grid.height / 2 + 0.01 },
      rotation: { x: -Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 },
      props: { fov: 55 },
    });
    activateCamera(ctx, view);
    model.phase = '';
  },
  systems: [inputSystem],
});
