import type { GameplayPart } from './steps';

/**
 * An owner's quest log. Callbacks run synchronously: progress, objective-done,
 * then complete. Forced completion visits objectives in ascending index order.
 * Empty quests complete immediately when started. Values clamp to [0, target].
 *
 * @example
 * ```ts
 * import { createQuests, type Quests } from 'gameable';
 * const log: Quests = createQuests({ owners: 1, quests: [{ id: 'visit', objectives: [{ id: 'gate' }] }] });
 * log.start(0, 'visit');
 * log.progress(0, 'visit', 'gate');
 * ```
 */
export interface Quests extends GameplayPart {
  /** Resolve a quest id or validate its index. */
  quest(id: string | number): number;
  /** Resolve an objective within a quest. */
  objective(quest: string | number, id: string | number): number;
  /** Prerequisites are checked immediately for this owner. */
  status(owner: number, quest: string | number): 'locked' | 'available' | 'active' | 'complete';
  /** Start an available quest. */
  start(owner: number, quest: string | number): boolean;
  /** Add progress while active; return the clamped value. */
  progress(
    owner: number,
    quest: string | number,
    objective: string | number,
    amount?: number,
  ): number;
  /** Set progress while active; return the clamped value. */
  set(owner: number, quest: string | number, objective: string | number, value: number): number;
  /** Read progress. */
  value(owner: number, quest: string | number, objective: string | number): number;
  /** Whether the objective reached its target. */
  done(owner: number, quest: string | number, objective: string | number): boolean;
  /** Force completion from available or active; false otherwise. */
  complete(owner: number, quest: string | number): boolean;
  /** Abandon an active quest and clear its values. */
  abandon(owner: number, quest: string | number): boolean;
}

/**
 * Create independent quest state for integer owner seats. Duplicate ids,
 * invalid targets and cyclic or missing prerequisites throw at creation.
 *
 * @param options Quest definitions, owner capacity and synchronous callbacks.
 * @param options.owners Number of independent owner seats.
 * @param options.quests Quest ids, prerequisites and objective targets.
 * @param options.onStart Called when an available quest is started.
 * @param options.onProgress Called when an objective value changes.
 * @param options.onObjectiveDone Called after progress first reaches its target.
 * @param options.onComplete Called after all objective completion events.
 * @returns A preallocated quest log; call reset from game init.
 * @example
 * ```ts
 * import { createQuests } from 'gameable';
 * const quests = createQuests({ owners: 2, quests: [{ id: 'win', objectives: [{ id: 'points', target: 10 }] }] });
 * quests.start(0, 'win');
 * quests.progress(0, 'win', 'points', 3);
 * ```
 */
