import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { scoreTemplates, validateTemplateManifest, validateTemplateSettings } from './templates.js';

const paths = [
  'templates/action',
  'templates/fps',
  'templates/third-person',
  'templates/visit',
  'templates/blank',
  'examples/race-modular',
];
const templates = paths.map((path) =>
  validateTemplateManifest(
    JSON.parse(readFileSync(new URL(`../../../${path}/template.json`, import.meta.url), 'utf8')),
  ),
);
it('validates every supported routing manifest and example prompt', () => {
  expect(templates.map((m) => m.id)).toHaveLength(6);
  for (const template of templates) {
    expect(template.examplePrompts.length).toBeGreaterThan(0);
    expect(
      scoreTemplates(templates, {
        genres: template.genres,
        camera: template.camera[0],
        keywords: template.examplePrompts,
      })[0]?.template.id,
    ).toBe(template.id);
  }
});
it.each([
  [
    'action',
    {
      genres: ['action'],
      camera: 'third-person' as const,
      keywords: ['choose heroes fight enemies boss'],
    },
  ],
  [
    'fps',
    { genres: ['shooter'], camera: 'first-person' as const, keywords: ['rifle arena medkits'] },
  ],
  [
    'third-person',
    {
      genres: ['adventure'],
      camera: 'third-person' as const,
      keywords: ['explore talk find key door'],
    },
  ],
  [
    'visit',
    { genres: ['hangout'], camera: 'orbit' as const, keywords: ['visit character chat greeting'] },
  ],
  ['blank', { genres: ['custom'], camera: 'fixed' as const, keywords: ['empty script prototype'] }],
  [
    'race-modular',
    {
      genres: ['racing'],
      camera: 'third-person' as const,
      multiplayer: 12,
      keywords: ['obstacle race checkpoints finish'],
    },
  ],
])('routes a realistic structured brief to %s', (id, request) => {
  const top = scoreTemplates(templates, request)[0];
  expect(top.template.id).toBe(id);
  expect(top.weakMatch).toBe(false);
  expect(top.reasons.join(' ')).toContain('Genres:');
});
it('keeps every editable setting within its authored default bounds', () => {
  for (let index = 0; index < templates.length; index++) {
    const template = templates[index];
    const keys = Object.keys(template.settings.keys);
    if (!keys.length) continue;
    const settings: unknown = JSON.parse(
      readFileSync(
        new URL(`../../../${paths[index]}/${template.settings.file}`, import.meta.url),
        'utf8',
      ),
    );
    const patch: Record<string, unknown> = {};
    for (const key of keys) {
      let value = settings;
      for (const part of key.split('.')) value = (value as Record<string, unknown>)[part];
      patch[key] = value;
    }
    expect(() => {
      validateTemplateSettings(template, patch);
    }).not.toThrow();
  }
});
it('keeps unsupported and underspecified requests weak, with deterministic ties', () => {
  expect(scoreTemplates(templates, {}).every((m) => m.weakMatch)).toBe(true);
  expect(
    scoreTemplates(templates, { genres: ['strategy'], keywords: ['spaceship economy'] }).every(
      (m) => m.weakMatch,
    ),
  ).toBe(true);
  expect(scoreTemplates(templates, { genres: ['racing'], multiplayer: 100 })[0]?.weakMatch).toBe(
    true,
  );
  expect(scoreTemplates(templates, {}).map((m) => m.template.id)).toEqual(
    templates.map((m) => m.id).sort(),
  );
  expect(scoreTemplates(templates, { keywords: ['OBSTACLE race'] })[0]?.template.id).toBe(
    'race-modular',
  );
  expect(() => scoreTemplates(templates, {}, NaN)).toThrow();
  expect(() => scoreTemplates(templates, { multiplayer: 1.5 })).toThrow();
});
it.each([
  { schemaVersion: 2 },
  { id: '../escape' },
  { camera: ['cockpit'] },
  { input: [] },
  { multiplayer: { minSeats: 2, maxSeats: 1 } },
  { genres: ['action', 'action'] },
  { unknown: true },
  { settings: { file: '../settings.json', keys: {} } },
  { settings: { file: 'settings.json', keys: { 'constructor.x': { type: 'boolean' } } } },
  { settings: { file: 'settings.json', keys: { speed: { type: 'number', min: 10, max: 1 } } } },
  {
    settings: { file: 'settings.json', keys: { speed: { type: 'number', min: 0, max: Infinity } } },
  },
  { settings: { file: 'settings.json', keys: { mode: { type: 'enum', values: [] } } } },
])('rejects malformed manifests %j', (patch) => {
  expect(() => validateTemplateManifest({ ...templates[0], ...patch })).toThrow();
});
it('enforces allowlists, bounds and scalar types on settings patches', () => {
  const blank = templates.find((m) => m.id === 'blank')!;
  expect(() => {
    validateTemplateSettings(blank, { name: 'My game', 'world.maxEntities': 512 });
  }).not.toThrow();
  for (const patch of [
    { script: 'bad' },
    { 'world.maxEntities': 1 },
    { 'world.maxEntities': NaN },
    { 'world.maxEntities': 16.5 },
    { name: 'x'.repeat(81) },
  ])
    expect(() => {
      validateTemplateSettings(blank, patch);
    }).toThrow();
  const m = validateTemplateManifest({
    ...blank,
    settings: {
      file: 'settings.json',
      keys: { enabled: { type: 'boolean' }, mode: { type: 'enum', values: ['solo'] } },
    },
  });
  expect(() => {
    validateTemplateSettings(m, { enabled: true, mode: 'solo' });
  }).not.toThrow();
  expect(() => {
    validateTemplateSettings(m, { enabled: 1 });
  }).toThrow();
  expect(() => {
    validateTemplateSettings(m, { mode: 'online' });
  }).toThrow();
});
