import { actorClass, actorClassNames, isPremadeActor } from './registry';
import type { ActorComponent } from './components';
import { propType, type PropMeta } from './metadata';

/**
 * A detached JSON property default and its authoring metadata.
 *
 * @example const prop: CatalogProp = { default: 2, description: 'Reach.', type: 'number' };
 */
export interface CatalogProp extends PropMeta {
  default: unknown;
}
/**
 * One registered actor's authoring surface.
 *
 * @example const entry: ActorCatalogEntry = actorCatalog().classes[0];
 */
export interface ActorCatalogEntry {
  name: string;
  category?: string;
  description?: string;

  props: Record<string, CatalogProp>;
  events: readonly { name: string; description: string }[];
  components: { name: string; kind: ActorComponent['kind'] }[];
  premade: boolean;
}
/**
 * Versioned actor descriptions in class registration order.
 *
 * @example const catalog: ActorCatalog = actorCatalog();
 */
export interface ActorCatalog {
  catalogVersion: 1;
  classes: ActorCatalogEntry[];
}
/**
 * Describe every registered actor without hooks, handles or mutable references.
 *
 * @returns Detached JSON-safe catalog in registry order.
 * @example const json = JSON.stringify(actorCatalog());
 */
export function actorCatalog(): ActorCatalog {
  const classes = actorClassNames().map((name) => {
    const cls = actorClass(name);
    if (!cls) throw new Error(`Actor disappeared from registry: ${name}`);
    const spec = cls.spec;
    const props: Record<string, CatalogProp> = {};
    for (const [key, value] of Object.entries(spec.props ?? {})) {
      const meta = spec.propsMeta?.[key];
      props[key] = {
        default: value,
        description: '',
        ...meta,
        type: meta?.type ?? (meta?.oneOf ? undefined : propType(value)),
      };
    }
    return {
      name,
      category: spec.category,
      description: spec.description,

      props,
      events: spec.events ?? [],
      components: cls.order.map((name) => ({ name, kind: spec.components[name].kind })),
      premade: isPremadeActor(cls),
    };
  });
  return JSON.parse(JSON.stringify({ catalogVersion: 1, classes })) as ActorCatalog;
}
