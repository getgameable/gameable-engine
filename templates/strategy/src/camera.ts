import {
  PlayerController,
  Transform,
  createTopDownCamera,
  setSeat,
  spawnActor,
  worldToScreen,
  type GameContext,
  type TopDownCamera,
} from 'gameable';
import { alive, selected } from './party';

export let rig: TopDownCamera;
let projectionContext: GameContext;
const from = { x: 0, y: 0, z: 0 };
const screen = { x: 0, y: 0, depth: 0, visible: false };

export function initCamera(ctx: GameContext): void {
  rig = createTopDownCamera({ distance: 30, bounds: { min: [-12, -10], max: [12, 10] } });
  const human = spawnActor(ctx, PlayerController, { position: { x: 0, y: 0, z: 0 } });
  setSeat(human, 0);
  human.state.selection = selected.entities;
  human.state.camera = rig.state;
}

export function updateCamera(ctx: GameContext): void {
  projectionContext = ctx;
  rig.update(ctx, ctx.dt);
}

export function project(entity: number, out: { x: number; y: number; visible: boolean }): boolean {
  if (!alive(entity)) return false;
  from.x = Transform.x[entity];
  from.y = 0;
  from.z = Transform.z[entity];
  const ok = worldToScreen(projectionContext, from, screen);
  out.x = screen.x;
  out.y = screen.y;
  out.visible = screen.visible;
  return ok;
}
