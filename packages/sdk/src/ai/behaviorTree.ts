/**
 * Results returned by a behaviour tree node.
 *
 * @returns The success, failure and running status constants.
 * @example
 * ```ts
 * import { BtStatus } from 'gameable';
 * const chase = () => BtStatus.Running;
 * chase();
 * ```
 */
export const BtStatus = { Success: 1, Failure: 2, Running: 3 } as const;

/**
 * A node's result.
 *
 * @example
 * ```ts
 * import { BtStatus } from 'gameable';
 * const result: BtStatus = BtStatus.Success;
 * ```
 */
export type BtStatus = (typeof BtStatus)[keyof typeof BtStatus];

/**
 * An action supplied by the game; keep it allocation-free.
 *
 * @param ctx The game's context.
 * @param entity The entity being ticked.
 * @param dt Fixed-step seconds.
 * @returns The action's current status.
 * @example
 * ```ts
 * import { BtStatus, type BtLeaf } from 'gameable';
 * const idle: BtLeaf<null> = () => BtStatus.Running;
 * ```
 */
export type BtLeaf<C> = (ctx: C, entity: number, dt: number) => BtStatus;

/**
 * A guard supplied by the game; keep it allocation-free.
 *
 * @param ctx The game's context.
 * @param entity The entity being checked.
 * @returns Whether the guard passes.
 * @example
 * ```ts
 * import { type BtCheck } from 'gameable';
 * const awake: BtCheck<{ awake: boolean }> = (ctx) => ctx.awake;
 * ```
 */
export type BtCheck<C> = (ctx: C, entity: number) => boolean;

const description = Symbol('BtNode');
const Kind = {
  Selector: 0,
  Sequence: 1,
  Memory: 2,
  Condition: 3,
  Action: 4,
  Not: 5,
  Wait: 6,
} as const;

interface Description<C> {
  readonly kind: number;
  readonly children?: readonly BtNode<C>[];
  readonly check?: BtCheck<C>;
  readonly run?: BtLeaf<C>;
  readonly seconds?: number;
}

/**
 * An opaque, stateless description. Build once, including at module scope.
 *
 * @example
 * ```ts
 * import { bt, type BtNode } from 'gameable';
 * const pause: BtNode<null> = bt.wait(1);
 * ```
 */
export interface BtNode<C> {
  /** @internal */
  readonly [description]: Description<C>;
}

/**
 * Pure builders: only descriptions are allocated; no runtime state or randomness.
 *
 * @returns Stateless nodes for compiling with `createBehaviorTree`.
 * @example
 * ```ts
 * import { bt, BtStatus, createBehaviorTree } from 'gameable';
 * const root = bt.sequence(bt.wait<null>(1), bt.action<null>(() => BtStatus.Success));
 * const tree = createBehaviorTree(root);
 * tree.tick(null, 0, 1 / 60);
 * ```
 */
export const bt = {
  /**
   * Recheck children from the start; the first non-failure wins.
   *
   * @param children Children in priority order.
   * @returns A selector description.
   */
  selector<C>(...children: BtNode<C>[]): BtNode<C> {
    return { [description]: { kind: Kind.Selector, children } };
  },
  /**
   * Recheck children from the start; stop at the first non-success.
   *
   * @param children Children in execution order.
   * @returns A sequence description.
   */
  sequence<C>(...children: BtNode<C>[]): BtNode<C> {
    return { [description]: { kind: Kind.Sequence, children } };
  },
  /**
   * Resume at the running child, skipping previously successful children.
   *
   * @param children Children in execution order.
   * @returns A sequence with memory description.
   */
  sequenceWithMemory<C>(...children: BtNode<C>[]): BtNode<C> {
    return { [description]: { kind: Kind.Memory, children } };
  },
  /**
   * Turn a boolean guard into success or failure.
   *
   * @param check The game's guard.
   * @returns A condition description.
   */
  condition<C>(check: BtCheck<C>): BtNode<C> {
    return { [description]: { kind: Kind.Condition, check } };
  },
  /**
   * Run a game action.
   *
   * @param run The game's action.
   * @returns An action description.
   */
  action<C>(run: BtLeaf<C>): BtNode<C> {
    return { [description]: { kind: Kind.Action, run } };
  },
  /**
   * Swap success and failure, leaving running unchanged.
   *
   * @param child The node to invert.
   * @returns An inversion description.
   */
  not<C>(child: BtNode<C>): BtNode<C> {
    return { [description]: { kind: Kind.Not, children: [child] } };
  },
  /**
   * Accumulate this entity's dt until the duration is reached.
   *
   * @param seconds The duration, in seconds.
   * @returns A wait description, restarting after completion or interruption.
   */
  wait<C>(seconds: number): BtNode<C> {
    return { [description]: { kind: Kind.Wait, seconds } };
  },
};

