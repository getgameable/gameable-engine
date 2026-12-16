/** All possession transitions and ball impulses live here. */
import { Transform, type GameContext } from 'gameable';
import { direction, match, roster, team } from './state';

export function distance(a: number, b: number): number {
  return Math.hypot(Transform.x[a] - Transform.x[b], Transform.z[a] - Transform.z[b]);
}
export function claim(index: number): void {
  match.owner = index;
  match.lastTeam = team(index);
  match.charge = 0;
}
export function resetBall(ctx: GameContext, x = 0, z = 0): void {
  match.owner = -1;
  match.charge = 0;
  match.wasCharging = false;
  match.loose = 0.4;
  ctx.physics.teleport(match.ball, x, 4.3, z);
  ctx.physics.setVelocity(match.ball, 0, 0, 0);
}
export function kick(ctx: GameContext, index: number, x: number, z: number, power: number): void {
  if (match.owner !== index) return;
  const length = Math.hypot(x, z) || 1;
  const ball = match.ball;
  match.lastTeam = team(index);
  match.owner = -1;
  match.loose = 0.35;
  ctx.physics.setVelocity(ball, 0, 0, 0);
  ctx.physics.applyImpulse(
    ball,
    (x / length) * power,
    power * 0.045,
    (z / length) * power,
    Transform.x[ball],
    Transform.y[ball],
    Transform.z[ball],
  );
}
export function pass(ctx: GameContext, index: number, aimX: number, aimZ: number): void {
  if (match.owner !== index) return;
  const from = roster[index];
  let best = -1;
  let score = -Infinity;
  const aimLength = Math.hypot(aimX, aimZ) || 1;
  for (let i = 0; i < 6; i++) {
    if (i === index || team(i) !== team(index)) continue;
    const dx = Transform.x[roster[i]] - Transform.x[from];
    const dz = Transform.z[roster[i]] - Transform.z[from];
    const length = Math.hypot(dx, dz) || 1;
    const dot = (dx * aimX + dz * aimZ) / (length * aimLength);
    if (dot > score) {
      score = dot;
      best = i;
    }
  }
  if (best < 0) return;
  match.lastPass = best;
  kick(
    ctx,
    index,
    Transform.x[roster[best]] - Transform.x[from],
    Transform.z[roster[best]] - Transform.z[from],
    3.6,
  );
}
export function shoot(ctx: GameContext, index: number, charge: number): void {
  if (match.owner !== index) return;
  match.lastShot = 3 + Math.min(1, Math.max(0, charge)) * 7;
  kick(
    ctx,
    index,
    direction(index) * 10 - Transform.x[roster[index]],
    -Transform.z[roster[index]],
    match.lastShot,
  );
  match.charge = 0;
}
export function tackle(index: number): void {
  if (match.cooldown[index] > 0) return;
  match.cooldown[index] = 1;
  if (
    match.owner >= 0 &&
    team(index) !== team(match.owner) &&
    distance(roster[index], roster[match.owner]) < 1.8
  )
    claim(index);
}
export function possession(ctx: GameContext): void {
  for (let i = 0; i < 6; i++) match.cooldown[i] = Math.max(0, match.cooldown[i] - ctx.dt);
  match.loose = Math.max(0, match.loose - ctx.dt);
  if (match.owner >= 0) {
    const i = match.owner;
    const e = roster[i];
    const dx = Transform.x[e] + direction(i) * 0.65 - Transform.x[match.ball];
    const dz = Transform.z[e] - Transform.z[match.ball];
    if (Math.hypot(dx, dz) > 3) {
      match.owner = -1;
      return;
    }
    ctx.physics.setVelocity(match.ball, 0, 0, 0);
    ctx.physics.applyImpulse(
      match.ball,
      dx * 5,
      0,
      dz * 5,
      Transform.x[match.ball],
      Transform.y[match.ball],
      Transform.z[match.ball],
    );
  } else if (match.loose === 0 && Transform.y[match.ball] < 5.2) {
    let nearest = -1;
    let range = 1.1;
    for (let i = 0; i < 6; i++) {
      const d = distance(roster[i], match.ball);
      if (d < range) {
        range = d;
        nearest = i;
      }
    }
    if (nearest >= 0) claim(nearest);
  }
}
