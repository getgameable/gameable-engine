import '../../save';
import type { GameContext } from '../../../defineGame';
import type { BehaviorTree } from '../../../ai/behaviorTree';
import { createNavGrid } from '../../../nav/navGrid';
import type { NavGrid } from '../../../nav/types';
import { requireRuntime } from '../../../state';
import { registerGameplayPart } from '../../../gameplay/registry';
import { actors } from '../../query';
import { pawnOf } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import type { NavigationBoundsProps } from '../world/NavigationBounds';
import { aiState } from './aiState';
import type { NavigationLinkProps } from '../world/NavigationLink';
import type { NavigationModifierProps } from '../world/NavigationModifier';

interface NavigationState {
  grid: NavGrid | null;
  ready: boolean;
  elapsed: number;
  retry: number;
  frame: number;
  flat: boolean;
  obstacles: Map<ActorHandle, number>;
  navLinks: Map<ActorHandle, number>;
}
const linkOptions = { bidirectional: true, cost: 0, startY: 0, endY: 0 };
const worlds = new WeakMap<object, NavigationState>();
const trees = new WeakMap<ActorHandle, { tree: BehaviorTree<GameContext>; pawn: number }>();

/**
 * Initialize navigation bookkeeping during spawn, never in a steady step.
 *
 * @example prepareNavigation();
 */
export function prepareNavigation(): void {
  const rt = requireRuntime();
  if (!worlds.has(rt))
    worlds.set(rt, {
      grid: null,
      ready: false,
      elapsed: 0,
      retry: 0,
      frame: -1,
      flat: false,
      obstacles: new Map(),
      navLinks: new Map(),
    });
}

/**
 * The shared grid covers the axis-aligned union of bounds volumes; the first supplies tuning.
 * Returns null until the first bounds volume steps. Rotations do not rotate the grid.
 *
 * @example const grid = navigationOf();
 */
export function navigationOf(): NavGrid | null {
  return worlds.get(requireRuntime())?.grid ?? null;
}

/**
 * Whether flat ground or a successful physics bake is available.
 *
 * @example if (navigationReady()) moveTo(ctx, ai, goal);
 */
export function navigationReady(): boolean {
  return worlds.get(requireRuntime())?.ready ?? false;
}

/**
 * Invalidate the union when a volume is spawned or removed.
 *
 * @example invalidateNavigation();
 */
export function invalidateNavigation(): void {
  const state = worlds.get(requireRuntime());
  if (!state) return;
  releaseObstacles(state);
  state.grid = null;
  state.ready = false;
  state.frame = -1;
  state.elapsed = state.retry = 0;
}

/**
 * Build once after init commands reach physics; retry empty physics bakes for ten seconds.
 * Construction/baking is an explicit one-time allocation; steady queries reuse grid storage.
 *
 * @param ctx
 * @example stepNavigation(ctx);
 */
export function stepNavigation(ctx: GameContext): void {
  const state = worlds.get(requireRuntime());
  if (!state || ctx.net.role === 'client' || state.frame === ctx.frame) return;
  state.frame = ctx.frame;
  if (!state.grid) buildUnion(state);
  const grid = state.grid;
  if (!grid || state.ready) return;
  state.elapsed += ctx.dt;
  state.retry -= ctx.dt;
  if (!state.flat && state.elapsed >= 10 - 1e-6) {
    grid.buildFlat();
    state.ready = state.flat = true;
    requireRuntime().host.log(
      'warn',
      'Navigation physics bake was empty for 10 seconds; using flat ground.',
    );
    return;
  }
  if (state.retry > 1e-6) return;
  state.retry = 1;
  if (state.flat) {
    grid.buildFlat();
    state.ready = true;
  } else if (grid.buildFromPhysics() > 0) state.ready = true;
}

/**
 * Release the modifier's obstacle exactly once (zero is a valid obstacle id).
 *
 * @param actor
 * @example removeNavigationModifier(volume);
 */
export function removeNavigationModifier(actor: ActorHandle): void {
  const state = worlds.get(requireRuntime());
  const id = state?.obstacles.get(actor);
  if (id === undefined || !state) return;
  if (id < 0) state.grid?.removeCostArea(-id - 1);
  else state.grid?.removeObstacle(id);
  state.obstacles.delete(actor);
}

/**
 * Add modifiers after a grid exists, including modifiers spawned before the bounds.
 *
 * @param actor
 * @example stepNavigationModifier(self);
 */
export function stepNavigationModifier(actor: ActorHandle): void {
  const state = worlds.get(requireRuntime());
  if (!state?.grid || state.obstacles.has(actor)) return;
  const p = actor.position;
  const h = (actor.props as NavigationModifierProps).halfExtents;
  const props = actor.props as NavigationModifierProps;
  const costly = props.areaClass === 'costly';
  const id = costly
    ? state.grid.addCostArea(p.x, p.z, h[0], h[2], Math.max(1, props.cost))
    : state.grid.addObstacle(p.x, p.z, h[0], h[2]);
  if (id >= 0) state.obstacles.set(actor, costly ? -id - 1 : id);
}

/**
 * Register a living proxy after the shared grid exists; pooled options preserve authored heights.
 *
 * @param actor Proxy to register.
 * @example stepNavigationLink(self);
 */
export function stepNavigationLink(actor: ActorHandle): void {
  const state = worlds.get(requireRuntime());
  if (!state?.grid || state.navLinks.has(actor)) return;
  const p = actor.position,
    props = actor.props as NavigationLinkProps;
  linkOptions.bidirectional = props.bidirectional;
  linkOptions.cost = props.cost;
  linkOptions.startY = p.y;
  linkOptions.endY = p.y + props.end[1];
  const id = state.grid.addLink(p.x, p.z, p.x + props.end[0], p.z + props.end[2], linkOptions);
  if (id >= 0) state.navLinks.set(actor, id);
}

