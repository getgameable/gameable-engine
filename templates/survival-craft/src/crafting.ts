import { addItem, applyEffect, countItem, removeItem, Transform, type GameContext } from 'gameable';
import { recipes } from './content';
import { burning, camp, distance } from './state';
export function affordable(id: string): boolean {
  const c = camp(),
    r = recipes.get(id)!;
  return (
    countItem(c, 'wood') >= r.wood &&
    countItem(c, 'stone') >= r.stone &&
    countItem(c, 'berry') >= r.berry
  );
}
export function craft(ctx: GameContext, id: string): boolean {
  const c = camp(),
    r = recipes.get(id)!;
  if (!ctx.started || c.state.won || c.state.downed || !affordable(id)) return false;
  if (
    r.station &&
    (!burning() || distance(Transform.x[ctx.player], Transform.z[ctx.player]) > 16)
  ) {
    c.state.notice = 'Needs a burning campfire nearby.';
    return false;
  }
  // Outputs have a dedicated stack; the bag has more slots than the full catalog.
  if (
    (id === 'tool' && countItem(c, 'tool')) ||
    countItem(c, r.output) >= (id === 'wall' ? 16 : id === 'campfire' ? 8 : 999)
  )
    return false;
  removeItem(c, 'wood', r.wood);
  removeItem(c, 'stone', r.stone);
  removeItem(c, 'berry', r.berry);
  addItem(c, r.output);
  c.state.revision = Number(c.state.revision) + 1;
  return true;
}
export function eat(): boolean {
  const c = camp();
  if (c.state.downed || c.state.won || !removeItem(c, 'meal')) return false;
  applyEffect(c, 'eat');
  c.state.revision = Number(c.state.revision) + 1;
  return true;
}
export function refuel(ctx: GameContext): boolean {
  const c = camp();
  if (
    !ctx.started ||
    c.state.downed ||
    c.state.won ||
    !c.state.fire ||
    distance(Transform.x[ctx.player], Transform.z[ctx.player]) > 16 ||
    !removeItem(c, 'wood')
  )
    return false;
  c.state.fuel = Math.min(180, Number(c.state.fuel) + 20);
  c.state.revision = Number(c.state.revision) + 1;
  return true;
}
