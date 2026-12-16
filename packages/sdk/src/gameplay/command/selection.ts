/**
 * Stable, duplicate-free selection in insertion order. Full sets ignore new entries.
 *
 * @example const selection = createSelection(32); selection.add(unit);
 */
export interface Selection {
  readonly entities: readonly number[];
  has(entity: number): boolean;
  set(entity: number): void;
  add(entity: number): void;
  toggle(entity: number): void;
  clear(): void;
  box(
    candidates: readonly number[],
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    project: (entity: number, out: { x: number; y: number; visible: boolean }) => boolean,
    additive?: boolean,
  ): void;
  prune(isAlive: (entity: number) => boolean): void;
}

/**
 * Create a bounded selection (default 256); box projection uses pooled scratch.
 *
 * @param max Maximum selected entities (default 256).
 * @returns A game-owned selection set.
 * @example const selected = createSelection(); selected.set(unit);
 */
export function createSelection(max = 256): Selection {
  if (!Number.isSafeInteger(max) || max < 0) throw new Error('Invalid selection capacity');
  const entities = new Array<number>(max);
  entities.length = 0;
  const point = { x: 0, y: 0, visible: false };
  const selection: Selection = {
    entities,
    has(entity) {
      return entities.indexOf(entity) !== -1;
    },
    set(entity) {
      entities.length = 0;
      selection.add(entity);
    },
    add(entity) {
      if (entities.length < max && !selection.has(entity)) entities.push(entity);
    },
    toggle(entity) {
      const i = entities.indexOf(entity);
      if (i < 0) selection.add(entity);
      else {
        for (let j = i + 1; j < entities.length; j++) entities[j - 1] = entities[j];
        entities.length--;
      }
    },
    clear() {
      entities.length = 0;
    },
    box(candidates, x0, y0, x1, y1, project, additive = false) {
      if (!additive) selection.clear();
      const left = Math.min(x0, x1),
        right = Math.max(x0, x1);
      const top = Math.min(y0, y1),
        bottom = Math.max(y0, y1);
      for (let i = 0; i < candidates.length; i++) {
        if (
          project(candidates[i], point) &&
          point.visible &&
          point.x >= left &&
          point.x <= right &&
          point.y >= top &&
          point.y <= bottom
        )
          selection.add(candidates[i]);
      }
    },
    prune(isAlive) {
      let count = 0;
      for (let i = 0; i < entities.length; i++)
        if (isAlive(entities[i])) entities[count++] = entities[i];
      entities.length = count;
    },
  };
  return selection;
}
