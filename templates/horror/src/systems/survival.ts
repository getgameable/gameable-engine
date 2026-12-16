import {
  actors,
  isDoorOpen,
  lockDoor,
  staminaOf,
  Transform,
  unlockDoor,
  reportNoise,
  type GameContext,
  type SpotLightCmd,
  type HingedDoorProps,
  type ActorHandle,
} from 'gameable';
import { survival } from '../state';
const noise = { x: 0, y: 0, z: 0 };
/** First-person movement without combat, stamina sprint and flashlight battery. */
export function survive(ctx: GameContext): void {
  const owner = actors.named('survivor');
  if (!owner || !ctx.player) return;
  const stamina = staminaOf(owner);
  const live = ctx.started && !survival.outcome;
  const move = ctx.input.axis2('A', 'D', 'S', 'W');
  stamina.requested = !!live && ctx.input.action('sprint').down && (move.x !== 0 || move.y !== 0);
  survival.sprinting = stamina.requested && !stamina.exhausted && stamina.value > 0;
  const speed = !live
    ? 0
    : survival.sprinting
      ? Number(ctx.rules.sprintSpeed)
      : Number(ctx.rules.walkSpeed);
  const sin = Math.sin(ctx.camera.look.yaw),
    cos = Math.cos(ctx.camera.look.yaw);
  ctx.physics.moveCharacter(
    ctx.player,
    (move.x * cos - move.y * sin) * speed,
    0,
    (-move.x * sin - move.y * cos) * speed,
  );
  if (live && ctx.input.action('flashlight').pressed) survival.light = !survival.light;
  if (live && survival.light)
    survival.battery = Math.max(0, survival.battery - Number(ctx.rules.batteryDrain) * ctx.dt);
  if (survival.battery <= 0) survival.light = false;
  const light = actors.named('flashlight') as ActorHandle<SpotLightCmd> | null;
  if (light) light.props.enabled = survival.light && survival.battery > 0;
  if (survival.sprinting) {
    noise.x = Transform.x[ctx.player];
    noise.y = Transform.y[ctx.player];
    noise.z = Transform.z[ctx.player];
    reportNoise(ctx, noise, 1, ctx.player);
  }
  const exit = actors.named('exit') as ActorHandle<HingedDoorProps> | null;
  if (exit) {
    if (survival.items >= 3) unlockDoor(exit);
    else lockDoor(exit, 'three-keys');
    if (
      live &&
      isDoorOpen(exit) &&
      Transform.z[ctx.player] < -11.5 &&
      Math.abs(Transform.x[ctx.player]) < 1
    )
      survival.outcome = 'ESCAPED';
  }
}
