/**
 * Edits to a level document, applied by actor name: what an editor sends when
 * a person moves, re-kinds, renames, removes or adds an actor, written back
 * the way a hand would write it. Pure JSON in, JSON out, no runtime: the
 * page's editor previews with it and the sandbox saves with it.
 *
 * The result keeps a hand-written shape: entry keys in the template's order
 * (`name`, `position`, `yaw` or `rotation`, `scale`, `class`, `tags`, `props`,
 * `attachTo`), numbers to three decimals, `yaw` and `rotation` never both. An
 * unnamed entry that is edited gets its automatic name written in, so the
 * next load, and the next edit, find it by the same name.
 */
import type { LightingSettings } from '../lightingSettings';
import type { LevelActor, LevelFile } from './level';
import { levelActorNames } from './levelNames';
import { actorClass, actorClassNames } from './registry';
import { ownClass, validateLevel, type ValidateLevelOptions } from './validateLevel';

/** A position or a scale. */
export type Vec3Tuple = readonly [number, number, number];
/** A quaternion, xyzw. */
export type QuatTuple = readonly [number, number, number, number];

/**
 * One change to a level, keyed by the actor's name (`levelActorNames`).
 * `entry` is the index the editor saw; it is carried for a reader, never used
 * to look the actor up, since the file may have changed under the editor.
 *
 * @example const edit: LevelEdit = { op: 'set', name: 'exit', position: [3, 1.2, -10.5] };
 */
export type LevelEdit =
  | {
      op: 'set';
      name: string;
      entry?: number;
      position?: Vec3Tuple;
      /** Degrees about +Y; writing it drops `rotation`. */
      yaw?: number;
      /** Writing it drops `yaw`. */
      rotation?: QuatTuple;
      scale?: Vec3Tuple;
      /** Merged over the entry's props. */
      props?: Record<string, unknown>;
    }
  | {
      op: 'reclass';
      name: string;
      entry?: number;
      class: string;
      /** Merged over the props the new class keeps. */
      props?: Record<string, unknown>;
    }
  | { op: 'tags'; name: string; entry?: number; tags: readonly string[] }
  | { op: 'rename'; name: string; entry?: number; to: string }
  | { op: 'remove'; name: string; entry?: number }
  | { op: 'add'; actor: LevelActor }
  | { op: 'place'; place?: string | null }
  /** The level's lighting block; left out, the level takes the game's. */
  | { op: 'lighting'; lighting?: LightingSettings };

/**
 * What {@link applyLevelEdits} accepts besides the edits. `classes` names
 * the game's own classes for a reader that has not loaded the game: the
 * validation knows them, and a `reclass` to one keeps only the props the
 * edit names, since their props are not known here.
 */
export interface ApplyLevelEditsOptions extends ValidateLevelOptions {
  /** Run `validateLevel` on the result: the premade classes must be imported first. */
  validate?: boolean;
}

/**
 * An edit that cannot be applied: the actor it names is gone (`stale`), a name
 * is taken, a class is unknown, or an attachment would dangle.
 *
 * @example try { applyLevelEdits(level, edits); } catch (e) { if (e instanceof LevelEditError) console.log(e.stale); }
 */
export class LevelEditError extends Error {
  /** The actor name the edit looked for and did not find, when that is the problem. */
  readonly stale?: string;
  /**
   * @param message What went wrong, with the edit's index.
   * @param stale The missing actor's name, if any.
   */
  constructor(message: string, stale?: string) {
    super(message);
    this.name = 'LevelEditError';
    if (stale !== undefined) this.stale = stale;
  }
}

/** The key order a hand-written entry has. */
const KEY_ORDER = [
  'name',
  'position',
  'yaw',
  'rotation',
  'scale',
  'class',
  'tags',
  'props',
  'attachTo',
] as const;

type Entry = Record<string, unknown> & { class: string; name?: string; attachTo?: string };

/**
 * Three decimals, and never `-0`.
 *
 * @param v A number.
 * @returns The rounded number.
 */
function round(v: number): number {
  const r = Math.round(v * 1000) / 1000;
  return r === 0 ? 0 : r;
}

/**
 * @param tuple Numbers.
 * @returns The same numbers, rounded.
 */
