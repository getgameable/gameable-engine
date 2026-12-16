/**
 * Bounded scalar settings that an agent may edit in the named JSON document.
 *
 * @example
 * const setting: TemplateSetting = { type: 'number', min: 0, max: 10 };
 * console.log(setting.type);
 */
export type TemplateSetting =
  | {
      readonly type: 'number';
      readonly min: number;
      readonly max: number;
      readonly integer?: boolean;
    }
  | { readonly type: 'string'; readonly maxLength: number }
  | { readonly type: 'boolean' }
  | { readonly type: 'enum'; readonly values: readonly string[] };

/**
 * Agent routing metadata, independent of a compiled bundle's payload manifest.
 * Empty settings means the legacy template only exposes its TypeScript rules.
 *
 * @example
 * const manifest = validateTemplateManifest(await (await fetch('template.json')).json());
 * console.log(manifest.id);
 */
export interface TemplateManifest {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly genres: readonly string[];
  readonly camera: readonly ('first-person' | 'third-person' | 'orbit' | 'fixed')[];
  readonly input: readonly ('keyboard-mouse' | 'touch' | 'gamepad' | 'pointer')[];
  readonly multiplayer: { readonly minSeats: number; readonly maxSeats: number };
  readonly modules: readonly string[];
  readonly settings: {
    readonly file: string;
    readonly keys: Readonly<Record<string, TemplateSetting>>;
  };
  readonly keywords: readonly string[];
  readonly examplePrompts: readonly string[];
  readonly limits: readonly string[];
  readonly notSupported: readonly string[];
  readonly exclude?: readonly string[];
}

/**
 * Structured brief; multiplayer is the requested number of simultaneous seats.
 *
 * @example
 * const request: TemplateRequest = { genres: ['racing'], multiplayer: 12 };
 * console.log(request.multiplayer);
 */
export interface TemplateRequest {
  readonly genres?: readonly string[];
  readonly camera?: TemplateManifest['camera'][number];
  readonly multiplayer?: number;
  readonly keywords?: readonly string[];
}

/**
 * Ranked candidate and the evidence behind its score on a 0–1 scale.
 *
 * @example
 * const matches = scoreTemplates([], { genres: ['adventure'] });
 * console.log(matches.length);
 */
export interface TemplateMatch {
  readonly template: TemplateManifest;
  readonly score: number;
  readonly reasons: readonly string[];
  readonly weakMatch: boolean;
}

/**
 * Require an ordinary JSON object.
 *
 * @param value Candidate.
 * @returns Object.
 */
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected object');
  return value as Record<string, unknown>;
}
/**
 * Require nonempty bounded text.
 *
 * @param value Candidate.
 */
function text(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048)
    throw new Error('Invalid text');
}
/**
 * Validate a distinct list of strings.
 *
 * @param value Candidate.
 * @param allowed Optional vocabulary.
 */
function strings(value: unknown, allowed?: readonly string[]): asserts value is string[] {
  if (!Array.isArray(value) || value.length > 256) throw new Error('Invalid list');
  value.forEach((item: unknown) => {
    text(item);
    if (allowed && !allowed.includes(item)) throw new Error('Invalid choice');
  });
  if (new Set(value).size !== value.length) throw new Error('Duplicate list item');
}
/**
 * Reject misspelled fields.
 *
 * @param value Candidate object.
 * @param keys Allowed keys.
 */
function closed(value: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of Object.keys(value))
    if (!keys.includes(key)) throw new Error(`Unknown field: ${key}`);
}
/**
 * Validate a bounded finite number.
 *
 * @param value Candidate.
 * @param min Minimum.
 * @param max Maximum.
 */
function number(value: unknown, min: number, max: number): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new Error('Invalid bound');
}

/**
 * Validate a versioned agent manifest, rejecting unknown fields and unsafe settings paths.
 *
 * @param value Parsed template.json.
 * @returns Validated metadata.
 * @example
 * const data: unknown = await (await fetch('template.json')).json();
 * console.log(validateTemplateManifest(data).title);
 */
export function validateTemplateManifest(value: unknown): TemplateManifest {
  const m = object(value);
  closed(m, [
    'schemaVersion',
    'id',
    'title',
    'description',
    'genres',
    'camera',
    'input',
    'multiplayer',
    'modules',
    'settings',
    'keywords',
    'examplePrompts',
    'limits',
    'notSupported',
    'exclude',
  ]);
  if (m.schemaVersion !== 1) throw new Error('Unsupported template schemaVersion');
  text(m.id);
  if (!/^[a-z][a-z0-9-]*$/.test(m.id)) throw new Error('Invalid template id');
  text(m.title);
  text(m.description);
  for (const key of ['genres', 'modules', 'keywords', 'examplePrompts', 'limits', 'notSupported'])
    strings(m[key]);
  strings(m.camera, ['first-person', 'third-person', 'orbit', 'fixed']);
  strings(m.input, ['keyboard-mouse', 'touch', 'gamepad', 'pointer']);
  for (const key of ['genres', 'camera', 'input', 'examplePrompts'])
    if (!(m[key] as unknown[]).length) throw new Error(`Empty ${key}`);
  const seats = object(m.multiplayer);
  closed(seats, ['minSeats', 'maxSeats']);
  number(seats.minSeats, 1, 4096);
  number(seats.maxSeats, seats.minSeats, 4096);
  if (!Number.isInteger(seats.minSeats) || !Number.isInteger(seats.maxSeats))
    throw new Error('Invalid seats');
  const settings = object(m.settings);
  closed(settings, ['file', 'keys']);
  text(settings.file);
  if (!/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.json$/.test(settings.file))
    throw new Error('Invalid settings file');
  for (const [path, candidate] of Object.entries(object(settings.keys))) {
    if (
      !/^[a-zA-Z][a-zA-Z0-9]*(?:\.[a-zA-Z][a-zA-Z0-9]*)*$/.test(path) ||
      path.split('.').some((p) => ['__proto__', 'constructor', 'prototype'].includes(p))
    )
      throw new Error('Invalid settings key');
    const rule = object(candidate);
    switch (rule.type) {
      case 'number':
        closed(rule, ['type', 'min', 'max', 'integer']);
        number(rule.min, -1e9, 1e9);
        number(rule.max, rule.min, 1e9);
        if (rule.integer !== undefined && typeof rule.integer !== 'boolean')
          throw new Error('Invalid integer');
        break;
      case 'string':
        closed(rule, ['type', 'maxLength']);
        number(rule.maxLength, 1, 2048);
        if (!Number.isInteger(rule.maxLength)) throw new Error('Invalid length');
        break;
      case 'enum':
        closed(rule, ['type', 'values']);
        strings(rule.values);
        if (!rule.values.length) throw new Error('Empty enum');
        break;
      case 'boolean':
        closed(rule, ['type']);
        break;
      default:
        throw new Error('Invalid setting type');
    }
  }
  if (m.exclude !== undefined) strings(m.exclude);
  return m as unknown as TemplateManifest;
}

