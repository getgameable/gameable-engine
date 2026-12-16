import type { ActorClass } from './types';
import { resolveActorName, resolveLevelProps } from './deprecatedNames';
import { actorClass, actorClassNames } from './registry';
import type { LevelFile } from './level';
import { suggestActorClass, unknownProp, propProblems } from './levelHints';

/**
 * Narrow a JSON object.
 *
 * @param value Input value.
 * @returns Whether it is a record.
 */
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** What {@link validateLevel} takes besides the document. */
export interface ValidateLevelOptions {
  /**
   * The game's own classes (`defineActor` in its source), for a reader that
   * has not loaded the game's module, such as a tool on Node: a listed class
   * passes as known, with its props unchecked. `'any'` accepts every
   * well-formed class name; prefer the list when the names are at hand.
   */
  classes?: readonly string[] | 'any';
  /** Detached declarations for static tools; bypasses the live registry and deprecation logging. */
  catalog?: ReadonlyMap<string, ActorClass>;
}

/** A class name as `defineActor` would take it. */
const CLASS_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Whether a class not registered here is one of the game's own.
 *
 * @param name The class name a document gives.
 * @param classes The `classes` option.
 * @returns Whether it passes as known.
 */
export function ownClass(name: string, classes: ValidateLevelOptions['classes']): boolean {
  if (classes === 'any') return CLASS_NAME.test(name);
  return classes?.includes(name) ?? false;
}

/**
 * Validate a level without spawning. All errors include their JSON path.
 * Catalog types, bounds and allowed values provide authoring diagnostics.
 *
 * @param data Parsed JSON document.
 * @param options The game's own classes, when they are not registered here.
 * @returns The validated document.
 * @example const level = validateLevel({ format: 1, actors: [] });
 */
