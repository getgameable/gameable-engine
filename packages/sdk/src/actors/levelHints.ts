import { actorClassNames } from './registry';
import { propType, type PropMeta } from './metadata';

/**
 * Compute case-insensitive Levenshtein distance.
 *
 * @param a Input name.
 * @param b Candidate name.
 * @returns Edit count.
 */
function distance(a: string, b: string): number {
  a = a.toLowerCase();
  b = b.toLowerCase();
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const previous = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = previous;
    }
  }
  return row[b.length];
}

/**
 * Rank nearby names, retaining at most three tied closest matches.
 *
 * @param name Input name.
 * @param names Candidates and optional aliases.
 * @returns Closest plausible names in deterministic order.
 */
function closest(name: string, names: { name: string; aliases?: string[] }[]): string[] {
  const ranked = names.map((candidate) => ({
    name: candidate.name,
    score: Math.min(
      ...[candidate.name, ...(candidate.aliases ?? [])].map((alias) => distance(name, alias)),
    ),
  }));
  ranked.sort((a, b) => a.score - b.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const best = ranked[0]?.score;
  return ranked
    .filter(
      (entry) => entry.score === best && entry.score <= Math.max(2, Math.floor(name.length / 3)),
    )
    .slice(0, 3)
    .map((entry) => entry.name);
}

/**
 * Suggest registered actor names from typos or descriptive aliases, including TriggerVolume.
 *
 * @param name Class name supplied by an author.
 * @param names Available classes; defaults to the live registry.
 * @returns Up to three closest names, ordered by name for ties; empty when no match is close.
 * @example const names = suggestActorClass('PlayrStart'); // ['PlayerStart']
 */
export function suggestActorClass(
  name: string,
  names: readonly string[] = actorClassNames(),
): string[] {
  return closest(
    name,
    names.map((name) => {
      return {
        name,
        aliases: [...(name === 'TriggerBox' ? ['TriggerVolume'] : [])],
      };
    }),
  );
}

/**
 * Describe a misspelled prop and its available replacements.
 *
 * @param name Unknown property.
 * @param names Declared properties.
 * @returns Authoring hint.
 */
export function unknownProp(name: string, names: string[]): string {
  const suggestions = closest(
    name,
    names.map((name) => ({ name })),
  );
  return `unknown prop${suggestions.length ? `; did you mean ${suggestions.map((s) => `\`${s}\``).join(', ')}?` : ''}; props: ${names.join(', ') || '(none)'}`;
}

/**
 * Check a declared prop using metadata, preserving unconstrained nullable defaults.
 *
 * @param value Authored value.
 * @param fallback Default value.
 * @param authored Explicit metadata.
 * @returns Path suffixes and concise diagnostics.
 */
export function propProblems(
  value: unknown,
  fallback: unknown,
  authored?: PropMeta,
): [string, string][] {
  if (
    !authored &&
    (fallback === null || (typeof fallback === 'object' && !Array.isArray(fallback)))
  )
    return [];
  const meta = {
    ...authored,
    description: authored?.description ?? '',
    type:
      authored?.type ??
      (authored?.fields
        ? 'object'
        : authored?.items
          ? 'array'
          : authored?.values
            ? 'enum'
            : authored?.oneOf
              ? undefined
              : propType(fallback)),
  };
  if (value === null && meta.nullable) return [];
  if (meta.const !== undefined && value !== meta.const)
    return [['', `must be ${String(meta.const)}`]];
  if (meta.oneOf) {
    const matching = meta.oneOf.filter((branch) => propProblems(value, value, branch).length === 0);
    if (matching.length !== 1)
      return [['', `must be one of ${meta.oneOf.map(shapeLabel).join(' | ')}`]];
    if (!meta.type) return [];
  }
  const type = meta.type ?? propType(fallback);
  const vector = type === 'vec3' || type === 'color';
  const channels = Array.isArray(value) ? value : [];
  const valid = vector
    ? channels.length === 3 && channels.every((v) => typeof v === 'number' && Number.isFinite(v))
    : type === 'array'
      ? Array.isArray(value)
      : type === 'object'
        ? record(value)
        : type === 'enum'
          ? typeof value === 'string'
          : typeof value === type && (type !== 'number' || Number.isFinite(value));
  if (!valid) {
    const expected = vector
      ? type === 'vec3'
        ? '[x, y, z] (3 numbers)'
        : '[r, g, b] (3 numbers in 0..1)'
      : `${type === 'array' || type === 'object' || type === 'enum' ? 'an' : 'a'} ${type === 'enum' ? 'enum string' : type}`;
    return [
      [
        '',
        `must be ${expected}${meta.description ? `; ${meta.description.replace(/\s+/g, ' ')}` : ''}`,
      ],
    ];
  }
  if (meta.values && !meta.values.includes(value as string))
    return [['', `must be one of: ${meta.values.map((v) => JSON.stringify(v)).join(', ')}`]];
  const problems: [string, string][] = [];
  const numbers = vector ? channels : [value];
  numbers.forEach((n: unknown, i) => {
    if (typeof n !== 'number') return;
    const min = type === 'color' ? Math.max(0, meta.min ?? 0) : meta.min;
    const max = type === 'color' ? Math.min(1, meta.max ?? 1) : meta.max;
    const suffix = vector ? `[${String(i)}]` : '';
    const unit = meta.unit ? ` (${meta.unit})` : '';
    if (min !== undefined && n < min)
      problems.push([suffix, `${String(n)} is below its minimum ${String(min)}${unit}`]);
    if (max !== undefined && n > max)
      problems.push([suffix, `${String(n)} is above its maximum ${String(max)}${unit}`]);
  });
  if (type === 'array' && meta.items && Array.isArray(value)) {
    value.forEach((item: unknown, i) => {
      for (const [suffix, message] of propProblems(item, undefined, meta.items))
        problems.push([`[${String(i)}]${suffix}`, message]);
    });
  }
  if (type === 'object' && meta.fields && record(value)) {
    const names = Object.keys(meta.fields);
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(meta.fields, key)) problems.push([`.${key}`, unknownProp(key, names)]);
    }
    for (const [key, field] of Object.entries(meta.fields)) {
      if (!Object.hasOwn(value, key)) {
        if (!field.optional) problems.push([`.${key}`, 'is required']);
        continue;
      }
      for (const [suffix, message] of propProblems(value[key], undefined, field))
        problems.push([`.${key}${suffix}`, message]);
    }
  }
  return problems;
}

/**
 * Describe a union branch without exposing metadata implementation details.
 *
 * @param meta Alternative metadata.
 * @returns Concise shape for an authoring diagnostic.
 */
function shapeLabel(meta: PropMeta): string {
  if (meta.const !== undefined) return String(meta.const);
  if (meta.oneOf) return meta.oneOf.map(shapeLabel).join(' | ');
  let label = meta.fields
    ? `{ ${Object.entries(meta.fields)
        .map(([key, field]) => `${key}${field.optional ? '?' : ''}`)
        .join(', ')} }`
    : meta.values
      ? meta.values.map((value) => JSON.stringify(value)).join(' | ')
      : meta.items
        ? `array of ${shapeLabel(meta.items)}`
        : (meta.type ?? 'value');
  if (meta.nullable) label += ' | null';
  return label;
}

/**
 * Identify object-shaped values.
 *
 * @param value Authored value.
 * @returns Whether it is a record.
 */
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
