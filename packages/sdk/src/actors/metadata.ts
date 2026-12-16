/**
 * Authoring hints and constraints for one property; omitted type is inferred from its default.
 *
 * @example const meta: PropMeta = { description: 'Reach.', min: 0, unit: 'metres' };
 */
export interface PropMeta {
  description: string;
  /** Shared reference table; actor-specific differences remain documented on the actor. */
  group?: string;
  type?: 'number' | 'string' | 'boolean' | 'vec3' | 'color' | 'array' | 'object' | 'enum';
  /** Accept null in addition to the described shape. */
  nullable?: boolean;
  /** Restrict a boolean branch to one literal value. */
  const?: boolean;
  /** Allow this field to be omitted from a fixed-shape object. */
  optional?: boolean;
  items?: PropMeta;
  fields?: Record<string, PropMeta>;
  oneOf?: readonly PropMeta[];
  min?: number;
  max?: number;
  unit?: string;
  values?: readonly string[];
}

/**
 * Infer a metadata type from a JSON default.
 *
 * @param value Default value.
 * @returns Its type.
 * @example const type = propType(2);
 */
export function propType(value: unknown): NonNullable<PropMeta['type']> {
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean')
    return typeof value as 'number' | 'string' | 'boolean';
  return 'object';
}

/**
 * Validate authored constraints against a default.
 *
 * @param name Property name.
 * @param value Default.
 * @param meta Metadata.
 * @example validatePropMeta("reach", 2, { description: "Reach.", min: 0 });
 */
export function validatePropMeta(name: string, value: unknown, meta: PropMeta): void {
  validateShape(name, meta);
  if (!matches(value, meta)) throw new Error(`Invalid propsMeta type/default or bounds: ${name}`);
}

/**
 * Validate constraints even in union branches that the default does not select.
 *
 * @param name Property path.
 * @param meta Shape metadata.
 */
function validateShape(name: string, meta: PropMeta): void {
  if (meta.group !== undefined && (typeof meta.group !== 'string' || !meta.group.trim()))
    throw new Error(`Invalid propsMeta group: ${name}`);
  const type = meta.type ?? (meta.fields ? 'object' : meta.items ? 'array' : undefined);
  if (
    meta.values !== undefined &&
    ((type !== 'enum' && type !== 'string') ||
      !meta.values.length ||
      meta.values.some((v) => typeof v !== 'string'))
  )
    throw new Error(`Invalid propsMeta values: ${name}`);
  if (
    (meta.min !== undefined || meta.max !== undefined) &&
    ((type !== undefined && type !== 'number' && type !== 'vec3' && type !== 'color') ||
      (meta.min !== undefined && !Number.isFinite(meta.min)) ||
      (meta.max !== undefined && !Number.isFinite(meta.max)) ||
      (meta.min !== undefined && meta.max !== undefined && meta.min > meta.max))
  )
    throw new Error(`Invalid propsMeta bounds: ${name}`);
  if (meta.items) {
    if (type !== 'array') throw new Error(`Invalid propsMeta items: ${name}`);
    validateShape(`${name}[]`, meta.items);
  }
  if (meta.fields) {
    if (type !== 'object') throw new Error(`Invalid propsMeta fields: ${name}`);
    for (const [key, field] of Object.entries(meta.fields)) validateShape(`${name}.${key}`, field);
  }
  if (meta.oneOf) {
    if (!meta.oneOf.length) throw new Error(`Invalid propsMeta oneOf: ${name}`);
    for (const branch of meta.oneOf) validateShape(name, branch);
  }
}

/**
 * Match a JSON value recursively, including finite numeric and per-channel bounds.
 *
 * @param value Default value.
 * @param meta Shape metadata.
 * @returns Whether the value satisfies the shape.
 */
function matches(value: unknown, meta: PropMeta): boolean {
  if (meta.const !== undefined && value !== meta.const) return false;
  if (value === null) return meta.nullable === true;
  if (value === undefined) return meta.optional === true;
  if (meta.oneOf && meta.oneOf.filter((branch) => matches(value, branch)).length !== 1)
    return false;
  const type =
    meta.type ??
    (meta.fields
      ? 'object'
      : meta.items
        ? 'array'
        : meta.values
          ? 'enum'
          : meta.oneOf
            ? undefined
            : propType(value));
  if (
    (meta.min !== undefined || meta.max !== undefined) &&
    type !== 'number' &&
    type !== 'vec3' &&
    type !== 'color'
  )
    return false;
  const bounded = (n: unknown): boolean =>
    typeof n === 'number' &&
    Number.isFinite(n) &&
    (meta.min === undefined || n >= meta.min) &&
    (meta.max === undefined || n <= meta.max);
  if (type === 'vec3' || type === 'color') {
    const channels = Array.isArray(value)
      ? value
      : type === 'vec3' && typeof value === 'object'
        ? ['x', 'y', 'z'].map((key) => (value as Record<string, unknown>)[key])
        : [];
    return (
      channels.length === 3 &&
      channels.every(
        (n) => bounded(n) && (type !== 'color' || (typeof n === 'number' && n >= 0 && n <= 1)),
      )
    );
  }
  if (type === 'number') return bounded(value);
  if (type === 'enum' || meta.values)
    return typeof value === 'string' && !!meta.values?.includes(value);
  if (type === 'array') {
    const items = meta.items;
    return Array.isArray(value) && (!items || value.every((item) => matches(item, items)));
  }
  if (type === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) return false;
    const fields = meta.fields;
    if (!fields) return true;
    const record = value as Record<string, unknown>;
    return (
      Object.keys(record).every((key) => Object.hasOwn(fields, key)) &&
      Object.entries(fields).every(([key, field]) =>
        Object.hasOwn(record, key) ? matches(record[key], field) : field.optional === true,
      )
    );
  }
  return type === undefined || typeof value === type;
}
