import { resolveComponentName } from './deprecatedNames';
import type { PropMeta } from './metadata';

/**
 * JSON-safe metadata for a reusable component factory. Callback parameters are listed as events.
 *
 * @example const entry: ComponentCatalogEntry = { name: 'scene', description: 'Transform.', options: {} };
 */
export interface ComponentCatalogEntry {
  name: string;
  description: string;

  options: Record<string, PropMeta>;
  events?: readonly { name: string; description: string }[];
}
/**
 * Versioned component factory descriptions in registration order.
 *
 * @example const catalog: ComponentCatalog = componentCatalog();
 */
export interface ComponentCatalog {
  catalogVersion: 1;
  components: ComponentCatalogEntry[];
}
const descriptions = new Map<string, ComponentCatalogEntry>();
/**
 * Register metadata beside a component factory.
 *
 * @param entry Factory description.
 * @example describeComponent({ name: "custom", description: "Custom part.", options: {} });
 */
export function describeComponent(entry: ComponentCatalogEntry): void {
  if (descriptions.has(entry.name)) throw new Error(`Duplicate component metadata: ${entry.name}`);
  descriptions.set(entry.name, entry);
}
/**
 * Describe loaded component factories as detached JSON data.
 *
 * @returns Versioned component catalog.
 * @example const json = JSON.stringify(componentCatalog());
 */
export function componentCatalog(): ComponentCatalog {
  return JSON.parse(
    JSON.stringify({ catalogVersion: 1, components: [...descriptions.values()] }),
  ) as ComponentCatalog;
}

/**
 * Look up a component factory description, including deprecated names.
 *
 * @param name Component factory name.
 * @returns Detached description, or null when unknown.
 * @example const description = componentDescription('cameraArm');
 */
export function componentDescription(name: string): ComponentCatalogEntry | null {
  const entry = descriptions.get(resolveComponentName(name));
  return entry ? (JSON.parse(JSON.stringify(entry)) as ComponentCatalogEntry) : null;
}
