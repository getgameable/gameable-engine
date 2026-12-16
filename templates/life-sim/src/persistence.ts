/** Apply durable game data using the same public SDK operations as a new week. */
import {
  actors,
  addItem,
  addTag,
  countItem,
  destroyActor,
  endMatch,
  endPhase,
  getAttribute,
  removeItem,
  setAttributeBase,
  spawnActor,
  Transform,
  type GameContext,
} from 'gameable';
import { Place } from './actors/Place';
import cast from './cast.json';
import { life, resident } from './state';
import { parseSave, SAVE_VERSION, type LifeSave } from './save';
let pending: LifeSave | null = null;
export function resetPersistence(ctx: GameContext): void {
  pending = null;
  try {
    const options: unknown = JSON.parse(ctx.config.options || '{}');
    if (typeof options === 'object' && options !== null && 'lifeSave' in options) {
      const record = parseSave(options.lifeSave);
      if (
        record &&
        record.days === Number(ctx.rules.days ?? 7) &&
        record.actionsPerMoment === Number(ctx.rules.actionsPerMoment ?? 2)
      )
        pending = record;
    }
  } catch {
    // Invalid browser data leaves the normally loaded level intact.
  }
}
export function buildSave(ctx: GameContext): LifeSave {
  const actor = resident();
  return {
    saveVersion: SAVE_VERSION,
    days: Number(ctx.rules.days ?? 7),
    actionsPerMoment: Number(ctx.rules.actionsPerMoment ?? 2),
    life: { ...life(), lastLines: [...life().lastLines], closeness: [...life().closeness] },
    needs: {
      mood: getAttribute(actor, 'mood'),
      energy: getAttribute(actor, 'energy'),
      hunger: getAttribute(actor, 'hunger'),
    },
    coins: countItem(actor, 'coin'),
    rng: ctx.rng.save(),
    hero: { x: Transform.x[ctx.player], y: Transform.y[ctx.player], z: Transform.z[ctx.player] },
    neighbours: cast.neighbours.map((who) => ({
      id: who.id,
      position: { ...actors.named(who.id)!.position },
    })),
    places: actors.ofClass(Place).map((place) => ({
      name: place.name,
      position: { ...place.position },
      props: { ...place.props },
    })),
  };
}
export function applyPendingSave(ctx: GameContext): void {
  if (!pending || !ctx.started || life().day === 0) return;
  const record = pending;
  pending = null; // A restart must never apply the old visit again.
  const moment = (record.life.day - 1) * 3 + record.life.moment;
  for (let i = 0; i < moment; i++) endPhase(ctx);
  if (record.life.ended) endMatch(ctx);
  Object.assign(life(), record.life, { revision: life().revision + 1 });
  const actor = resident();
  setAttributeBase(actor, 'mood', record.needs.mood);
  setAttributeBase(actor, 'energy', record.needs.energy);
  setAttributeBase(actor, 'hunger', record.needs.hunger);
  removeItem(actor, 'coin', countItem(actor, 'coin'));
  if (record.coins) addItem(actor, 'coin', record.coins);
  if (record.needs.energy <= 20) addTag(actor, 'state.tired');
  if (record.life.seatedAt) addTag(actor, 'state.seated');
  // Normal actor spawning produces host mesh/body commands in production too.
  const existing = [...actors.ofClass(Place)];
  for (const place of existing) destroyActor(ctx, place);
  for (const place of record.places) spawnActor(ctx, Place, place);
  for (const who of record.neighbours) actors.named(who.id)!.setPosition(ctx, who.position);
  const p = record.hero;
  Transform.x[ctx.player] = p.x;
  Transform.y[ctx.player] = p.y;
  Transform.z[ctx.player] = p.z;
  ctx.physics.teleport(ctx.player, p.x, p.y, p.z);
  ctx.rng.load(record.rng);
}
