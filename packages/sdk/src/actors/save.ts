import { registerGameplayPart } from '../gameplay/registry';
import { entityExists, hasComponent, Actor } from '../ecs';
import type { GameplayPart } from '../gameplay/steps';
import { requireRuntime } from '../state';
import { LiveActor } from './handle';
import { actorClass } from './registry';
import { actorState, resetActorRuntime } from './state';
import type { ActorAttachment } from './attachment';
import type { ActorHandle, ActorSource, EndPlayReason } from './types';

/**
 * One actor as the snapshot header carries it. The page's editor reads these
 * rows (`peekSnapshotHeader`) to list actors with their names, classes, props
 * and sources.
 *
 * @example const row: ActorRow = { id: 1, entity: 2, class: 'Door', name: 'gate', props: {}, tags: [], components: { root: 2 }, begun: true, remaining: 0, pending: null };
 */
export interface ActorRow {
  id: number;
  entity: number;
  class: string;
  name: string;
  /** Present when a level file placed the actor. */
  source?: ActorSource;
  persist?: 'level' | 'session';
  props: object;
  state?: Record<string, unknown>;
  tags: string[];
  components: Record<string, number>;
  shapes?: Record<string, readonly number[]>;
  owner?: number;
  instigator?: number;
  begun: boolean;
  remaining: number;
  pending: EndPlayReason | null;
}
interface ActorSnapshot {
  parts?: Record<string, unknown>;
  nextId: number;
  references: ActorRow[];
  rows: ActorRow[];
  links: ActorAttachment[];
  volumes: number[];
  watch: number[];
  triggers: unknown;
  damage: unknown;
}
/**
 * Actor GameplayPart, automatically composed by defineGame.
 * The ECS snapshot owns transforms, Health, body handles and the Actor marker.
 *
 * @example const saved = actorRuntime.snapshot(); actorRuntime.restore(saved);
 */