/**
 * Release the proxy's registered link exactly once.
 *
 * @param actor Proxy being removed.
 * @example removeNavigationLink(self);
 */
export function removeNavigationLink(actor: ActorHandle): void {
  const state = worlds.get(requireRuntime()),
    id = state?.navLinks.get(actor);
  if (!state || id === undefined) return;
  state.grid?.removeLink(id);
  state.navLinks.delete(actor);
}

/**
 * Tick a tree for the possessed pawn after controller movement on authority steps.
 * Trees are runtime resources; calling again replaces and resets the previous tree.
 * Restoring stops the tree because BehaviorTree has no snapshot API. The game must
 * run it again after restore, for example from the AI's restoreState hook or game code.
 *
 * @param ctx
 * @param ai
 * @param tree
 * @example runBehaviorTree(ctx, ai, createBehaviorTree(bt.wait(1)));
 */
export function runBehaviorTree(
  ctx: GameContext,
  ai: ActorHandle,
  tree: BehaviorTree<GameContext>,
): void {
  if (ctx.net.role === 'client' || !ai.alive) return;
  aiState(ai);
  stopBehaviorTree(ai);
  trees.set(ai, { tree, pawn: pawnOf(ai) });
}

/**
 * Stop and reset the pawn's tree state.
 *
 * @param ai
 * @example stopBehaviorTree(ai);
 */
export function stopBehaviorTree(ai: ActorHandle): void {
  const entry = trees.get(ai);
  if (!entry) return;
  trees.delete(ai);
  if (entry.pawn) entry.tree.reset(entry.pawn);
}

/**
 * Advance the controller's installed tree, resetting memory on possession changes.
 *
 * @param ai
 * @param ctx
 * @example stepBehaviorTree(ai, ctx);
 */
export function stepBehaviorTree(ai: ActorHandle, ctx: GameContext): void {
  const entry = trees.get(ai);
  if (!entry || !ai.alive || ctx.net.role === 'client') return;
  const pawn = pawnOf(ai);
  if (pawn !== entry.pawn) {
    if (entry.pawn) entry.tree.reset(entry.pawn);
    entry.pawn = pawn;
  }
  if (pawn && actors.of(pawn)) entry.tree.tick(ctx, pawn, ctx.dt);
}

/**
 * Remove every registered obstacle before replacing its grid.
 *
 * @param state
 */
function releaseObstacles(state: NavigationState): void {
  for (const id of state.obstacles.values()) {
    if (id < 0) state.grid?.removeCostArea(-id - 1);
    else state.grid?.removeObstacle(id);
  }
  for (const id of state.navLinks.values()) state.grid?.removeLink(id);
  state.navLinks.clear();
  state.obstacles.clear();
}

/**
 * Construct the axis-aligned union and install all living modifiers before AI can query.
 *
 * @param state
 */
function buildUnion(state: NavigationState): void {
  let minX = Infinity,
    minY = Infinity,
    minZ = Infinity;
  let maxX = -Infinity,
    maxY = -Infinity,
    maxZ = -Infinity;
  let first: NavigationBoundsProps | undefined;
  const list = actors.all();
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.state.navigationBounds) continue;
    const props = a.props as NavigationBoundsProps;
    first ??= props;
    const p = a.position,
      h = props.halfExtents;
    minX = Math.min(minX, p.x - h[0]);
    maxX = Math.max(maxX, p.x + h[0]);
    minY = Math.min(minY, p.y - h[1]);
    maxY = Math.max(maxY, p.y + h[1]);
    minZ = Math.min(minZ, p.z - h[2]);
    maxZ = Math.max(maxZ, p.z + h[2]);
  }
  if (!first) return;
  state.flat = first.build === 'flat';
  state.grid = createNavGrid({
    min: [minX, minZ],
    max: [maxX, maxZ],
    height: [minY, maxY],
    cellSize: first.cellSize,
    agentRadius: first.agentRadius,
    maxClimb: first.maxClimb,
    maxSlope: first.maxSlope,
  });
  for (let i = 0; i < list.length; i++)
    if (list[i].state.navigationModifier) stepNavigationModifier(list[i]);
  for (let i = 0; i < list.length; i++)
    if (list[i].state.navigationLink) stepNavigationLink(list[i]);
}

registerGameplayPart('actorNavigation', {
  reset() {
    const state = worlds.get(requireRuntime());
    if (state) releaseObstacles(state);
    worlds.delete(requireRuntime());
  },
  snapshot() {
    const state = worlds.get(requireRuntime());
    return state
      ? {
          elapsed: state.elapsed,
          retry: state.retry,
          flat: state.flat,
          ready: state.ready,
          built: state.grid !== null,
        }
      : null;
  },
  restore(value) {
    prepareNavigation();
    invalidateNavigation();
    const state = worlds.get(requireRuntime());
    if (!state) throw new Error('Navigation state was not prepared');
    if (value) {
      const saved = value as {
        elapsed: number;
        retry: number;
        flat: boolean;
        ready: boolean;
        built: boolean;
      };
      if (saved.built) buildUnion(state);
      state.elapsed = saved.elapsed;
      state.retry = saved.retry;
      state.flat = saved.flat;
      if (saved.ready && state.grid) {
        if (saved.flat) state.grid.buildFlat();
        else state.grid.buildFromPhysics();
        state.ready = true;
      }
    }
  },
});
