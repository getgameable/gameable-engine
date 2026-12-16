import type { GameplayPart } from '../gameplay/steps';
import { getMaxEntities, type Query } from '../ecs';
import { createDamage } from '../gameplay/damage';
import { createTriggers } from '../gameplay/triggers';
import { requireRuntime } from '../state';
import { updateAttachment, type ActorAttachment } from './attachment';
import { containsActorPoint, overlapEvent } from './overlaps';
import type { LiveActor } from './handle';
import type { LevelFile } from './level';

/**
 * Heterogeneous actor record, with generic hook types erased internally.
 *
 * @example const record: AnyActor = handle;
 */
export type AnyActor = LiveActor<object>;
/**
 * A guest's actor tables and preallocated gameplay parts.
 *
 * @returns The current guest actor tables, or undefined when creation is disabled.
 * @example const state = actorState();
 */
export class ActorState {
  readonly parts = new Map<string, GameplayPart>();
  readonly allQuery: AnyActor[] = [];
  readonly list: AnyActor[] = [];
  readonly byEntity = new Map<number, AnyActor>();
  readonly classQueries = new Map<object, AnyActor[]>();
  readonly tagQueries = new Map<string, AnyActor[]>();
  readonly links = new Map<number, ActorAttachment>();
  readonly volumes: number[] = [];
  readonly watch = new Uint8Array(getMaxEntities());
  readonly damage = createDamage();
  readonly triggers = createTriggers({
    compactSnapshot: true,
    capacity: getMaxEntities(),
    watchCapacity: getMaxEntities(),
    contains: (v, e) => containsActorPoint(this, v, e),
    onEnter: (ctx, v, e) => {
      overlapEvent(this, ctx, v, e, true);
    },
    onExit: (ctx, v, e) => {
      overlapEvent(this, ctx, v, e, false);
    },
  });
  /** The levels the game declares, and the loaded one (`levels.ts`). */
  readonly levels: { declared: Map<string, LevelFile>; current: string | null } = {
    declared: new Map(),
    current: null,
  };
  playerQuery: Query | null = null;
  nextId = 1;
  stepping = false;
  limit = 0;
  attachStamp = 1;
  readonly updateLink = (link: ActorAttachment): void => {
    updateAttachment(this, link);
  };
}
const states = new WeakMap<object, ActorState>();
/**
 * Resolve the current guest's actor state, creating it only when requested.
 *
 * @param create Whether to allocate tables when absent.
 * @returns The current guest actor tables, or undefined when creation is disabled.
 * @example const state = actorState();
 */
export function actorState(create?: true): ActorState;
export function actorState(create: false): ActorState | undefined;
export function actorState(create = true): ActorState | undefined {
  const rt = requireRuntime();
  let state = states.get(rt);
  if (!state && create) {
    state = new ActorState();
    states.set(rt, state);
  }
  return state;
}
/**
 * Reset runtime tables without removing class declarations.
 *
 * @example resetActorRuntime();
 */
export function resetActorRuntime(): void {
  const rt = requireRuntime();
  const old = states.get(rt);
  if (old) for (const actor of old.list) actor.alive = false;
  states.delete(rt);
}

/**
 * Register a guest-local part for automatic actor snapshot composition. Register during init.
 *
 * @param name Unique guest-local part key.
 * @param part Snapshot lifecycle implementation.
 * @example registerActorPart('inventory', bags);
 */
export function registerActorPart(name: string, part: GameplayPart): void {
  const parts = actorState().parts;
  if (parts.has(name) && parts.get(name) !== part) throw new Error(`Duplicate actor part: ${name}`);
  parts.set(name, part);
}

/**
 * Invalidate actor identity before a raw prefab despawn can recycle its ECS slot.
 *
 * @param entity Entity being removed.
 * @example invalidateActorEntity(entity);
 */
export function invalidateActorEntity(entity: number): void {
  const state = actorState(false);
  const actor = state?.byEntity.get(entity);
  if (!actor) return;
  if (actor.entity === entity) {
    actor.rememberTransform();
    actor.alive = false;
  }
  state?.byEntity.delete(entity);
}
