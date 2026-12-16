/**
 * A PlayerStart a person placed wins over a made world's own spawn.
 *
 * A game that stands its players at the level's PlayerStart (`player.spawn: 'playerStart'`)
 * and moves them to `things.world.spawn` when a world loads would lose the start the person
 * placed in the editor on every load. So when the world list arrives, before any system reads
 * it, `spawn` is reported as that start: the ground under it and its facing. A game's world
 * system then puts its players exactly where the person placed them, with no change to the
 * game's own code.
 */
import { actorState } from './actors/state';
import type { LevelActor, LevelFile } from './actors/level';
import type { GameDefinition } from './defineGame';
import type { RuntimeState } from './state';
import type { GameEvent } from './types';
import type { WorldStand } from './world';

/**
 * How far above the ground a game lifts its hero's capsule after a teleport, so it settles
 * instead of starting buried: the `spawnCentreY` convention of the empty and third-person
 * templates (`src/heroDimensions.ts`, `ground + HERO_CENTRE + 0.05`). The reported ground is
 * this much lower than the placed start's feet, so that convention lands the capsule's centre
 * on the start itself.
 */
const START_SETTLE_GAP = 0.05;

/** Positions within this of the unplaced spot are unplaced: the editor rounds to three decimals. */
const PLACED_EPSILON = 0.0005;

/**
 * The level's start the players spawn at: the one named `playerStart`, else the first.
 *
 * @param level The level document.
 * @returns The entry, or undefined.
 */
function startEntry(level: LevelFile): LevelActor | undefined {
  let first: LevelActor | undefined;
  for (const entry of level.actors) {
    if (entry.class !== 'PlayerStart') continue;
    if (entry.name === 'playerStart') return entry;
    first ??= entry;
  }
  return first;
}

/**
 * Height of the player capsule's centre above its feet, from the game's player prefab, as
 * the PlayerStart spawner reads it (`respawnPlayer.ts`).
 *
 * @param definition The game.
 * @returns Metres.
 */
function capsuleCentre(definition: GameDefinition): number {
  const dims = definition.player?.prefab?.body?.dims;
  return (dims?.[0] ?? 0.5) + (dims?.[1] ?? 0.5);
}

/**
 * Whether a person placed a level's start: it has a facing, or it stands anywhere but the
 * spot a new level leaves it, the origin with the capsule standing on the floor. The editor's
 * Set as start and P in the fly camera write a yaw; its move gizmo writes only a position.
 *
 * @param entry The level's PlayerStart.
 * @param centre The capsule's centre height, {@link capsuleCentre}.
 * @returns True when the start should win over a world's spawn.
 */
function startWasPlaced(entry: LevelActor, centre: number): boolean {
  if (entry.yaw !== undefined || entry.rotation !== undefined) return true;
  const [x, y, z] = entry.position;
  return (
    Math.abs(x) > PLACED_EPSILON ||
    Math.abs(y - centre) > PLACED_EPSILON ||
    Math.abs(z) > PLACED_EPSILON
  );
}

/**
 * A start's facing, degrees about +Y with zero toward +Z: its rotation flattened onto the
 * ground when it has one (a rotation wins over a yaw, as in a level), else its yaw.
 *
 * @param entry The level's PlayerStart.
 * @returns Degrees.
 */
function facingOf(entry: LevelActor): number {
  const r = entry.rotation;
  if (!r) return entry.yaw ?? 0;
  const [x, y, z, w] = r;
  return (Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) * 180) / Math.PI;
}

/**
 * The placed start of the loaded level as a world spawn, or null when the world's own
 * spawn applies: the game does not spawn at a PlayerStart, the level does not say where it
 * plays (`place` left out: it was not made in the world that arrives), or its start was
 * never placed.
 *
 * @param definition The game.
 * @param level The loaded level, or undefined.
 * @param out The stand to fill.
 * @returns `out`, or null.
 */
export function placedStartSpawn(
  definition: GameDefinition,
  level: LevelFile | undefined,
  out: WorldStand,
): WorldStand | null {
  const spawn = definition.player?.spawn;
  const marker = spawn === 'playerStart' || (typeof spawn === 'object' && 'playerStart' in spawn);
  if (!marker || level === undefined || level.place === undefined) return null;
  const entry = startEntry(level);
  const centre = capsuleCentre(definition);
  if (entry === undefined || entry.attachTo !== undefined || !startWasPlaced(entry, centre))
    return null;
  out.x = entry.position[0];
  out.y = entry.position[1] - centre - START_SETTLE_GAP;
  out.z = entry.position[2];
  out.facing = facingOf(entry);
  return out;
}

/**
 * After a world list has been read this tick, report a placed start as its spawn.
 *
 * @param rt The runtime, its world list already updated.
 * @param definition The game.
 * @param events This tick's events.
 */
export function preferPlacedStart(
  rt: RuntimeState,
  definition: GameDefinition,
  events: readonly GameEvent[],
): void {
  const world = rt.madeWorld;
  if (world === null) return;
  let loaded = false;
  for (let i = 0; i < events.length; i += 1) {
    const event = events[i];
    if (event.tag === 'world-event' && event.val.kind === 'loaded') loaded = true;
  }
  if (!loaded) return;
  const levels = actorState(false)?.levels;
  if (levels === undefined) return;
  placedStartSpawn(definition, levels.declared.get(levels.current ?? 'main'), world.spawn);
}
