import Ajv from 'ajv';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  generateActors,
  levelSchema,
  loadCatalog,
  premadeDocs,
  propSchema,
} from './gen-actors.mjs';

const compile = (schema) => new Ajv({ meta: false, validateSchema: false }).compile(schema);

const referenceActor = (name, props) => ({ name, props, events: [], components: [] });
const actorTable = (docs, name) => docs.split(`## ${name}\n`)[1].split('\nEvents:')[0];

it('prints each shared prop group once and links matching actor props to it', () => {
  const shared = { group: 'Shared tuning', type: 'number', default: 1, description: 'Width.' };
  const classes = [
    referenceActor('First', { width: shared }),
    referenceActor('Second', { width: { ...shared } }),
  ];
  const docs = premadeDocs(classes);
  expect(docs.match(/## Shared prop groups\n/g)).toHaveLength(1);
  expect(docs.match(/### Shared tuning /g)).toHaveLength(1);
  expect(docs.match(/\| `width` \|/g)).toHaveLength(1);
  expect(docs.indexOf('### Shared tuning')).toBeLessThan(docs.indexOf('## First'));
  for (const actor of classes) {
    const table = actorTable(docs, actor.name);
    expect(table).not.toContain('| `width` |');
    expect(table).toContain('Plus the [Shared tuning props](#shared-prop-group-1).');
  }
  expect(premadeDocs(classes)).toBe(docs);
});

it('keeps actor-specific defaults, types, ranges and meanings in the actor table', () => {
  const shared = {
    group: 'Shared tuning',
    type: 'number',
    default: 1,
    min: 0,
    unit: 'metres',
    description: 'Width.',
  };
  const variants = [
    { default: 3 },
    { type: 'string', default: 'wide' },
    { min: 0.5 },
    { unit: 'seconds' },
    { description: 'Different meaning.' },
  ];
  for (const variant of variants) {
    const docs = premadeDocs([
      referenceActor('Baseline', { width: shared }),
      referenceActor('Variant', { width: { ...shared, ...variant }, height: shared }),
    ]);
    expect(actorTable(docs, 'Variant')).toContain('| `width` |');
    expect(actorTable(docs, 'Variant')).toContain(
      `| \`${JSON.stringify(variant.default ?? shared.default)}\` |`,
    );
  }
  const docs = premadeDocs([
    referenceActor('Ungrouped', { width: { ...shared, group: undefined } }),
  ]);
  expect(docs).not.toContain('Shared prop groups');
  expect(actorTable(docs, 'Ungrouped')).toContain('| `width` |');
});

it('keeps every grouped prop in actors.json and the level schema, including differing defaults', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gameable-group-test-'));
  try {
    const outputs = await generateActors(dir);
    const catalog = JSON.parse(outputs['actors.json']);
    const classes = catalog.actors.classes.filter((actor) => actor.premade);
    const schema = JSON.parse(outputs['docs/schemas/level.schema.json']);
    const docs = outputs['docs/reference/premade-actors.md'];
    const source = await loadCatalog();
    expect(catalog).toEqual(source);
    const branches = schema.$defs.actor.oneOf;
    for (const actor of classes) {
      const props = branches.find((branch) => branch.properties.class.const === actor.name)
        .properties.props.properties;
      expect(Object.keys(props), actor.name).toEqual(Object.keys(actor.props));
      for (const [key, meta] of Object.entries(actor.props)) {
        expect(props[key].default, `${actor.name}.${key}`).toEqual(meta.default);
        expect(props[key].group, `${actor.name}.${key}`).toBe(meta.group);
      }
    }
    const entries = Object.fromEntries(classes.map((actor) => [actor.name, actor]));
    expect(entries.HingedDoor.props.seconds).toMatchObject({ group: 'Door kit', default: 0.6 });
    expect(entries.AutomaticDoor.props.seconds).toMatchObject({ group: 'Door kit', default: 0.4 });
    expect(actorTable(docs, 'HingedDoor')).not.toContain('| `seconds` |');
    expect(actorTable(docs, 'AutomaticDoor')).toContain('| `seconds` | `number` | `0.4` |');
    expect(actorTable(docs, 'AutomaticDoor')).toContain('| `toggledBy` | `enum` | `"proximity"` |');
    expect(actorTable(docs, 'Gate')).toContain('| `width` | `number` | `3` |');
    expect(actorTable(docs, 'Lever')).not.toContain('| `lockedBy` |');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('expresses recursive metadata, optional fields, exclusive unions, nulls and channel bounds', () => {
  const check = compile(
    propSchema({
      description: 'Nested authoring data.',
      type: 'object',
      fields: {
        points: {
          description: 'Waypoints.',
          type: 'array',
          items: { description: 'Point.', type: 'vec3', min: -2, max: 2 },
        },
        tint: { description: 'Tint.', type: 'color', optional: true },
        mode: { description: 'Mode.', type: 'enum', values: ['on', 'off'] },
        target: {
          description: 'Target.',
          nullable: true,
          oneOf: [
            { description: 'Name.', type: 'string' },
            { description: 'Index.', type: 'number', min: 0, max: 5 },
          ],
        },
      },
    }),
  );
  const valid = { points: [[1, 2, -2], { x: 0, y: 1, z: 2 }], mode: 'on', target: null };
  expect(check(valid)).toBe(true);
  expect(check({ ...valid, tint: [0, 0.5, 1], target: 5 })).toBe(true);
  for (const patch of [
    { points: [[0, 0, 3]] },
    { points: [[0, 1]] },
    { tint: [0, 2, 0] },
    { mode: 'unknown' },
    { target: 6 },
    { extra: true },
    { points: [null] },
  ])
    expect(check({ ...valid, ...patch }), JSON.stringify(patch)).toBe(false);
  const missing = { ...valid };
  delete missing.mode;
  expect(check(missing)).toBe(false);
  const exclusive = compile(
    propSchema({
      description: '',
      oneOf: [
        { description: '', type: 'number' },
        { description: '', type: 'number', min: 0 },
      ],
    }),
  );
  expect(exclusive(1)).toBe(false);
  expect(exclusive(-1)).toBe(true);
});

it('accepts all premade defaults, rejects misspelled props, and leaves custom classes open', async () => {
  const catalog = await loadCatalog();
  const classes = catalog.actors.classes.filter((actor) => actor.premade);
  const check = compile(levelSchema(classes));
  for (const actor of classes) {
    const placement = {
      class: actor.name,
      position: [0, 0, 0],
      props: Object.fromEntries(
        Object.entries(actor.props).map(([key, meta]) => [key, meta.default]),
      ),
    };
    expect(
      check({ format: 1, actors: [placement] }),
      actor.name + JSON.stringify(check.errors),
    ).toBe(true);
    expect(
      check({ format: 1, actors: [{ ...placement, props: { ...placement.props, typo: 1 } }] }),
      actor.name,
    ).toBe(false);
  }
  expect(
    check({
      $schema: '',
      format: 1,
      actors: [
        {
          class: 'Custom',
          position: [0, 0, 0],
          props: { anything: [null, {}] },
          yaw: 90,
          rotation: [0, 0, 0, 1],
          tags: ['test'],
          attachTo: 'parent',
        },
      ],
    }),
  ).toBe(true);
  expect(check({ format: 1, actors: [{ class: '', position: [0, 0, 0] }] })).toBe(false);
});

it('requires nullable on the outer metadata even when a union branch accepts null', () => {
  const meta = {
    description: 'Target.',
    oneOf: [{ description: 'Name.', type: 'string', nullable: true }],
  };
  expect(compile(propSchema(meta))(null)).toBe(false);
  expect(compile(propSchema({ ...meta, nullable: true }))(null)).toBe(true);
  expect(compile(propSchema({ description: 'Any non-null value.' }))(null)).toBe(false);
});

it('emits gameplay modules and their reference without adding level classes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gameable-modules-test-'));
  try {
    const outputs = await generateActors(dir);
    const catalog = JSON.parse(outputs['actors.json']);
    expect(Object.keys(catalog.modules)).toEqual(['modules']);
    const modules = catalog.modules.modules;
    expect(modules.map((entry) => entry.name).sort()).toEqual([
      'createAbilities',
      'createCheckpointModule',
      'createCircuitRace',
      'createMatchHudModule',
      'createMatchModule',
      'createPlacingModule',
      'createTimers',
      'createTriggers',
      'createWaves',
    ]);
    const docs = outputs['docs/reference/premade-actors.md'];
    expect(docs).toContain('## Gameplay modules\n');
    const schema = JSON.parse(outputs['docs/schemas/level.schema.json']);
    expect(schema).toEqual(levelSchema(catalog.actors.classes.filter((actor) => actor.premade)));
    for (const entry of modules) {
      expect(Object.keys(entry).sort()).toEqual([
        'aliases',
        'category',
        'description',
        'events',
        'example',
        'import',
        'kind',
        'name',
        'options',
      ]);
      expect(entry).toMatchObject({ kind: 'module', import: 'gameable' });
      const section = docs.split(`### ${entry.name}\n`)[1].split('\n### ')[0];
      expect(section).toContain(entry.description);
      expect(section).toContain(entry.example);
      for (const [option, meta] of Object.entries(entry.options))
        expect(section).toContain(`|\`${option}${meta.optional ? '?' : ''}\`|`);
      expect(catalog.actors.classes.some((actor) => actor.name === entry.name)).toBe(false);
    }
    expect(modules.find((entry) => entry.name === 'createWaves').options.loop.default).toBe(false);
    expect(modules.find((entry) => entry.name === 'createTimers').events[0].name).toBe('onFire');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
