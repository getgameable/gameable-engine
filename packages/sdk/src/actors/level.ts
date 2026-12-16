import { resolveLevelProps } from './deprecatedNames';
import type { GameContext } from '../defineGame';
import type { LightingSettings } from '../lightingSettings';
import { attach } from './attachment';
import { levelActorNames } from './levelNames';
import { actorClass } from './registry';
import { spawnActor } from './spawn';
import type { ActorHandle } from './types';
import { validateLevel } from './validateLevel';
export { validateLevel } from './validateLevel';

/**
 * One placeable actor. Attached transforms are local to the named parent.
 * Quaternion rotation takes precedence over yaw.
 *
 * @example const entry: LevelActor = { class: 'PlayerStart', position: [0, 0, 0] };
 */
export interface LevelActor {
  class: string;
  /** Unique within the level. Left out, the actor is still named: `Door1`, `Door2`, ... (`levelActorNames`). */
  name?: string;
  position: readonly [number, number, number];
  /** Degrees about +Y; zero faces +Z. */
  yaw?: number;
  rotation?: readonly [number, number, number, number];
  /** Root scale `[x, y, z]`; attached parts inherit it, a body's dims do not. */
  scale?: readonly [number, number, number];
  props?: Record<string, unknown>;
  tags?: readonly string[];
  attachTo?: string;
}

/**
 * Versioned JSON actor placement document. Import premade/user classes before validation.
 *
 * @example const level: LevelFile = { format: 1, actors: [] };
 */
export interface LevelFile {
  /** The schema's address, for an editor. */
  $schema?: string;
  format: 1;
  /**
   * The manifest id of this level's place. Use null for no place, or omit it
   * to use the page's default place when available.
   */
  place?: string | null;
  /**
   * How the page lights this level: the `lighting` block of settings.json, for this level
   * alone. Left out, the game's own (`defineGame({ lighting })`). Read when the page starts,
   * as `place` is.
   */
  lighting?: LightingSettings;
  actors: readonly LevelActor[];
}

/** What {@link loadLevel} accepts besides the document. */
export interface LoadLevelOptions {
  /** The level's name, written into every actor's `source`. Defaults to `'main'`. */
  name?: string;
}

/**
 * Spawn in file order, then attach using local position and rotation. Validates before spawning.
 * Every actor gets a `source` naming the level and its entry, and a name (the entry's, or the
 * automatic one), so an editor can list it and write it back.
 *
 * @param ctx Current guest context.
 * @param level Level document.
 * @param options The level's name for the actors' sources.
 * @returns Handles in file order and a dictionary of actors by name.
 * @example const { named } = loadLevel(ctx, { format: 1, actors: [{ class: 'Door', name: 'gate', position: [0, 0, 8] }] });
 */
export function loadLevel(
  ctx: GameContext,
  level: LevelFile,
  options: LoadLevelOptions = {},
): {
  actors: ActorHandle[];
  named: Record<string, ActorHandle>;
} {
  validateLevel(level);
  const levelName = options.name ?? 'main';
  const names = levelActorNames(level);
  const actors: ActorHandle[] = [];
  const named = Object.create(null) as Record<string, ActorHandle>;
  level.actors.forEach((entry, i) => {
    const cls = actorClass(entry.class);
    if (!cls) throw new Error(`Unknown actor class: ${entry.class}`);
    const r = entry.rotation;
    const actor = spawnActor(ctx, cls, {
      position: { x: entry.position[0], y: entry.position[1], z: entry.position[2] },
      rotation: r ? { x: r[0], y: r[1], z: r[2], w: r[3] } : undefined,
      yaw: entry.yaw,
      scale: entry.scale,
      props: entry.props ? resolveLevelProps(cls.name, entry.props) : undefined,
      tags: entry.tags,
      name: names[i],
      source: { level: levelName, entry: i },
    });
    actors.push(actor);
    named[names[i]] = actor;
  });
  level.actors.forEach((entry, i) => {
    if (entry.attachTo !== undefined) {
      const angle = ((entry.yaw ?? 0) * Math.PI) / 360;
      const r = entry.rotation ?? [0, Math.sin(angle), 0, Math.cos(angle)];
      attach(ctx, actors[i], named[entry.attachTo], {
        offset: entry.position,
        rotation: { x: r[0], y: r[1], z: r[2], w: r[3] },
      });
    }
  });
  return { actors, named };
}
