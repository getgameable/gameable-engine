/** Guest camera spotlight with battery drain and F-toggle rules. */
import {
  actors,
  getAttribute,
  setAttributeBase,
  spawnActor,
  SpotLight,
  type ActorHandle,
  type GameContext,
} from 'gameable';
export interface FlashlightState {
  on: boolean;
  battery: number;
}
export function spawnFlashlight(ctx: GameContext): void {
  spawnActor(ctx, SpotLight, {
    position: { x: 0, y: 0, z: 0 },
    props: {
      cameraAttached: true,
      color: [242 / 255, 242 / 255, 244 / 255],
      intensity: 35,
      radius: 18,
      angle: 36,
      penumbra: 0.5,
    },
  });
}
export function stepFlashlight(ctx: GameContext, bag: ActorHandle, state: FlashlightState): void {
  if (ctx.input.action('flashlight').pressed) state.on = !state.on;
  if (state.on) setAttributeBase(bag, 'battery', getAttribute(bag, 'battery') - ctx.dt * 2);
  state.battery = getAttribute(bag, 'battery');
  if (state.battery <= 0) state.on = false;
  const light = actors.ofClass(SpotLight)[0];
  if (light) light.props.enabled = state.on;
}
