import {
  actors,
  box,
  defineActor,
  NavigationModifier,
  removeItem,
  spawnActor,
  Transform,
  type GameContext,
} from 'gameable';
import { camp, distance } from './state';
export const Wall = defineActor('CampWall', {
  components: { root: box([0.95, 1, 0.35], { collision: 'BlockAll' }) },
});
const place = { x: 0, y: 1, z: 0 };
const wallSpawn = { name: '', position: place };
const navSpawn = {
  position: place,
  props: {
    halfExtents: [1, 1, 0.5] as [number, number, number],
    areaClass: 'null' as const,
    cost: 1,
  },
};
export function build(ctx: GameContext, kind: 'wall' | 'campfire'): boolean {
  const c = camp();
  if (
    !ctx.started ||
    c.state.downed ||
    c.state.won ||
    distance(Transform.x[ctx.player], Transform.z[ctx.player]) > 64
  )
    return false;
  if (kind === 'campfire') {
    if (c.state.fire || !removeItem(c, 'campfire')) return false;
    c.state.fire = true;
    c.state.fuel = 60;
  } else {
    place.x = Math.round(Transform.x[ctx.player] / 2) * 2;
    place.z = Math.round(Transform.z[ctx.player] / 2) * 2;
    if (distance(place.x, place.z) < 16 || distance(place.x, place.z) > 64) return false;
    wallSpawn.name = `wall:${place.x}:${place.z}`;
    if (actors.named(wallSpawn.name) || !removeItem(c, 'wall')) return false;
    placeWall(ctx, place.x, place.z);
  }
  c.state.revision = Number(c.state.revision) + 1;
  return true;
}

/** Both building and loading use normal actor construction for host physics/nav. */
export function placeWall(ctx: GameContext, x: number, z: number): void {
  place.x = x;
  place.z = z;
  wallSpawn.name = `wall:${x}:${z}`;
  spawnActor(ctx, Wall, wallSpawn);
  spawnActor(ctx, NavigationModifier, navSpawn);
}