export function createQuests(options: {
  owners: number;
  quests: readonly {
    id: string;
    requires?: readonly string[];
    objectives: readonly { id: string; target?: number }[];
  }[];
  onStart?: (owner: number, quest: number) => void;
  onProgress?: (owner: number, quest: number, objective: number, value: number) => void;
  onObjectiveDone?: (owner: number, quest: number, objective: number) => void;
  onComplete?: (owner: number, quest: number) => void;
}): Quests {
  if (!Number.isSafeInteger(options.owners) || options.owners < 1)
    throw new Error('owners must be a positive integer');
  const count = options.quests.length;
  const ids = new Map<string, number>();
  const objectives: Map<string, number>[] = [];
  const offsets = new Uint32Array(count + 1);
  const requirements: number[][] = [];
  const objectiveErrors: Error[] = [];
  for (let q = 0; q < count; q++) {
    const def = options.quests[q];
    if (ids.has(def.id)) throw new Error('duplicate quest id');
    ids.set(def.id, q);
    const map = new Map<string, number>();
    for (let o = 0; o < def.objectives.length; o++) {
      const obj = def.objectives[o];
      if (map.has(obj.id)) throw new Error('duplicate objective id');
      if (!Number.isFinite(obj.target ?? 1) || (obj.target ?? 1) <= 0)
        throw new Error('target must be positive');
      map.set(obj.id, o);
    }
    objectives.push(map);
    offsets[q + 1] = offsets[q] + map.size;
    objectiveErrors.push(
      new Error(`Unknown objective; known ids: ${Array.from(map.keys()).join(', ')}`),
    );
  }
  const questError = new Error(`Unknown quest; known ids: ${Array.from(ids.keys()).join(', ')}`);
  for (let q = 0; q < count; q++) {
    requirements.push(
      (options.quests[q].requires ?? []).map((id) => {
        const index = ids.get(id);
        if (index === undefined) throw questError;
        return index;
      }),
    );
  }
  const visited = new Uint8Array(count);
  /**
   * Validate a prerequisite graph with a depth-first traversal.
   *
   * @param q Resolved quest index.
   */
  function visit(q: number): void {
    if (visited[q] === 1) throw new Error('quest prerequisite cycle');
    if (visited[q] === 2) return;
    visited[q] = 1;
    for (let i = 0; i < requirements[q].length; i++) visit(requirements[q][i]);
    visited[q] = 2;
  }
  for (let q = 0; q < count; q++) visit(q);
  const total = offsets[count];
  const targets = new Float64Array(total);
  for (let q = 0; q < count; q++) {
    for (let o = 0; o < objectives[q].size; o++)
      targets[offsets[q] + o] = options.quests[q].objectives[o].target ?? 1;
  }
  const states = new Uint8Array(options.owners * count);
  const values = new Float64Array(options.owners * total);
  const argumentError = new Error('Invalid owner or progress value');
  /**
   * Validate the owner seat before accessing storage.
   *
   * @param owner Owner seat index.
   */
  function ownerIndex(owner: number): void {
    if (!Number.isInteger(owner) || owner < 0 || owner >= options.owners) throw argumentError;
  }
  /**
   * Resolve a quest identifier without allocating.
   *
   * @param id Quest id or numeric index.
   * @returns The quest index.
   */
  function quest(id: string | number): number {
    const q = typeof id === 'string' ? ids.get(id) : id;
    if (q === undefined || !Number.isInteger(q) || q < 0 || q >= count) throw questError;
    return q;
  }
  /**
   * Resolve a quest-local objective identifier.
   *
   * @param id Quest id or numeric index.
   * @param obj Objective id or quest-local index.
   * @returns The objective index within its quest.
   */
  function objective(id: string | number, obj: string | number): number {
    const q = quest(id);
    const o = typeof obj === 'string' ? objectives[q].get(obj) : obj;
    if (o === undefined || !Number.isInteger(o) || o < 0 || o >= objectives[q].size)
      throw objectiveErrors[q];
    return o;
  }
  /**
   * Read state and evaluate prerequisites for one owner.
   *
   * @param owner Owner seat index.
   * @param id Quest id or numeric index.
   * @returns The current quest status.
   */
  function status(
    owner: number,
    id: string | number,
  ): 'locked' | 'available' | 'active' | 'complete' {
    ownerIndex(owner);
    const q = quest(id);
    const state = states[owner * count + q];
    if (state === 2) return 'complete';
    if (state === 1) return 'active';
    for (let i = 0; i < requirements[q].length; i++) {
      if (states[owner * count + requirements[q][i]] !== 2) return 'locked';
    }
    return 'available';
  }
  /**
   * Complete a quest if every objective has reached its target.
   *
   * @param owner Owner seat index.
   * @param q Resolved quest index.
   */
  function checkComplete(owner: number, q: number): void {
    for (let o = offsets[q]; o < offsets[q + 1]; o++)
      if (values[owner * total + o] < targets[o]) return;
    states[owner * count + q] = 2;
    options.onComplete?.(owner, q);
  }
  /**
   * Apply a clamped objective change and emit ordered callbacks.
   *
   * @param owner Owner seat index.
   * @param id Quest id or numeric index.
   * @param obj Objective id or quest-local index.
   * @param value Requested objective value.
   * @returns The resulting objective value.
   */
  function set(owner: number, id: string | number, obj: string | number, value: number): number {
    ownerIndex(owner);
    const q = quest(id);
    const o = objective(q, obj);
    if (!Number.isFinite(value)) throw argumentError;
    const index = owner * total + offsets[q] + o;
    const old = values[index];
    if (states[owner * count + q] !== 1) return old;
    const next = Math.max(0, Math.min(targets[offsets[q] + o], value));
    if (old === next) return old;
    values[index] = next;
    options.onProgress?.(owner, q, o, next);
    if (next === targets[offsets[q] + o]) options.onObjectiveDone?.(owner, q, o);
    checkComplete(owner, q);
    return next;
  }
  /**
   * Read an objective value from owner storage.
   *
   * @param owner Owner seat index.
   * @param id Quest id or numeric index.
   * @param obj Objective id or quest-local index.
   * @returns The current objective value.
   */
  function value(owner: number, id: string | number, obj: string | number): number {
    ownerIndex(owner);
    const q = quest(id);
    return values[owner * total + offsets[q] + objective(q, obj)];
  }
  return {
    quest,
    objective,
    status,
    set,
    value,
    start(owner, id) {
      const q = quest(id);
      if (status(owner, q) !== 'available') return false;
      states[owner * count + q] = 1;
      options.onStart?.(owner, q);
      checkComplete(owner, q);
      return true;
    },
    progress(owner, q, o, amount = 1) {
      return set(owner, q, o, value(owner, q, o) + amount);
    },
    done(owner, q, o) {
      return value(owner, q, o) >= targets[offsets[quest(q)] + objective(q, o)];
    },
    complete(owner, id) {
      const q = quest(id);
      const s = status(owner, q);
      if (s !== 'active' && s !== 'available') return false;
      states[owner * count + q] = 1;
      for (let o = 0; o < objectives[q].size; o++) set(owner, q, o, targets[offsets[q] + o]);
      if (states[owner * count + q] !== 2) checkComplete(owner, q);
      return true;
    },
    abandon(owner, id) {
      const q = quest(id);
      if (status(owner, q) !== 'active') return false;
      states[owner * count + q] = 0;
      for (let o = offsets[q]; o < offsets[q + 1]; o++) values[owner * total + o] = 0;
      return true;
    },
    reset() {
      states.fill(0);
      values.fill(0);
    },
    snapshot() {
      return { states: Array.from(states), values: Array.from(values) };
    },
    restore(state) {
      const s = state as { states: unknown[]; values: unknown[] } | null;
      if (
        !s ||
        !Array.isArray(s.states) ||
        s.states.length !== states.length ||
        !Array.isArray(s.values) ||
        s.values.length !== values.length
      )
        throw new Error('Invalid quest snapshot');
      for (let i = 0; i < states.length; i++) {
        if (s.states[i] !== 0 && s.states[i] !== 1 && s.states[i] !== 2)
          throw new Error('Invalid quest state');
      }
      for (let i = 0; i < values.length; i++) {
        const v = s.values[i];
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > targets[i % total])
          throw new Error('Invalid quest value');
      }
      for (let owner = 0; owner < options.owners; owner++) {
        for (let q = 0; q < count; q++) {
          const v = s.states[owner * count + q];
          for (let o = offsets[q]; o < offsets[q + 1]; o++) {
            if (
              (v === 0 && s.values[owner * total + o] !== 0) ||
              (v === 2 && s.values[owner * total + o] !== targets[o])
            )
              throw new Error('Inconsistent quest snapshot');
          }
          if (v !== 0)
            for (let r = 0; r < requirements[q].length; r++)
              if (s.states[owner * count + requirements[q][r]] !== 2)
                throw new Error('Inconsistent prerequisites');
        }
      }
      for (let i = 0; i < states.length; i++) states[i] = s.states[i] as number;
      for (let i = 0; i < values.length; i++) values[i] = s.values[i] as number;
    },
  };
}
