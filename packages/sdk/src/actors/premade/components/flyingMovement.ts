import type { GameContext } from '../../../defineGame';
import type { Vec3 } from '../../../types';
import type { ActorComponent } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { controllerOf, inputFor, seatOf } from '../../framework/possession';
import type { ActorHandle } from '../../types';

interface MovementState {
  velocity: Vec3;
  wish: Vec3;
  maxSpeed: number;
}
const ZERO: Readonly<Vec3> = Object.freeze({ x: 0, y: 0, z: 0 });
const position = { x: 0, y: 0, z: 0 };

/**
 * Read the component's saved velocity, or zero before initialization.
 *
 * @param actor
 * @example const velocity = pawnVelocity(pawn);
 */
export function pawnVelocity(actor: ActorHandle): Readonly<Vec3> {
  return (actor.state.floatingMovement as MovementState | undefined)?.velocity ?? ZERO;
}

/**
 * Set an AI's world-space movement wish; magnitudes above one are clamped.
 *
 * @param actor
 * @param x
 * @param y
 * @param z
 * @example setMovementWish(pawn, 1, 0, 0);
 */
export function setMovementWish(actor: ActorHandle, x: number, y: number, z: number): void {
  const state = actor.state.floatingMovement as MovementState | undefined;
  if (!state) return;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z))
    throw new Error('Movement wish must be finite');
  const scale = 1 / Math.max(1, Math.hypot(x, y, z));
  state.wish.x = x * scale;
  state.wish.y = y * scale;
  state.wish.z = z * scale;
}

/**
 * Fly a pawn with acceleration, braking and player-relative movement.
 *
 * @param opts
 * @param opts.maxSpeed
 * @param opts.acceleration
 * @param opts.deceleration
 * @example const movement = flyingMovement({ maxSpeed: 12 });
 */
export function flyingMovement(
  opts: { maxSpeed?: number; acceleration?: number; deceleration?: number } = {},
): ActorComponent {
  const maxSpeed = opts.maxSpeed ?? 12;
  const acceleration = opts.acceleration ?? 40;
  const deceleration = opts.deceleration ?? 60;
  if (![maxSpeed, acceleration, deceleration].every((v) => Number.isFinite(v) && v >= 0))
    throw new Error('Invalid floating movement options');
  return {
    kind: 'scene',
    create(self) {
      self.state.floatingMovement = {
        velocity: { x: 0, y: 0, z: 0 },
        wish: { x: 0, y: 0, z: 0 },
        maxSpeed,
      } satisfies MovementState;
    },
    step(self, ctx) {
      stepMovement(self, ctx, maxSpeed, acceleration, deceleration);
    },
  };
}

/**
 * Advance saved velocity and root transform without allocating scratch data.
 *
 * @param self
 * @param ctx
 * @param maxSpeed
 * @param acceleration
 * @param deceleration
 */
function stepMovement(
  self: ActorHandle,
  ctx: GameContext,
  maxSpeed: number,
  acceleration: number,
  deceleration: number,
): void {
  const state = self.state.floatingMovement as MovementState;
  const propSpeed = (self.props as { maxSpeed?: number }).maxSpeed;
  const speed = Math.max(0, propSpeed ?? maxSpeed);
  state.maxSpeed = speed;
  const controller = controllerOf(self);
  if (!controller) {
    state.wish.x = 0;
    state.wish.y = 0;
    state.wish.z = 0;
    state.velocity.x = 0;
    state.velocity.y = 0;
    state.velocity.z = 0;
    return;
  }
  const input = inputFor(ctx, self);
  let x = state.wish.x,
    y = state.wish.y,
    z = state.wish.z;
  if (input) {
    const axis = input.axis2('A', 'D', 'S', 'W', 'none');
    const stick = input.touch.stick('left');
    const horizontalX = axis.x + stick.x;
    const horizontalY = axis.y + stick.y;
    const horizontalScale = 1 / Math.max(1, Math.hypot(horizontalX, horizontalY));
    const yaw =
      ctx.net.role === 'solo'
        ? ctx.camera.look.yaw
        : (ctx.players.get(seatOf(controller))?.camera.look.yaw ?? 0);
    x = (horizontalX * Math.cos(yaw) + horizontalY * Math.sin(yaw)) * horizontalScale;
    z = (horizontalY * Math.cos(yaw) - horizontalX * Math.sin(yaw)) * horizontalScale;
    y = Number(input.isDown('Space')) - Number(input.isDown('Control'));
  }
  const length = Math.hypot(x, y, z);
  const scale = speed / Math.max(1, length);
  const v = state.velocity;
  const dx = x * scale - v.x,
    dy = y * scale - v.y,
    dz = z * scale - v.z;
  const delta = Math.hypot(dx, dy, dz);
  const blend =
    delta === 0 ? 0 : Math.min(1, ((length > 0 ? acceleration : deceleration) * ctx.dt) / delta);
  v.x += dx * blend;
  v.y += dy * blend;
  v.z += dz * blend;
  const clamp = speed / Math.max(speed, Math.hypot(v.x, v.y, v.z), Number.EPSILON);
  v.x *= clamp;
  v.y *= clamp;
  v.z *= clamp;
  if (v.x === 0 && v.y === 0 && v.z === 0) return;
  const p = self.position;
  position.x = p.x + v.x * ctx.dt;
  position.y = p.y + v.y * ctx.dt;
  position.z = p.z + v.z * ctx.dt;
  self.setPosition(ctx, position);
}

describeComponent({
  name: 'flyingMovement',
  description: 'Accelerated flying movement from possession input or a world-space AI wish.',

  options: {
    maxSpeed: {
      description: 'Maximum flying speed.',
      type: 'number',
      min: 0,
      unit: 'metres/second',
    },
    acceleration: {
      description: 'Acceleration toward the desired velocity.',
      type: 'number',
      min: 0,
      unit: 'metres/second²',
    },
    deceleration: {
      description: 'Braking acceleration without a wish.',
      type: 'number',
      min: 0,
      unit: 'metres/second²',
    },
  },
});