/**
 * A compiled tree with independent, preallocated memory for each entity.
 *
 * @example
 * ```ts
 * import { bt, createBehaviorTree, type BehaviorTree } from 'gameable';
 * const tree: BehaviorTree<null> = createBehaviorTree(bt.wait(1));
 * tree.tick(null, 0, 1 / 60);
 * ```
 */
export interface BehaviorTree<C> {
  /**
   * Tick once per fixed step for this entity. Game callbacks must not allocate.
   *
   * @param ctx The game's context.
   * @param entity An integer in [0, maxEntities).
   * @param dt Fixed-step seconds.
   * @returns The root status.
   */
  tick(ctx: C, entity: number, dt: number): BtStatus;
  /**
   * Forget all timers, memory and stamps for this entity.
   *
   * @param entity An integer in [0, maxEntities).
   * @returns Nothing.
   */
  reset(entity: number): void;
  /** Number of node occurrences in the compiled tree. */
  readonly nodeCount: number;
}

/**
 * Compile descriptions once; tick and reset use only preallocated storage.
 *
 * Each entity has its own tick counter. Before a previously running node runs,
 * if its last-ticked stamp is older than the previous tick, its entire subtree
 * is reset. Thus skipping a branch for even one tick interrupts it; resetting
 * is lazy until re-entry. Completed nodes reset their own memory immediately.
 * Calls recurse only to the description's depth. Do not re-enter the same tree
 * from a leaf. Reusing a description creates independent node occurrences.
 *
 * @param root The stateless tree description.
 * @param options Capacity; maxEntities defaults to 4096.
 * @param options.maxEntities Maximum number of entities; defaults to 4096.
 * @returns A tree with independent per-entity state; invalid entity ids throw RangeError.
 * @example
 * ```ts
 * import { bt, createBehaviorTree } from 'gameable';
 * const tree = createBehaviorTree(bt.wait<null>(0.5), { maxEntities: 200 });
 * tree.tick(null, 10, 1 / 60);
 * tree.reset(10);
 * ```
 */