export const actorRuntime: GameplayPart = {
  reset: resetActorRuntime,
  snapshot() {
    const state = actorState(false);
    if (!state) return null;
    return JSON.parse(
      JSON.stringify({
        parts: Object.fromEntries([...state.parts].map(([name, part]) => [name, part.snapshot()])),
        rows: state.list.map(actorRow),
        references: referencedDeadActors(state.list),
        nextId: state.nextId,
        links: [...state.links.values()].map((link) => ({ ...link, stamp: 0 })),
        volumes: state.volumes,
        watch: Array.from(state.watch),
        triggers: state.triggers.snapshot(),
        damage: state.damage.snapshot(),
      }),
    ) as unknown;
  },
  restore(value, options) {
    if (value === null || value === undefined) {
      resetActorRuntime();
      return;
    }
    if (typeof value !== 'object') throw new Error('Invalid actor snapshot');
    const s = { ...(value as ActorSnapshot) };
    const rt = requireRuntime();
    if (
      !Array.isArray(s.rows) ||
      !Array.isArray(s.references) ||
      !Number.isSafeInteger(s.nextId) ||
      s.nextId < 1 ||
      !Array.isArray(s.links) ||
      !Array.isArray(s.volumes) ||
      !Array.isArray(s.watch) ||
      s.watch.length !== actorState().watch.length
    )
      throw new Error('Invalid actor snapshot shape');
    // Migrate a copy: failed compatibility checks must not rewrite the supplied JSON.
    if (options?.crossBuild) {
      const migrate = (row: ActorRow): ActorRow => {
        const cls = actorClass(row.class);
        if (!cls || !isRecord(row.props)) throw new Error('Invalid actor snapshot reference');
        const props = JSON.parse(JSON.stringify(cls.spec.props ?? {})) as Record<string, unknown>;
        for (const key of Object.keys(props)) {
          if (!Object.hasOwn(row.props, key)) continue;
          const value = row.props[key];
          if (typeof value !== typeof props[key]) {
            // eslint-disable-next-line @typescript-eslint/only-throw-error
            throw {
              code: 'snapshot-version-mismatch',
              message: `Actor ${row.class}.${key} changed type`,
            };
          }
          props[key] = value;
        }
        return { ...row, props };
      };
      s.rows = s.rows.map(migrate);
      s.references = s.references.map(migrate);
    }
    const entities = new Set<number>();
    const roots = new Set<number>();
    for (const row of [...s.rows, ...s.references]) {
      if (
        !Number.isSafeInteger(row.id) ||
        row.id < 1 ||
        row.id >= s.nextId ||
        roots.has(row.id) ||
        !actorClass(row.class) ||
        !isRecord(row.props) ||
        !isRecord(row.components) ||
        !Array.isArray(row.tags)
      )
        throw new Error('Invalid actor snapshot reference');
      roots.add(row.id);
    }
    for (const row of s.rows) {
      const cls = actorClass(row.class);
      if (
        !cls ||
        !hasComponent(rt.world, row.entity, Actor) ||
        typeof row.name !== 'string' ||
        (row.source !== undefined && !isSource(row.source)) ||
        (row.persist !== undefined && !['level', 'session'].includes(row.persist)) ||
        !isRecord(row.props) ||
        !Array.isArray(row.tags) ||
        row.tags.some((t) => typeof t !== 'string') ||
        typeof row.begun !== 'boolean' ||
        !Number.isSafeInteger(row.remaining) ||
        row.remaining < 0 ||
        ![null, 'destroyed', 'lifeSpan', 'killZ', 'levelUnload'].includes(row.pending)
      )
        throw new Error('Invalid actor snapshot row');
      if (
        !isRecord(row.components) ||
        row.components.root !== row.entity ||
        Object.keys(row.components).length !== cls.order.length
      )
        throw new Error('Invalid actor snapshot components');
      for (const key of cls.order) {
        const e = row.components[key];
        if (!Number.isSafeInteger(e) || e < 1 || !entityExists(rt.world, e) || entities.has(e))
          throw new Error('Invalid actor snapshot entity');
        entities.add(e);
      }
    }
    const parents = new Map<number, number>();
    for (const link of s.links) {
      if (
        !entities.has(link.entity) ||
        !entities.has(link.parent) ||
        parents.has(link.entity) ||
        !Array.isArray(link.position) ||
        link.position.length !== 3 ||
        !Array.isArray(link.rotation) ||
        link.rotation.length !== 4 ||
        !Array.isArray(link.scale) ||
        link.scale.length !== 3 ||
        [...link.position, ...link.rotation, ...link.scale].some((n) => !Number.isFinite(n))
      )
        throw new Error('Invalid actor snapshot attachment');
      parents.set(link.entity, link.parent);
    }
    for (const e of parents.keys()) {
      const visited = new Set<number>();
      for (let p = e; p; p = parents.get(p) ?? 0) {
        if (visited.has(p)) throw new Error('Actor snapshot attachment cycle');
        visited.add(p);
      }
    }
    for (const row of [...s.rows, ...s.references]) {
      if (
        (row.owner !== undefined && !roots.has(row.owner)) ||
        (row.instigator !== undefined && !roots.has(row.instigator))
      )
        throw new Error('Invalid actor snapshot ownership');
    }
    if (
      s.watch.some((n) => n !== 0 && n !== 1) ||
      s.volumes.some((e) => e !== 0 && !entities.has(e))
    )
      throw new Error('Invalid actor snapshot overlap tables');
    const state = actorState();
    // Parts validate their own state before actor tables are rewritten.
    state.triggers.restore(s.triggers);
    state.damage.restore(s.damage);
    const old = new Map<number, LiveActor<object>>();
    for (const a of state.list) old.set(a.id, a);
    for (const a of state.list) a.alive = false;
    state.list.length = 0;
    state.byEntity.clear();
    state.links.clear();
    state.classQueries.clear();
    state.tagQueries.clear();
    const restored = new Map<number, LiveActor<object>>();
    for (const row of [...s.rows, ...s.references]) {
      const cls = actorClass(row.class);
      if (!cls) throw new Error('Unknown restored actor class');
      let a = old.get(row.id);
      if (!a || a.class !== cls || a.name !== row.name || a.persist !== (row.persist ?? 'level'))
        a = new LiveActor(
          row.entity,
          cls,
          {
            position: { x: 0, y: 0, z: 0 },
            name: row.name,
            source: row.source,
            persist: row.persist,
          },
          { ...row.components },
        );
      for (const key of Object.keys(a.props)) Reflect.deleteProperty(a.props, key);
      Object.assign(a.props, JSON.parse(JSON.stringify(row.props)) as object);
      for (const key of Object.keys(a.state)) Reflect.deleteProperty(a.state, key);
      Object.assign(a.state, JSON.parse(JSON.stringify(row.state ?? {})) as object);
      a.tags.clear();
      for (const tag of row.tags) a.tags.add(tag);
      a.id = row.id;
      a.alive = s.rows.includes(row);
      a.begun = row.begun;
      a.remaining = row.remaining;
      a.pending = row.pending;
      Object.assign(a.components, row.components);
      Object.assign(a.shapes, row.shapes ?? {});
      restored.set(row.id, a);
      if (a.alive) {
        state.list.push(a);
        let members = state.classQueries.get(cls);
        if (!members) {
          members = [];
          state.classQueries.set(cls, members);
        }
        members.push(a);
        for (const key of cls.order) state.byEntity.set(row.components[key], a);
      }
    }
    for (const row of [...s.rows, ...s.references]) {
      const a = restored.get(row.id);
      if (a) {
        a.owner = restored.get(row.owner ?? 0);
        a.instigator = restored.get(row.instigator ?? 0);
      }
    }
    for (const actor of state.list) actor.class.spec.restoreState?.(actor);
    for (const [name, value] of Object.entries(s.parts ?? {})) {
      const part = state.parts.get(name);
      if (!part) throw new Error(`Missing actor part: ${name}`);
      part.restore(value);
    }
    state.nextId = s.nextId;
    for (const link of s.links)
      state.links.set(link.entity, {
        ...link,
        position: [...link.position],
        rotation: [...link.rotation],
        scale: [...link.scale],
        stamp: 0,
      });
    state.volumes.length = 0;
    state.volumes.push(...s.volumes);
    state.watch.set(s.watch);
    state.playerQuery = null;
    state.attachStamp = 1;
    state.stepping = false;
  },
};

