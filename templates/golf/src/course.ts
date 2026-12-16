import {
  actors,
  spawnActor,
  TargetPoint,
  TriggerSphere,
  TriggerBox,
  MeshActor,
  destroyActor,
  onTrigger,
  physics,
  setYaw,
  markMoved,
  Transform,
  Velocity,
  type GameContext,
  type ActorOther,
} from 'gameable';
import { holes, golf, roster } from './state';
import { GolfBounds } from './actors';
import { finishShot } from './shots';
import { surfaces } from './content';

/** Each original lane has a tee marker, cup sensor, surface region and a kill volume. */
export function buildCourse(ctx: GameContext): void {
  for (const name of courseNames) {
    const old = actors.named(name);
    if (old) destroyActor(ctx, old);
  }
  {
    const i = golf.hole;
    const hole = holes[i];
    const x = hole.tee[0];
    spawnActor(ctx, TargetPoint, { name: 'tee', position: { x, y: hole.tee[1], z: hole.tee[2] } });
    spawnActor(ctx, TriggerSphere, {
      name: 'cup',
      position: { x: hole.cup[0], y: hole.cup[1], z: hole.cup[2] },
      props: { radius: 0.42 },
    });

    spawnActor(ctx, TriggerBox, {
      name: 'surface',
      position: { x, y: 3.5, z: 0 },
      props: { halfExtents: [5, 1, 2] },
    });
    spawnActor(ctx, MeshActor, {
      name: 'green',
      position: { x, y: 3, z: 0 },
      props: {
        collision: 'block',
        halfExtents: [5, 0.25, 10],
        scale: [10, 0.5, 20],
        tint: [36 / 255, 37 / 255, 43 / 255],
      },
    });
    const tint = surfaces.get(hole.surface)!.tint;
    spawnActor(ctx, MeshActor, {
      name: 'surfaceLook',
      position: { x, y: 3.265, z: 0 },
      props: { scale: [10, 0.02, 4], tint: [tint[0], tint[1], tint[2]] },
    });
    spawnActor(ctx, MeshActor, {
      name: 'flag',
      position: { x: hole.cup[0], y: 4, z: hole.cup[2] },
      props: { scale: [0.06, 1.4, 0.06], tint: [116 / 255, 236 / 255, 198 / 255] },
    });
    const aim = spawnActor(ctx, MeshActor, {
      name: 'aim',
      position: { x, y: 3.46, z: -5.5 },
      props: { scale: [0.035, 0.025, 3], tint: [116 / 255, 236 / 255, 198 / 255] },
    });
    golf.aimEntity = aim.entity;
    spawnActor(ctx, GolfBounds, {
      name: 'out',
      position: { x, y: 1.5, z: 0 },
      props: { halfExtents: [7, 1, 13] },
    });
  }
}
function cupEntered(other: ActorOther, ctx: GameContext): void {
  const e = typeof other === 'number' ? other : other.entity;
  if (roster[golf.turn].ball?.entity === e && golf.rolling) captureCup(ctx);
}
/** Retry a fast entry while still in the sensor: slow balls drop, fast balls roll across. */
export function captureCup(ctx: GameContext): boolean {
  const ball = roster[golf.turn].ball!;
  const cup = actors.named('cup')!;
  const dx = ball.position.x - cup.position.x;
  const dy = ball.position.y - cup.position.y;
  const dz = ball.position.z - cup.position.z;
  if (dx * dx + dy * dy + dz * dz > 0.42 * 0.42) return false;
  const e = ball.entity;
  if (Math.hypot(Velocity.x[e], Velocity.y[e], Velocity.z[e]) > 2.5) return false;
  finishShot(ctx, true);
  return true;
}
/** Synchronise ECS and the host body without retaining pooled coordinates. */
export function placeBall(seat: number, x: number, y: number, z: number): void {
  const e = roster[seat].ball!.entity;
  Transform.x[e] = x;
  Transform.y[e] = y;
  Transform.z[e] = z;
  Velocity.x[e] = Velocity.y[e] = Velocity.z[e] = 0;
  physics.teleport(e, x, y, z);
  physics.setVelocity(e, 0, 0, 0, 0, 0, 0);
}

const courseNames = ['tee', 'cup', 'surface', 'green', 'surfaceLook', 'flag', 'out', 'aim'];
export function bindCourse(ctx: GameContext): void {
  onTrigger(ctx, 'cup', { enter: cupEntered });
}

/** Update the course's existing aim marker, with no new entities or temporary vectors. */
export function aimLine(): void {
  const e = golf.aimEntity;
  if (!e) return;
  const p = roster[golf.turn].ball!.position;
  Transform.x[e] = p.x + Math.sin(golf.yaw) * 1.5;
  Transform.z[e] = p.z + Math.cos(golf.yaw) * 1.5;
  Transform.y[e] = golf.phase === 'play' && !golf.rolling ? 3.46 : -30;
  setYaw(e, golf.yaw);
  markMoved(e);
}