export function createBehaviorTree<C>(
  root: BtNode<C>,
  options?: { maxEntities?: number },
): BehaviorTree<C> {
  const maxEntities = options?.maxEntities ?? 4096;
  if (!Number.isInteger(maxEntities) || maxEntities <= 0) {
    throw new RangeError('maxEntities must be a positive integer');
  }
  const nodes: Description<C>[] = [];
  const ends: number[] = [];
  /**
   * Flatten a description and record the end of its subtree.
   *
   * @param node The description to append.
   */
  function flatten(node: BtNode<C>): void {
    const index = nodes.length;
    const data = node[description];
    nodes.push(data);
    for (const child of data.children ?? []) flatten(child);
    ends[index] = nodes.length;
  }
  flatten(root);
  const nodeCount = nodes.length;
  const kinds = new Uint8Array(nodeCount);
  const firstChild = new Int32Array(nodeCount);
  const childCount = new Int32Array(nodeCount);
  const subtreeEnd = new Int32Array(ends);
  const durations = new Float64Array(nodeCount);
  const checks: (BtCheck<C> | undefined)[] = [];
  const actions: (BtLeaf<C> | undefined)[] = [];
  for (let i = 0; i < nodeCount; i += 1) {
    const node = nodes[i];
    kinds[i] = node.kind;
    firstChild[i] = i + 1;
    childCount[i] = node.children?.length ?? 0;
    durations[i] = node.seconds ?? 0;
    checks[i] = node.check;
    actions[i] = node.run;
  }
  const slots = maxEntities * nodeCount;
  const memory = new Int32Array(slots);
  const elapsed = new Float64Array(slots);
  const running = new Uint8Array(slots);
  const stamps = new Uint32Array(slots);
  const ticks = new Uint32Array(maxEntities);

  /**
   * Validate an entity id against the reserved capacity.
   *
   * @param entity The entity id to validate.
   */
  function validate(entity: number): void {
    if (!Number.isInteger(entity) || entity < 0 || entity >= maxEntities) {
      throw new RangeError(
        `Entity must be an integer in [0, ${String(maxEntities)}); maxEntities is ${String(maxEntities)}`,
      );
    }
  }

  /**
   * Clear the state of a contiguous subtree for one entity.
   *
   * @param base The entity's state offset.
   * @param start First node to clear.
   * @param end Exclusive end of the subtree.
   */
  function clear(base: number, start: number, end: number): void {
    for (let i = base + start; i < base + end; i += 1) {
      memory[i] = 0;
      elapsed[i] = 0;
      running[i] = 0;
      stamps[i] = 0;
    }
  }

  /**
   * Evaluate a node using the entity's preallocated state.
   *
   * @param ctx The game's context.
   * @param entity The entity being ticked.
   * @param dt Fixed-step seconds.
   * @param node The compiled node index.
   * @param stamp The entity's current tick counter.
   * @returns The node's current status.
   */
  function visit(ctx: C, entity: number, dt: number, node: number, stamp: number): BtStatus {
    const base = entity * nodeCount;
    const slot = base + node;
    if (running[slot] && stamps[slot] !== stamp - 1) {
      clear(base, node, subtreeEnd[node]);
    }
    stamps[slot] = stamp;
    const kind = kinds[node];
    let result: BtStatus = BtStatus.Success;
    if (kind === Kind.Condition) {
      const check = checks[node];
      if (check === undefined) throw new TypeError('Condition node has no guard');
      result = check(ctx, entity) ? BtStatus.Success : BtStatus.Failure;
    } else if (kind === Kind.Action) {
      const action = actions[node];
      if (action === undefined) throw new TypeError('Action node has no callback');
      result = action(ctx, entity, dt);
    } else if (kind === Kind.Wait) {
      elapsed[slot] = elapsed[slot] + dt;
      result = elapsed[slot] >= durations[node] ? BtStatus.Success : BtStatus.Running;
    } else if (kind === Kind.Not) {
      result = visit(ctx, entity, dt, firstChild[node], stamp);
      if (result !== BtStatus.Running) {
        result = result === BtStatus.Success ? BtStatus.Failure : BtStatus.Success;
      }
    } else {
      let child = kind === Kind.Memory && running[slot] ? memory[slot] : firstChild[node];
      if (kind === Kind.Selector) result = BtStatus.Failure;
      // Preorder makes each subtree contiguous; jump over it to its next sibling.
      const end = childCount[node] === 0 ? child : subtreeEnd[node];
      while (child < end) {
        result = visit(ctx, entity, dt, child, stamp);
        if (kind === Kind.Selector ? result !== BtStatus.Failure : result !== BtStatus.Success) {
          if (kind === Kind.Memory && result === BtStatus.Running) memory[slot] = child;
          break;
        }
        child = subtreeEnd[child];
      }
    }
    running[slot] = result === BtStatus.Running ? 1 : 0;
    if (result !== BtStatus.Running) {
      memory[slot] = 0;
      elapsed[slot] = 0;
    }
    return result;
  }

  return {
    nodeCount,
    tick(ctx, entity, dt) {
      validate(entity);
      let previous = ticks[entity];
      if (previous === 0xffffffff) {
        // Rebase before Uint32 wrap, preserving only the immediately previous tick.
        const base = entity * nodeCount;
        for (let i = base; i < base + nodeCount; i += 1) {
          if (stamps[i] === previous) stamps[i] = 1;
          else {
            stamps[i] = 0;
            running[i] = 0;
            memory[i] = 0;
            elapsed[i] = 0;
          }
        }
        previous = 1;
      }
      const stamp = previous + 1;
      ticks[entity] = stamp;
      return visit(ctx, entity, dt, 0, stamp);
    },
    reset(entity) {
      validate(entity);
      clear(entity * nodeCount, 0, nodeCount);
      ticks[entity] = 0;
    },
  };
}