function roundAll(tuple: readonly number[]): number[] {
  return tuple.map(round);
}

/**
 * @param entry Any entry.
 * @returns A copy with the keys in hand-written order.
 */
function ordered(entry: Entry): LevelActor {
  const keys = [...KEY_ORDER, ...Object.keys(entry).filter((k) => !KEY_ORDER.includes(k as never))];
  return Object.fromEntries(
    keys.filter((k) => Object.hasOwn(entry, k) && entry[k] !== undefined).map((k) => [k, entry[k]]),
  ) as unknown as LevelActor;
}

/**
 * Apply edits to a level document and return the new document. The input is
 * never changed.
 *
 * @param level The document as it is.
 * @param edits What to change, in order.
 * @param options Whether to validate the result.
 * @returns The edited document.
 * @throws {LevelEditError} When an edit names an actor that is not there, a taken name, an unknown class, or an attachment that would dangle.
 * @example const next = applyLevelEdits(level, [{ op: 'set', name: 'exit', position: [3, 1.2, -10.5] }]);
 */
export function applyLevelEdits(
  level: LevelFile,
  edits: readonly LevelEdit[],
  options: ApplyLevelEditsOptions = {},
): LevelFile {
  const doc = JSON.parse(JSON.stringify(level)) as {
    place?: string | null;
    actors: Entry[];
  } & Record<string, unknown>;
  const actors = doc.actors;
  const known = actorClassNames();
  /**
   * Every entry's name as the editor saw it: resolved once from the document
   * as it came, then kept in step with the batch's removes, adds and renames.
   * Resolving again after a remove would renumber the automatic names and
   * send a later edit to the wrong actor.
   */
  const names: string[] = levelActorNames(level);
  /**
   * @param name The actor's name.
   * @param at The edit's index, for the message.
   * @returns The entry's index.
   */
  const find = (name: string, at: number): number => {
    const i = names.indexOf(name);
    if (i === -1)
      throw new LevelEditError(`edit ${String(at)}: no actor named "${name}" in the level`, name);
    return i;
  };
  /**
   * @param name A name.
   * @returns Whether it is in use: by the batch's names or written in an entry.
   */
  const taken = (name: string): boolean =>
    names.includes(name) || actors.some((other) => other.name === name);
  /**
   * Write an entry's automatic name in, so later edits and loads find it by it.
   *
   * @param i The entry's index.
   */
  const keepName = (i: number): void => {
    actors[i].name ??= names[i];
  };
  edits.forEach((edit, at) => {
    switch (edit.op) {
      case 'set': {
        const i = find(edit.name, at);
        const e = actors[i];
        keepName(i);
        if (edit.position) e.position = roundAll(edit.position);
        if (edit.rotation) {
          e.rotation = roundAll(edit.rotation);
          delete e.yaw;
        } else if (edit.yaw !== undefined) {
          e.yaw = round(edit.yaw);
          delete e.rotation;
        }
        if (edit.scale) {
          const s = roundAll(edit.scale);
          if (s.every((v) => v === 1)) delete e.scale;
          else e.scale = s;
        }
        if (edit.props) {
          // A prop set to undefined is taken out: the class's default comes back.
          const props = Object.fromEntries(
            Object.entries({
              ...(e.props as Record<string, unknown> | undefined),
              ...edit.props,
            }).filter(([, v]) => v !== undefined),
          );
          if (Object.keys(props).length) e.props = props;
          else delete e.props;
        }
        break;
      }
      case 'reclass': {
        const i = find(edit.name, at);
        const e = actors[i];
        keepName(i);
        const cls = actorClass(edit.class);
        if (!cls && known.length && !ownClass(edit.class, options.classes))
          throw new LevelEditError(
            `edit ${String(at)}: unknown class "${edit.class}"; known classes: ${known.join(', ')}`,
          );
        const was = (e.props as Record<string, unknown> | undefined) ?? {};
        const keeps = cls?.spec.props as Record<string, unknown> | undefined;
        // No catalog for the class here (a game's own, or an empty registry): the old
        // props would be the old class's, and the new class may refuse them at load.
        const kept = keeps
          ? Object.fromEntries(Object.entries(was).filter(([key]) => Object.hasOwn(keeps, key)))
          : {};
        const props = { ...kept, ...edit.props };
        e.class = edit.class;
        if (Object.keys(props).length) e.props = props;
        else delete e.props;
        break;
      }
      case 'tags': {
        const i = find(edit.name, at);
        keepName(i);
        if (edit.tags.length) actors[i].tags = [...edit.tags];
        else delete actors[i].tags;
        break;
      }
      case 'rename': {
        const i = find(edit.name, at);
        if (!edit.to) throw new LevelEditError(`edit ${String(at)}: the new name is empty`);
        if (edit.to !== edit.name && taken(edit.to))
          throw new LevelEditError(`edit ${String(at)}: the name "${edit.to}" is taken`);
        for (const other of actors) if (other.attachTo === edit.name) other.attachTo = edit.to;
        actors[i].name = edit.to;
        names[i] = edit.to;
        break;
      }
      case 'remove': {
        const i = find(edit.name, at);
        const dependant = actors.find((other, j) => j !== i && other.attachTo === edit.name);
        if (dependant)
          throw new LevelEditError(
            `edit ${String(at)}: "${edit.name}" cannot be removed, "${dependant.name ?? '?'}" is attached to it`,
          );
        actors.splice(i, 1);
        names.splice(i, 1);
        break;
      }
      case 'add': {
        const actor = JSON.parse(JSON.stringify(edit.actor)) as Entry;
        if (actor.name !== undefined && taken(actor.name))
          throw new LevelEditError(`edit ${String(at)}: the name "${actor.name}" is taken`);
        if (Array.isArray(actor.position)) actor.position = roundAll(actor.position as number[]);
        if (actor.yaw !== undefined && actor.rotation === undefined)
          actor.yaw = round(actor.yaw as number);
        // An unnamed one is named now, past every name the batch knows.
        if (actor.name === undefined) {
          let n = 1;
          while (taken(`${actor.class}${String(n)}`)) n += 1;
          actor.name = `${actor.class}${String(n)}`;
        }
        actors.push(actor);
        names.push(actor.name);
        break;
      }
      case 'place': {
        if (edit.place === null || edit.place) doc.place = edit.place;
        else delete doc.place;
        break;
      }
      case 'lighting': {
        if (edit.lighting) doc.lighting = JSON.parse(JSON.stringify(edit.lighting)) as unknown;
        else delete doc.lighting;
        break;
      }
    }
  });
  const head: [string, unknown][] = [];
  if (doc.$schema !== undefined) head.push(['$schema', doc.$schema]);
  head.push(['format', 1]);
  if (doc.place !== undefined) head.push(['place', doc.place]);
  if (doc.lighting !== undefined) head.push(['lighting', doc.lighting]);
  head.push(['actors', actors.map(ordered)]);
  const rest = Object.keys(doc)
    .filter((key) => !head.some(([k]) => k === key))
    .map((key): [string, unknown] => [key, doc[key]]);
  const result = Object.fromEntries([...head, ...rest]) as unknown as LevelFile;
  if (options.validate) validateLevel(result, { classes: options.classes });
  return result;
}

/**
 * A level document as a file: two-space indent, a number or string list on
 * one line, a newline at the end, the way the templates' level files are
 * written. A save by hand and a save by a worker then look the same.
 *
 * @param level The document.
 * @returns The file's text.
 * @example const text = levelDocumentOf(applyLevelEdits(level, edits));
 */
export function levelDocumentOf(level: LevelFile): string {
  return `${write(level, '')}\n`;
}

/**
 * @param value Any JSON value.
 * @param indent The current indentation.
 * @returns Its text.
 */
function write(value: unknown, indent: string): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (value.every((v) => typeof v === 'number' || typeof v === 'string'))
      return `[${value.map((v) => JSON.stringify(v)).join(', ')}]`;
    const inner = `${indent}  `;
    return `[\n${value.map((v) => `${inner}${write(v, inner)}`).join(',\n')}\n${indent}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(
      ([, v]) => v !== undefined,
    );
    if (entries.length === 0) return '{}';
    const inner = `${indent}  `;
    return `{\n${entries
      .map(([k, v]) => `${inner}${JSON.stringify(k)}: ${write(v, inner)}`)
      .join(',\n')}\n${indent}}`;
  }
  return JSON.stringify(value);
}
