import { actors, endPhase, physics, setYaw, yawToward, Velocity, type GameContext } from 'gameable';
import { golf, holes, roster, random } from './state';
import { skills, surfaces } from './content';
import { captureCup, placeBall } from './course';

/** Stable distance priority; everyone gets their first tee shot in seat order. */
export function nextTurn(): number {
  for (let i = 0; i < 4; i++) if (!roster[i].done && !roster[i].played) return i;
  let next = -1;
  let farthest = -1;
  const cup = holes[golf.hole].cup;
  for (let i = 0; i < 4; i++) {
    if (roster[i].done) continue;
    const p = roster[i].ball!.position;
    const d = (p.x - cup[0]) ** 2 + (p.z - cup[2]) ** 2;
    if (d > farthest) {
      farthest = d;
      next = i;
    }
  }
  return next;
}
export function beginTurn(ctx: GameContext): void {
  const next = nextTurn();
  if (next < 0) {
    endPhase(ctx);
    return;
  }
  golf.turn = next;
  golf.think = 0;
  golf.charging = false;
  golf.power = 0;
  golf.yaw = yawToward(roster[next].ball!.entity, actors.named('cup')!.entity);
  golf.dirty = true;
}

/** One newton-second per unit of speed because balls weigh one kilogram. */
export function shoot(ctx: GameContext, yaw: number, power: number): void {
  if (golf.phase !== 'play' || golf.rolling || !ctx.started) return;
  const row = roster[golf.turn];
  if (row.done) return;
  const p = row.ball!.position;
  row.restX = p.x;
  row.restY = p.y;
  row.restZ = p.z;
  row.strokes++;
  row.played = true;
  const speed = Math.max(0.05, Math.min(1, power)) * 10;
  setYaw(row.golfer, yaw);
  physics.applyImpulse(row.ball!.entity, Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
  golf.rolling = true;
  golf.resting = 0;
  golf.shotAge = 0;
  golf.charging = false;
  golf.dirty = true;
}

export function finishShot(ctx: GameContext, sunk: boolean): void {
  const row = roster[golf.turn];
  golf.rolling = false;
  const p = row.ball!.position;
  if (sunk || row.strokes >= holes[golf.hole].par + 3) {
    row.done = true;
    row.scores[golf.hole] = row.strokes;
    row.total += row.strokes;
    row.relative += row.strokes - holes[golf.hole].par;
    if (row.stats) row.stats.props.score = -row.total;
    placeBall(golf.turn, holes[golf.hole].tee[0] - 6, 4, -8 - golf.turn);
    physics.setEnabled(row.ball!.entity, false);
  } else {
    row.restX = p.x;
    row.restY = p.y;
    row.restZ = p.z;
    physics.setVelocity(row.ball!.entity, 0, 0, 0, 0, 0, 0);
  }
  beginTurn(ctx);
}
export function outOfBounds(ctx: GameContext, entity: number): void {
  const row = roster[golf.turn];
  if (!golf.rolling || row.ball?.entity !== entity) return;
  row.strokes = Math.min(row.strokes + 1, holes[golf.hole].par + 3);
  placeBall(golf.turn, row.restX, row.restY, row.restZ);
  finishShot(ctx, false);
}

/** Read the surface volume geometry, rather than inventing a second collision solver. */
export function dragAt(x: number, y: number, z: number): number {
  const volume = actors.named('surface')!;
  const p = volume.position;
  const surface =
    Math.abs(x - p.x) <= 5 && Math.abs(y - p.y) <= 1 && Math.abs(z - p.z) <= 2
      ? holes[golf.hole].surface
      : 'grass';
  return surfaces.get(surface)!.drag;
}

export function rollingStep(ctx: GameContext): void {
  const row = roster[golf.turn];
  const e = row.ball!.entity;
  const p = row.ball!.position;
  golf.shotAge += ctx.dt;
  if (p.y < 2.5 || Math.abs(p.x - holes[golf.hole].tee[0]) > 7 || Math.abs(p.z) > 13) {
    outOfBounds(ctx, e);
    return;
  }
  if (captureCup(ctx)) return;
  const vx = Velocity.x[e],
    vy = Velocity.y[e],
    vz = Velocity.z[e];
  const speed = Math.hypot(vx, vy, vz);
  golf.resting = speed < 0.12 ? golf.resting + ctx.dt : 0;
  if (golf.shotAge > 0.15 && golf.resting >= 0.35) {
    finishShot(ctx, false);
    return;
  }
  // Drag only on the green, not during JumpPad flight. Jolt still owns gravity and contacts.
  if (Math.abs(p.y - 3.43) < 0.08 && Math.abs(vy) < 0.3) {
    const horizontal = Math.hypot(vx, vz);
    const factor =
      horizontal > 0 ? Math.max(0, 1 - (dragAt(p.x, p.y, p.z) * ctx.dt) / horizontal) : 0;
    physics.setVelocity(
      e,
      vx * factor,
      vy,
      vz * factor,
      Velocity.ax[e] * factor,
      Velocity.ay[e] * factor,
      Velocity.az[e] * factor,
    );
  }
}

const skillIds = ['fern', 'pebble', 'reed'];
const aimTarget = { x: 0, z: 0 };
export function aimingStep(ctx: GameContext): void {
  if (golf.turn > 0) {
    golf.think += ctx.dt;
    if (golf.think < 0.8) return;
    const p = roster[golf.turn].ball!.position;
    const hole = holes[golf.hole];
    const target = p.z < 0 && golf.hole >= 3 ? hole.waypoint : hole.cup;
    const dx = target[0] - p.x,
      dz = target[2] - p.z;
    const skill = skills.get(skillIds[golf.turn - 1])!;
    const error = (random() * 2 - 1) * skill.error;
    const speed = Math.sqrt(2 * 1.4 * Math.hypot(dx, dz));
    aimTarget.x = target[0];
    aimTarget.z = target[2];
    shoot(
      ctx,
      yawToward(roster[golf.turn].ball!.entity, aimTarget) + error,
      (speed / 10) * skill.power,
    );
    return;
  }
  golf.yaw += ((ctx.input.isDown('D') ? 1 : 0) - (ctx.input.isDown('A') ? 1 : 0)) * ctx.dt;
  golf.yaw += ctx.input.mouse.dx * 0.003;
  const held = ctx.input.isDown('Space') || ctx.input.mouseDown(1);
  if (held) {
    if (!golf.charging) {
      golf.charging = true;
      golf.meterTime = 0;
    }
    golf.meterTime += ctx.dt;
    golf.power = 1 - Math.abs(1 - (golf.meterTime % 2));
  } else if (golf.charging) shoot(ctx, golf.yaw, golf.power);
}