export function validateLevel(data: unknown, options: ValidateLevelOptions = {}): LevelFile {
  const errors: string[] = [];
  const knownNames = options.catalog ? [...options.catalog.keys()] : actorClassNames();
  const names = new Map<string, number>();
  const entries: Record<string, unknown>[] = [];
  /**
   * Add a path-specific diagnostic.
   *
   * @param path JSON location.
   * @param message Problem description.
   */
  const error = (path: string, message: string): void => {
    errors.push(`${path}: ${message}`);
  };
  /**
   * Reject misspelled structural keys.
   *
   * @param obj Record to inspect.
   * @param keys Allowed keys.
   * @param path JSON location.
   */
  const keys = (obj: Record<string, unknown>, keys: string[], path: string): void => {
    for (const key of Object.keys(obj))
      if (!keys.includes(key)) error(`${path}.${key}`, 'unknown property');
  };
  /**
   * Check a finite numeric tuple.
   *
   * @param value Tuple value.
   * @param count Required length.
   * @param path JSON location.
   */
  const tuple = (value: unknown, count: number, path: string): void => {
    if (!Array.isArray(value)) {
      error(path, `must be an array of exactly ${String(count)} numbers`);
      return;
    }
    if (value.length !== count) error(path, `must contain exactly ${String(count)} numbers`);
    value.forEach((v: unknown, i: number) => {
      if (typeof v !== 'number' || !Number.isFinite(v))
        error(`${path}[${String(i)}]`, 'must be a finite number');
    });
  };
  if (!record(data)) error('$', 'must be an object');
  else {
    keys(data, ['$schema', 'format', 'place', 'lighting', 'actors'], '$');
    if ('$schema' in data && typeof data.$schema !== 'string')
      error('$.$schema', 'must be a string');
    if (data.format !== 1) error('$.format', 'must be 1');
    if (
      data.place !== undefined &&
      data.place !== null &&
      (typeof data.place !== 'string' || !data.place)
    )
      error('$.place', 'must be a non-empty string (a manifest asset id) or null');
    // Its fields are checked with settings.json's when the game is built (definitionSettings).
    if (data.lighting !== undefined && !record(data.lighting))
      error('$.lighting', 'must be an object (the lighting block of settings.json)');
    if (!Array.isArray(data.actors)) error('$.actors', 'must be an array');
    else
      data.actors.forEach((raw: unknown, i: number) => {
        const path = `$.actors[${String(i)}]`;
        if (!record(raw)) {
          error(path, 'must be an object');
          entries[i] = {};
          return;
        }
        entries[i] = raw;
        keys(
          raw,
          ['class', 'name', 'position', 'yaw', 'rotation', 'scale', 'props', 'tags', 'attachTo'],
          path,
        );
        const cls =
          typeof raw.class !== 'string'
            ? null
            : options.catalog
              ? options.catalog.get(resolveActorName(raw.class, false))
              : actorClass(raw.class);
        const own = !cls && typeof raw.class === 'string' && ownClass(raw.class, options.classes);
        if (!cls && !own) {
          const suggestions =
            typeof raw.class === 'string' ? suggestActorClass(raw.class, knownNames) : [];
          const hint = suggestions.length
            ? `; did you mean ${suggestions.map((name) => `\`${name}\``).join(', ')}?`
            : '';
          const listed = typeof options.classes === 'string' ? [] : (options.classes ?? []);
          error(
            `${path}.class`,
            `unknown class ${JSON.stringify(raw.class)}${hint}; known classes: ${[...knownNames, ...listed].join(', ')}`,
          );
        }
        tuple(raw.position, 3, `${path}.position`);
        if (raw.rotation !== undefined) tuple(raw.rotation, 4, `${path}.rotation`);
        if (raw.scale !== undefined) {
          tuple(raw.scale, 3, `${path}.scale`);
          if (Array.isArray(raw.scale))
            raw.scale.forEach((v: unknown, j: number) => {
              if (typeof v === 'number' && Number.isFinite(v) && v <= 0)
                error(`${path}.scale[${String(j)}]`, 'must be above 0');
            });
        }
        if (raw.yaw !== undefined && (typeof raw.yaw !== 'number' || !Number.isFinite(raw.yaw)))
          error(`${path}.yaw`, 'must be a finite number');
        for (const key of ['name', 'attachTo']) {
          if (raw[key] !== undefined && (typeof raw[key] !== 'string' || !raw[key]))
            error(`${path}.${key}`, 'must be a non-empty string');
        }
        if (typeof raw.name === 'string' && raw.name) {
          if (names.has(raw.name)) error(`${path}.name`, `duplicate name "${raw.name}"`);
          else names.set(raw.name, i);
        }
        if (raw.tags !== undefined) {
          if (!Array.isArray(raw.tags)) error(`${path}.tags`, 'must be an array of strings');
          else
            raw.tags.forEach((v: unknown, j: number) => {
              if (typeof v !== 'string') error(`${path}.tags[${String(j)}]`, 'must be a string');
            });
        }
        if (raw.props !== undefined) {
          if (!record(raw.props)) error(`${path}.props`, 'must be an object');
          else if (cls) {
            // One of the game's own classes has no catalog here: its props pass.
            const defaults = cls.spec.props ?? {};
            for (const [key, value] of Object.entries(
              resolveLevelProps(cls.name, raw.props, !options.catalog),
            )) {
              const at = `${path}.props.${key}`;
              if (!Object.hasOwn(defaults, key)) {
                error(at, unknownProp(key, Object.keys(defaults)));
                continue;
              }
              const fallback: unknown = (defaults as Record<string, unknown>)[key];
              for (const [suffix, message] of propProblems(
                value,
                fallback,
                cls.spec.propsMeta?.[key],
              ))
                error(`${at}${suffix}`, message);
            }
          }
        }
      });
  }
  entries.forEach((entry, i) => {
    const path = `$.actors[${String(i)}].attachTo`;
    if (typeof entry.attachTo !== 'string') return;
    if (!names.has(entry.attachTo)) {
      error(path, `unknown actor name "${entry.attachTo}"`);
      return;
    }
    const seen = new Set<number>([i]);
    let parent: number | undefined = names.get(entry.attachTo);
    while (parent !== undefined) {
      if (seen.has(parent)) {
        error(path, 'attachment cycle');
        break;
      }
      seen.add(parent);
      const next = entries[parent].attachTo;
      parent = typeof next === 'string' ? names.get(next) : undefined;
    }
  });
  if (errors.length) throw new Error(`Invalid level:\n${errors.join('\n')}`);
  return data as LevelFile;
}
