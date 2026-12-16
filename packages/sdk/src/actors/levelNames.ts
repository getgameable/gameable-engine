/**
 * Every level actor has a name, written or not. An entry without one is named
 * from the document alone, so the guest that loads the file and a tool that
 * edits it agree without talking: `Door1`, `Door2`, ... counting the unnamed
 * entries of that class in file order, and skipping any name the file already
 * uses.
 */
import type { LevelFile } from './level';

/**
 * Resolve the name of every entry in a level, in file order.
 *
 * @param level The level document.
 * @returns One name per entry: the written one, or the automatic one.
 * @example const names = levelActorNames({ format: 1, actors: [{ class: 'Door', position: [0, 0, 0] }] }); // ['Door1']
 */
export function levelActorNames(level: LevelFile): string[] {
  const taken = new Set<string>();
  for (const entry of level.actors) if (entry.name !== undefined) taken.add(entry.name);
  const counters = new Map<string, number>();
  return level.actors.map((entry) => {
    if (entry.name !== undefined) return entry.name;
    let n = (counters.get(entry.class) ?? 0) + 1;
    while (taken.has(`${entry.class}${String(n)}`)) n += 1;
    counters.set(entry.class, n);
    return `${entry.class}${String(n)}`;
  });
}

/**
 * The name of one entry: the written one, or the automatic one.
 *
 * @param level The level document.
 * @param index The entry's index in `actors`.
 * @returns Its name.
 * @throws {RangeError} When there is no such entry.
 * @example const name = autoActorName(level, 0);
 */
export function autoActorName(level: LevelFile, index: number): string {
  const names = levelActorNames(level);
  if (index < 0 || index >= names.length)
    throw new RangeError(`no level actor at index ${String(index)}`);
  return names[index];
}
