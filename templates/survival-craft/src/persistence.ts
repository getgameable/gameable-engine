/** Build/apply portable game data using public gameplay APIs. */
import {
  actors,
  addItem,
  countItem,
  destroyActor,
  endPhase,
  endRound,
  getAttribute,
  physics,
  setAttributeBase,
  spawnActor,
  spawnerWaves,
  Spawner,
  Transform,
  type GameContext,
} from 'gameable';
import { Creature } from './actors/Creature';
import { Resource } from './actors/Resource';
import { Wall, placeWall } from './building';
import { itemIds, items, waves } from './content';
import { camp, named } from './state';
import { parseSave, type CampSave } from './save';
const stats = ['health', 'hunger', 'warmth'] as const;
const phaseNames = ['day', 'dusk', 'night'] as const;
let pending: CampSave | null = null;
let applied = false;
let partialNight = false;
export function resetPersistence(): void {
  pending = null;
  applied = false;
  partialNight = false;
}
/** Called before GameMode starts, including when load and Play share a frame. */
export function receiveSave(ctx: GameContext): void {
  if (applied) return;
  for (let i = 0; i < ctx.events.length; i++) {
    const event = ctx.events[i];
    if (event.tag !== 'ui' || event.val.id !== 'survival-craft:load') continue;
    const saved = parseSave(event.val.value);
    if (!saved || saved.night > Number(ctx.rules.nights)) continue;
    let slots = 0;
    for (let j = 0; j < itemIds.length; j++)
      slots += Math.ceil(saved.items[j] / items.get(itemIds[j])!.stack);
    const duration = Number(ctx.rules[`${saved.phase}Seconds`]);
    if (
      slots > 16 ||
      saved.phaseElapsed > duration ||
      (saved.won && (saved.night !== Number(ctx.rules.nights) || saved.phase !== 'night'))
    )
      continue;
    pending = saved;
    // The first day has already begun by the time game systems run.
    if (saved.phase === 'day') {
      const mode = named('survival')!;
      const sequence = mode.props.phases as { name: string; duration: number }[];
      sequence[0].duration = Math.max(ctx.dt, duration - saved.phaseElapsed);
    }
  }
}
/** Reconstruct the saved night wave through ordinary Spawner props. */
function rebuildSpawner(ctx: GameContext, saved?: CampSave): void {
  const old = named('nightSpawn')!;
  const position = { x: old.position.x, y: old.position.y, z: old.position.z };
  destroyActor(ctx, old);
  const row = waves.get('night')!;
  const delay = saved
    ? Math.max(ctx.dt, (row.delay ?? 0) + saved.spawned * row.every - saved.phaseElapsed)
    : (row.delay ?? 0);
  const spawner = spawnActor(ctx, Spawner, {
    name: 'nightSpawn',
    position,
    props: {
      actorClass: 'Bramble',
      autoStart: false,
      maxAlive: 4,
      waves: [{ count: Math.max(0, row.count - (saved?.spawned ?? 0)), every: row.every, delay }],
    },
  });
  // Offset is game data, never a runtime entity id or opaque snapshot.
  spawner.state.savedSpawned = saved?.spawned ?? 0;
  partialNight = Boolean(saved);
  if (camp().state.phase === 'night' && !camp().state.won) spawnerWaves(spawner).start(ctx);
}
export function applyPendingSave(ctx: GameContext): void {
  if (ctx.started && applied && partialNight && camp().state.phase !== 'night') rebuildSpawner(ctx);
  if (!ctx.started || applied) return;
  applied = true;
  const saved = pending;
  pending = null;
  if (!saved) return;
  const mode = named('survival')!;
  const sequence = mode.props.phases as { name: string; duration: number }[];
  const phaseIndex = phaseNames.indexOf(saved.phase);
  for (let i = 0; i < sequence.length; i++) {
    const duration = Number(ctx.rules[`${phaseNames[i]}Seconds`]);
    sequence[i].duration =
      i === phaseIndex ? Math.max(ctx.dt, duration - saved.phaseElapsed) : duration;
  }
  for (let i = 1; i < saved.night; i++) endRound(ctx, null);
  for (let i = 0; i < phaseIndex; i++) endPhase(ctx);
  if (saved.won) endRound(ctx, null);
  // Countdown captured by GameMode; restore full durations for later phases/rounds.
  for (let i = 0; i < sequence.length; i++)
    sequence[i].duration = Number(ctx.rules[`${phaseNames[i]}Seconds`]);
  const c = camp();
  Object.assign(c.state, {
    fire: saved.fire,
    fuel: saved.fuel,
    downed: saved.downed,
    deaths: saved.deaths,
    won: saved.won,
    phaseElapsed: saved.phaseElapsed,
  });
  for (let i = 0; i < stats.length; i++) setAttributeBase(c, stats[i], saved.stats[i]);
  for (let i = 0; i < itemIds.length; i++)
    if (saved.items[i]) addItem(c, itemIds[i], saved.items[i]);
  for (let i = 0; i < saved.placed.length; i++)
    placeWall(ctx, saved.placed[i][0], saved.placed[i][1]);
  for (let i = 0; i < saved.nodes.length; i++) {
    const node = saved.nodes[i];
    Object.assign(named(node.name)!.state, { hp: node.hp, remaining: node.remaining });
  }
  physics.teleport(ctx.player, saved.player[0], saved.player[1], saved.player[2]);
  if (saved.phase === 'night' && !saved.won) rebuildSpawner(ctx, saved);
  for (let i = 0; i < saved.creatures.length; i++) {
    const row = saved.creatures[i];
    const creature = spawnActor(ctx, Creature, {
      position: { x: row.position[0], y: row.position[1], z: row.position[2] },
    });
    creature.state.attack = row.attack;
  }
}
/** Allocates only when publishing a changed HUD, never for an unchanged frame. */
export function buildSave(ctx: GameContext): CampSave | null {
  const c = camp();
  if (!ctx.started || c.state.phase === 'waiting') return null;
  const spawner = named('nightSpawn')!;
  return {
    saveVersion: 1,
    night: Number(c.state.night),
    phase: c.state.phase as CampSave['phase'],
    phaseElapsed: Number(c.state.phaseElapsed),
    won: Boolean(c.state.won),
    downed: Boolean(c.state.downed),
    deaths: Number(c.state.deaths),
    fire: Boolean(c.state.fire),
    fuel: Number(c.state.fuel),
    stats: stats.map((id) => getAttribute(c, id)),
    items: itemIds.map((id) => countItem(c, id)),
    player: [Transform.x[ctx.player], Transform.y[ctx.player], Transform.z[ctx.player]],
    placed: actors.ofClass(Wall).map((w) => [w.position.x, w.position.z]),
    nodes: actors
      .ofClass(Resource)
      .map((n) => ({ name: n.name, hp: Number(n.state.hp), remaining: Number(n.state.remaining) })),
    creatures: actors.ofClass(Creature).map((a) => ({
      position: [a.position.x, a.position.y, a.position.z],
      attack: Number(a.state.attack),
    })),
    spawned: Number(spawner.state.savedSpawned ?? 0) + spawnerWaves(spawner).spawned(),
  };
}
