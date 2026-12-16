import type { ComponentCatalogEntry } from '../actors/componentCatalog';
import type { PropMeta } from '../actors/metadata';

/**
 * Factory option hints, including callback signatures and actual defaults.
 * Omitted defaults mean required options or optional callbacks without a default.
 *
 * @example const option: ModuleOptionMeta = { type: 'number', description: 'Slots.', min: 0 };
 */
export interface ModuleOptionMeta extends Omit<PropMeta, 'type' | 'items' | 'fields'> {
  type?: PropMeta['type'] | 'function';
  default?: string | number | boolean;
  items?: ModuleOptionMeta;
  fields?: Record<string, ModuleOptionMeta>;
}

/**
 * Authoring metadata registered beside a gameplay factory.
 *
 * @example const entry: ModuleDescription = { name: 'custom', category: 'gameplay', description: 'Custom helper.' };
 */
export interface ModuleDescription {
  name: string;
  category: string;
  description: string;
  aliases?: readonly string[];
  options?: Record<string, ModuleOptionMeta>;
  events?: ComponentCatalogEntry['events'];
  example?: string;
}

/**
 * A detached gameplay factory entry with its public import source.
 *
 * @example const entry: ModuleCatalogEntry = moduleCatalog().modules[0];
 */
export interface ModuleCatalogEntry extends ModuleDescription {
  kind: 'module';
  aliases: readonly string[];
  options: Record<string, ModuleOptionMeta>;
  events: NonNullable<ComponentCatalogEntry['events']>;
  example: string;
  import: 'gameable';
}

/**
 * Gameplay factory metadata in registration order.
 *
 * @example const catalog: ModuleCatalog = moduleCatalog();
 */
export interface ModuleCatalog {
  modules: ModuleCatalogEntry[];
}

const descriptions = new Map<string, ModuleDescription>();

/**
 * Register metadata beside a gameplay factory.
 *
 * @param entry Factory description.
 * @example describeModule({ name: 'custom', category: 'gameplay', description: 'Custom helper.' });
 */
export function describeModule(entry: ModuleDescription): void {
  if (descriptions.has(entry.name)) throw new Error(`Duplicate module metadata: ${entry.name}`);
  descriptions.set(entry.name, entry);
}

/**
 * Describe loaded gameplay factories as detached JSON data.
 *
 * @returns Gameplay module catalog.
 * @example const json = JSON.stringify(moduleCatalog());
 */
export function moduleCatalog(): ModuleCatalog {
  return JSON.parse(
    JSON.stringify({
      modules: [...descriptions.values()].map((entry) => ({
        ...entry,
        kind: 'module',
        aliases: entry.aliases ?? [],
        options: entry.options ?? {},
        events: entry.events ?? [],
        example: entry.example ?? '',
        import: 'gameable',
      })),
    }),
  ) as ModuleCatalog;
}