/**
 * Check JSON record fields before restoring actor tables.
 *
 * @returns Whether the value is a plain record.
 * @param value Snapshot value to validate.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
/**
 * Check a saved actor source: a level name and an entry index.
 *
 * @returns Whether the value is a well-formed source.
 * @param value Snapshot value to validate.
 */
function isSource(value: unknown): value is ActorSource {
  return (
    isRecord(value) &&
    typeof value.level === 'string' &&
    Number.isSafeInteger(value.entry) &&
    (value.entry as number) >= 0
  );
}
/**
 * Serialize actor metadata, using instance ids so recycled entities cannot alias owners.
 *
 * @returns The saved row or referenced instance id.
 * @param a Actor whose metadata is saved.
 */
function actorRow(a: LiveActor<object>): ActorRow {
  if (a.alive) a.class.spec.saveState?.(a);
  return {
    id: a.id,
    entity: a.entity,
    class: a.class.name,
    name: a.name,
    source: a.source,
    persist: a.persist,
    props: a.props,
    state: a.state,
    tags: [...a.tags],
    components: a.components,
    shapes: a.shapes,
    owner: referenceId(a.owner),
    instigator: referenceId(a.instigator),
    begun: a.begun,
    remaining: a.remaining,
    pending: a.pending,
  };
}
/**
 * Read the instance id of an actor handle created by this runtime.
 *
 * @returns The saved row or referenced instance id.
 * @param a Actor whose metadata is saved.
 */
function referenceId(a: ActorHandle | undefined): number | undefined {
  return a instanceof LiveActor ? a.id : undefined;
}
/**
 * Include destroyed owners still referenced by living actors, without retaining a history table.
 *
 * @returns Metadata for destroyed actors still referenced by living actors.
 * @param live Living actors in spawn order.
 */
function referencedDeadActors(live: LiveActor<object>[]): ActorRow[] {
  const visited = new Set<number>();
  const rows: ActorRow[] = [];
  const queue = [...live];
  for (let i = 0; i < queue.length; i++) {
    const a = queue[i];
    if (visited.has(a.id)) continue;
    visited.add(a.id);
    if (!a.alive) rows.push(actorRow(a));
    if (a.owner instanceof LiveActor) queue.push(a.owner as LiveActor<object>);
    if (a.instigator instanceof LiveActor) queue.push(a.instigator as LiveActor<object>);
  }
  return rows;
}

registerGameplayPart('actors', actorRuntime);
