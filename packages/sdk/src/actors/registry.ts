import { resolveActorName } from './deprecatedNames';
import { lowerCollision } from '../collision/lower';
import { validatePropMeta } from './metadata';
import { Actor } from '../ecs';
import type { CollisionLayers } from '../types';
import { prefab, type BodySpec } from '../prefab';
import type { ActorClass, ActorSpec } from './types';

const registry = new Map<string, ActorClass>();

/**
 * Define a unique actor class, validating its component graph immediately.
 * `lifeSpan` sets an engine-owned lifespan in seconds, after which the actor is destroyed;
 * omit it or use zero for an actor that lives until explicitly destroyed.
 *
 * @param name Unique class name or instance lookup name.
 * @param spec Default components, properties and hooks.
 * @returns The registered actor class.
 * @example const Marker = defineActor('Marker', { components: { root: scene() } });
 */
export function defineActor<P extends object = Record<string, unknown>>(
  name: string,
  spec: ActorSpec<P>,
): ActorClass<P> {
  if (!name || registry.has(name)) throw new Error(`Duplicate or empty actor class: ${name}`);
  for (const [key, meta] of Object.entries(spec.propsMeta ?? {})) {
    if (!Object.hasOwn(spec.props ?? {}, key)) throw new Error(`Unknown propsMeta prop: ${key}`);
    validatePropMeta(key, (spec.props as Record<string, unknown>)[key], meta);
  }
  if (!Object.hasOwn(spec.components, 'root'))
    throw new Error('Actor needs exactly one root component');
  const order: string[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  /**
   *
   * Visit parents first, rejecting missing nodes and cycles.
   *
   * @param key Component name to visit.
   */
  function visit(key: string): void {
    if (visited.has(key)) return;
    if (visiting.has(key)) throw new Error('Actor component attachment cycle');
    if (!Object.hasOwn(spec.components, key)) throw new Error(`Unknown actor component: ${key}`);
    visiting.add(key);
    const c = spec.components[key];
    if (key === 'root') {
      if (c.attach !== undefined) throw new Error('Actor root cannot attach to a component');
    } else {
      if (c.body === 'dynamic') throw new Error('Dynamic bodies are only allowed on the root');
      visit(c.attach ?? 'root');
    }
    if (c.body && (c.collision === 'overlap' || c.collision === 'none'))
      throw new Error('body requires blocking collision');
    if (c.dims?.some((v) => !Number.isFinite(v) || v < 0))
      throw new Error('Invalid actor shape dimensions');
    visiting.delete(key);
    visited.add(key);
    order.push(key);
  }
  for (const key of Object.keys(spec.components)) visit(key);
  const prefabs: Record<string, ReturnType<typeof prefab>> = Object.create(null) as Record<
    string,
    ReturnType<typeof prefab>
  >;
  for (const key of order) {
    const c = spec.components[key];
    const collision =
      c.collision === 'block' || c.collision === 'overlap' || c.collision === 'none'
        ? undefined
        : c.collision;
    if (c.kind === 'mesh' && collision !== undefined && c.fit === undefined)
      throw new Error(
        "mesh collision needs a fit: mesh(asset, { fit: 'box' }) builds the body from the model, or give the actor a box(), sphere() or capsule() body component with this collision",
      );
    const fields = collision === undefined ? undefined : lowerCollision(collision);
    // CPU trigger volumes are for pure overlap declarations. A query-only mixed
    // body is also a Jolt sensor, but only its companion owns overlap responses.
    const overlapSensor = fields
      ? Object.keys(fields.overlapMask).length > 0 &&
        Object.keys(fields.mask).every((key) => fields.overlapMask[key as keyof CollisionLayers])
      : c.collision === 'overlap';
    let body: BodySpec | undefined;
    if (
      c.kind === 'character' ||
      ((c.kind === 'box' || c.kind === 'sphere' || c.kind === 'capsule') &&
        (c.collision ?? 'block') !== 'none')
    ) {
      body = {
        shape: c.kind === 'character' ? 'capsule' : c.kind,
        dims: c.dims,
        kind:
          c.kind === 'character'
            ? 'character'
            : c.body === 'dynamic'
              ? 'dynamic'
              : c.body === 'kinematic'
                ? 'kinematic'
                : 'fixed',
        mass: c.mass,
        layer: c.layer,
        mask: c.mask,
        collision,
        flags: {
          sensor: overlapSensor,
          reportContacts: c.reportHits === true,
          ccd: c.ccd === true,
        },
      };
    } else if (c.kind === 'mesh' && c.fit !== undefined && (c.collision ?? 'block') !== 'none') {
      // The page fits this body to the mesh's own model; `dims` stands in until then.
      body = {
        shape: c.fit,
        dims: c.dims,
        kind: c.body === 'dynamic' ? 'dynamic' : c.body === 'kinematic' ? 'kinematic' : 'fixed',
        mass: c.mass,
        layer: c.layer,
        mask: c.mask,
        collision,
        fit: true,
        flags: {
          sensor: overlapSensor,
          reportContacts: c.reportHits === true,
          ccd: c.ccd === true,
        },
      };
    }
    // A `collision: 'none'` primitive has no body, but it is still a shape the
    // page should draw.
    const placeholder =
      body === undefined && (c.kind === 'box' || c.kind === 'sphere' || c.kind === 'capsule')
        ? { shape: c.kind, dims: c.dims }
        : undefined;
    prefabs[key] = prefab({
      asset: c.asset,
      body,
      placeholder,
      scale: c.scale,
      health: key === 'root' ? spec.health : undefined,
      components: key === 'root' ? [Actor] : undefined,
    });
  }
  const cls: ActorClass<P> = Object.freeze({ name, spec, order, prefabs });
  registry.set(name, cls);
  return cls;
}
/**
 * Look up a class by its unique name, or return null.
 *
 * @param name Unique class name or instance lookup name.
 * @returns The matching class, or null.
 * @example const cls = actorClass('Crate');
 */
export function actorClass(name: string): ActorClass | null {
  return registry.get(resolveActorName(name)) ?? null;
}
/**
 * Clear actor declarations for isolated tests.
 *
 * @example resetActorRegistry();
 */
export function resetActorRegistry(): void {
  registry.clear();
}

/**
 * List registered class names for level diagnostics.
 *
 * @returns Names in declaration order.
 * @example const known = actorClassNames();
 */
export function actorClassNames(): string[] {
  return [...registry.keys()];
}

const premade = new WeakSet<ActorClass>();
/**
 * Mark an engine declaration without inheriting provenance through spec spreads.
 *
 * @param cls Engine class.
 * @example markPremadeActor(PlayerStart);
 */
export function markPremadeActor(cls: ActorClass): void {
  premade.add(cls);
}
/**
 * Check engine provenance.
 *
 * @param cls Registered class.
 * @returns Whether it is engine supplied.
 * @example const premade = isPremadeActor(PlayerStart);
 */
export function isPremadeActor(cls: ActorClass): boolean {
  return premade.has(cls);
}