/**
 * Validate an agent's scalar settings patch against the allowlist before writing JSON.
 *
 * @param manifest Validated template metadata.
 * @param patch Dotted keys and their proposed values.
 * @example
 * validateTemplateSettings(validateTemplateManifest(await (await fetch('template.json')).json()), {});
 */
export function validateTemplateSettings(
  manifest: TemplateManifest,
  patch: Readonly<Record<string, unknown>>,
): void {
  for (const [key, value] of Object.entries(patch)) {
    const rule = Object.hasOwn(manifest.settings.keys, key)
      ? manifest.settings.keys[key]
      : undefined;
    if (!rule) throw new Error(`Setting is not editable: ${key}`);
    if (rule.type === 'number') {
      number(value, rule.min, rule.max);
      if (rule.integer && !Number.isInteger(value)) throw new Error(`Expected integer: ${key}`);
    } else if (rule.type === 'boolean') {
      if (typeof value !== 'boolean') throw new Error(`Expected boolean: ${key}`);
    } else if (rule.type === 'enum') {
      if (typeof value !== 'string' || !rule.values.includes(value))
        throw new Error(`Invalid choice: ${key}`);
    } else if (typeof value !== 'string' || value.length > rule.maxLength)
      throw new Error(`Invalid string: ${key}`);
  }
}

/**
 * Rank installed templates by genre (4), camera (3), seats (3), and keywords (2).
 * Only supplied dimensions enter the denominator. Incompatible camera/seats are
 * always weak matches; ties sort by id. No evidence scores zero.
 *
 * @param templates Validated manifests.
 * @param request Structured brief (keywords may contain phrases).
 * @param threshold Minimum confidence, default 0.5.
 * @returns All candidates, strongest first, with matching and conflicting reasons.
 * @example
 * console.log(scoreTemplates([], { genres: ['racing'], multiplayer: 12 }));
 */
export function scoreTemplates(
  templates: readonly TemplateManifest[],
  request: TemplateRequest,
  threshold = 0.5,
): TemplateMatch[] {
  number(threshold, 0, 1);
  if (request.multiplayer !== undefined) {
    number(request.multiplayer, 1, 4096);
    if (!Number.isInteger(request.multiplayer)) throw new Error('Invalid requested seats');
  }
  const normalize = (s: string): string => s.toLowerCase().trim();
  const genres = (request.genres ?? []).map(normalize).filter(Boolean);
  const words = (request.keywords ?? []).flatMap((s) => normalize(s).match(/[a-z0-9]+/g) ?? []);
  const unique = [...new Set(words)];
  return templates
    .map((template): TemplateMatch => {
      const reasons: string[] = [];
      let points = 0;
      let total = 0;
      let conflict = false;
      if (genres.length) {
        total += 4;
        const hits = genres.filter((g) => template.genres.some((v) => normalize(v) === g));
        points += (4 * hits.length) / genres.length;
        reasons.push(hits.length ? `Genres: ${hits.join(', ')}` : 'No matching genre');
      }
      if (request.camera) {
        total += 3;
        if (template.camera.includes(request.camera)) {
          points += 3;
          reasons.push(`Camera: ${request.camera}`);
        } else {
          conflict = true;
          reasons.push(`Unsupported camera: ${request.camera}`);
        }
      }
      if (request.multiplayer !== undefined) {
        total += 3;
        if (
          request.multiplayer >= template.multiplayer.minSeats &&
          request.multiplayer <= template.multiplayer.maxSeats
        ) {
          points += 3;
          reasons.push(`Supports ${String(request.multiplayer)} seats`);
        } else {
          conflict = true;
          reasons.push(
            `Seats outside ${String(template.multiplayer.minSeats)}–${String(template.multiplayer.maxSeats)}`,
          );
        }
      }
      if (unique.length) {
        total += 2;
        const vocabulary = new Set(
          [template.id, ...template.genres, ...template.keywords].flatMap(
            (s) => normalize(s).match(/[a-z0-9]+/g) ?? [],
          ),
        );
        const hits = unique.filter((word) => vocabulary.has(word));
        points += (2 * hits.length) / unique.length;
        reasons.push(hits.length ? `Keywords: ${hits.join(', ')}` : 'No matching keywords');
      }
      const score = total ? points / total : 0;
      if (!total) reasons.push('No routing evidence supplied');
      return { template, score, reasons, weakMatch: conflict || score < threshold };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.template.id < b.template.id ? -1 : a.template.id > b.template.id ? 1 : 0),
    );
}
