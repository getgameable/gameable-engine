/** SDK top-down rig; no player camera or pointer lock. */
import { createTopDownCamera, type GameContext, type TopDownCamera } from 'gameable';

export let rig: TopDownCamera;

export function initCamera(hero: number): void {
  rig = createTopDownCamera({
    distance: 18,
    minDistance: 8,
    maxDistance: 28,
    bounds: { min: [-12, -12], max: [12, 12] },
  });
  rig.follow(hero);
}

export function updateCamera(ctx: GameContext, hero: number, padPressed: number): void {
  if (ctx.input.pressed('R') || padPressed & (1 << 11)) rig.follow(hero);
  rig.update(ctx, ctx.dt);
}
