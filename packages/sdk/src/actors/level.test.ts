import { readFileSync, globSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv';
import { describe, expect, it } from 'vitest';
import { createGameConfig, createMockHost, press, simulate } from '@gameable/test-harness';
import * as worldActors from './premade/world';
import * as gameplayActors from './premade/gameplay';
import * as sceneActors from './premade/scene';
import * as frameworkActors from './premade/framework';
import { loadLevel, validateLevel, type LevelFile } from './level';
import { spawnActor } from './spawn';
import { peekSnapshotHeader } from '../save';
import { actorClassNames, defineActor } from './registry';
import { actorCatalog } from './catalog';
import { suggestActorClass } from './levelHints';
import { actors } from './query';
import { scene } from './components';
import { createGuest } from '../runtime';
import { defineGame, type GameContext } from '../defineGame';
import { prefab } from '../prefab';
import { Health, Transform as T } from '../ecs';
import { createInventory } from '../gameplay/inventory';
import { configureGameplayActors } from './premade/gameplay/services';
import { respawnPointOf } from './premade/world/respawnPlayer';

const root = fileURLToPath(new URL('../../../../', import.meta.url));
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const demo = (): LevelFile =>
  validateLevel(read(`${root}/packages/sdk/src/actors/fixtures/demo.level.json`));
const marker = { class: 'PlayerStart', position: [0, 0, 0] as const };

describe('validateLevel', () => {
  it('accepts an explicit null place and a named place', () => {
    expect(validateLevel({ format: 1, actors: [], place: null }).place).toBeNull();
    expect(validateLevel({ format: 1, actors: [], place: 'env.custom' }).place).toBe('env.custom');
  });

  it('accepts a placed cube capture and its enabled prop', () => {
    expect(
      validateLevel({
        format: 1,
        actors: [
          {
            class: 'SceneCaptureCubeActor',
            position: [1, 2, 3],
            props: { enabled: false },
          },
        ],
      }).actors[0].class,
    ).toBe('SceneCaptureCubeActor');
  });
  it('suggests typo, case-insensitive and descriptive class names deterministically', () => {
    for (const name of ['PlayrStart', 'playerstart']) {
      expect(suggestActorClass(name)).toEqual(['PlayerStart']);
      expect(() => validateLevel({ format: 1, actors: [{ ...marker, class: name }] })).toThrow(
        'did you mean `PlayerStart`?; known classes:',
      );
    }
    expect(suggestActorClass('TriggerVolume')).toEqual(['TriggerBox']);
    expect(suggestActorClass('zzzzzzzzzzzzzzzzzzzz')).toEqual([]);
    expect(suggestActorClass('')).toEqual([]);
  });
  it("accepts the game's own classes when told of them, with their props unchecked", () => {
    const portal = { class: 'Portal', position: [0, 0, 0], props: { to: 'cave' } };
    expect(() => validateLevel({ format: 1, actors: [portal] })).toThrow(
      '$.actors[0].class: unknown class "Portal"',
    );
    expect(() => validateLevel({ format: 1, actors: [portal] }, { classes: ['Gate'] })).toThrow(
      /known classes: .*, Gate$/,
    );
    expect(validateLevel({ format: 1, actors: [portal] }, { classes: ['Portal'] })).toBeTruthy();
    expect(validateLevel({ format: 1, actors: [portal] }, { classes: 'any' })).toBeTruthy();
    expect(() =>
      validateLevel({ format: 1, actors: [{ ...portal, class: 'Portal!' }] }, { classes: 'any' }),
    ).toThrow('unknown class "Portal!"');
    // The game's own class passes, but a premade class's props are still the engine's word.
    expect(() =>
      validateLevel(
        { format: 1, actors: [portal, { ...marker, props: { respawnSecond: 2 } }] },
        { classes: ['Portal'] },
      ),
    ).toThrow('$.actors[1].props.respawnSecond: unknown prop');
  });
  it('suggests props only from the selected class and lists its props', () => {
    expect(() =>
      validateLevel({
        format: 1,
        actors: [{ ...marker, class: 'Pickup', props: { respawnSecond: 2 } }],
      }),
    ).toThrow(
      '$.actors[0].props.respawnSecond: unknown prop; did you mean `respawnSeconds`?; props: give, respawnSeconds, spin, bob, asset',
    );
    expect(() =>
      validateLevel({ format: 1, actors: [{ ...marker, props: { respawnSecond: 2 } }] }),
    ).toThrow('unknown prop; props:');
  });
  it('reports both declared bounds with units and preserves unbounded values', () => {
    defineActor('HintBounds', {
      components: { root: scene() },
      props: { respawnSeconds: 1 },
      propsMeta: {
        respawnSeconds: { description: 'Respawn delay.', min: 0, max: 10, unit: 'seconds' },
      },
    });
    for (const [value, detail] of [
      [-2, '-2 is below its minimum 0'],
      [12, '12 is above its maximum 10'],
    ] as const) {
      expect(() =>
        validateLevel({
          format: 1,
          actors: [
            ...Array.from({ length: 3 }, () => marker),
            { ...marker, class: 'HintBounds', props: { respawnSeconds: value } },
          ],
        }),
      ).toThrow(`$.actors[3].props.respawnSeconds: ${detail} (seconds)`);
    }
    expect(() =>
      validateLevel({
        format: 1,
        actors: [{ ...marker, class: 'Pickup', props: { respawnSeconds: -2 } }],
      }),
    ).not.toThrow();
  });
  it('lists enum values', () => {
    expect(() =>
      validateLevel({
        format: 1,
        actors: [{ ...marker, class: 'MeshActor', props: { collision: 'solid' } }],
      }),
    ).toThrow('$.actors[0].props.collision: must be one of: "none", "block"');
  });
  it('explains wrong types using the expected type and one-line description', () => {
    expect(() =>
      validateLevel({
        format: 1,
        actors: [{ ...marker, class: 'Pickup', props: { respawnSeconds: 'soon' } }],
      }),
    ).toThrow(
      '$.actors[0].props.respawnSeconds: must be a number; Delay before becoming collectible again; zero or negative means never.',
    );
  });
  it('keeps diagnostics on one line and orders equally close suggestions by name', () => {
    defineActor('HintBat', { components: { root: scene() } });
    defineActor('HintCat', { components: { root: scene() } });
    expect(suggestActorClass('HintHat')).toEqual(['HintBat', 'HintCat']);
    const input = {
      format: 1,
      actors: [{ ...marker, class: 'Pickup', props: { bob: -1, spin: 'fast' } }],
    };
    let message = '';
    try {
      validateLevel(input);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.split('\n')).toHaveLength(3);
    for (const line of message.split('\n')) expect(line.length).toBeLessThan(160);
    expect(() => validateLevel(input)).toThrow(message);
  });
  it.each([
    [
      'Spawner',
      { waves: [{ count: 'x', every: 1 }] },
      '.waves[0].count: must be a number; Number of actors to spawn.',
    ],
    ['Spawner', { waves: [{ count: 1 }] }, '.waves[0].every: is required'],
    [
      'Spawner',
      { waves: [{ count: 1, every: 1, dalay: 2 }] },
      '.waves[0].dalay: unknown prop; did you mean `delay`?; props: count, every, delay',
    ],
    [
      'Spawner',
      { waves: [{ count: 1, every: 1, delay: -1 }] },
      '.waves[0].delay: -1 is below its minimum 0 (seconds)',
    ],
    [
      'MovingPlatform',
      {
        points: [
          [0, 0, 0],
          [1, 2],
        ],
      },
      '.points[1]: must be [x, y, z] (3 numbers)',
    ],
    ['MeshActor', { tint: [0, -0.1, 1.1] }, '.tint[1]: -0.1 is below its minimum 0'],
    ['MeshActor', { tint: [0, 0, 1.1] }, '.tint[2]: 1.1 is above its maximum 1'],
  ])('checks nested %s values with full paths', (cls, props, message) => {
    expect(() => validateLevel({ format: 1, actors: [{ ...marker, class: cls, props }] })).toThrow(
      `$.actors[0].props${message}`,
    );
  });
  it.each([{ heal: '10' }, { item: 'key' }, { score: 1, heal: 2 }, 'other', null])(
    'describes the complete reward union for %j',
    (give) => {
      expect(() =>
        validateLevel({ format: 1, actors: [{ ...marker, class: 'Pickup', props: { give } }] }),
      ).toThrow(
        '$.actors[0].props.give: must be one of { heal } | { item, count } | { score } | "custom"',
      );
    },
  );
  it.each([
    [1, 2],
    [1, 2, 3, 4],
    [0, NaN, 0],
    [0, Infinity, 0],
    [0, '1', 0],
    { x: 0, y: 0, z: 0 },
    null,
  ])('rejects malformed vectors: %j', (halfExtents) => {
    expect(() =>
      validateLevel({
        format: 1,
        actors: [{ ...marker, class: 'TriggerBox', props: { halfExtents } }],
      }),
    ).toThrow('$.actors[0].props.halfExtents: must be [x, y, z] (3 numbers)');
  });
  it('recurses through arbitrary nested arrays, objects, nullable fields and unions', () => {
    defineActor('NestedHints', {
      components: { root: scene() },
      props: { groups: [] },
      propsMeta: {
        groups: {
          description: 'Groups.',
          items: {
            description: 'Group.',
            fields: {
              values: {
                description: 'Values.',
                items: {
                  description: 'Value.',
                  oneOf: [
                    { description: 'Text.', type: 'string' },
                    { description: 'Flag.', type: 'boolean' },
                  ],
                },
              },
              weight: { description: 'Weight.', type: 'number', nullable: true },
              count: { description: 'Count.', type: 'number', optional: true },
            },
          },
        },
      },
    });
    const input = (groups: unknown) => ({
      format: 1,
      actors: [{ ...marker, class: 'NestedHints', props: { groups } }],
    });
    expect(() => validateLevel(input([{ values: ['text', true], weight: null }]))).not.toThrow();
    expect(() => validateLevel(input([{ values: [5], weight: null }]))).toThrow(
      '$.actors[0].props.groups[0].values[0]: must be one of string | boolean',
    );
    expect(() => validateLevel(input([{ values: [], weight: 'x', count: null }]))).toThrow(
      '$.actors[0].props.groups[0].count: must be a number',
    );
    expect(() => validateLevel(input([{ values: [] }]))).toThrow(
      '$.actors[0].props.groups[0].weight: is required',
    );
  });
  it('reports every nested problem on its own line in deterministic order', () => {
    const input = {
      format: 1,
      actors: [
        {
          ...marker,
          class: 'Spawner',
          props: {
            waves: [{ count: 'x', every: -1, dalay: 2 }, { count: 1 }],
          },
        },
      ],
    };
    let message = '';
    try {
      validateLevel(input);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message.split('\n')).toEqual([
      'Invalid level:',
      '$.actors[0].props.waves[0].dalay: unknown prop; did you mean `delay`?; props: count, every, delay',
      '$.actors[0].props.waves[0].count: must be a number; Number of actors to spawn.',
      '$.actors[0].props.waves[0].every: -1 is below its minimum 0 (seconds)',
      '$.actors[0].props.waves[1].every: is required',
    ]);
    expect(() => validateLevel(input)).toThrow(message);
  });
  it('accepts all reward alternatives, optional wave delays and nullable props', () => {
    for (const give of [{ heal: 10 }, { item: 'key', count: 1 }, { score: 1 }, 'custom'])
      expect(() =>
        validateLevel({ format: 1, actors: [{ ...marker, class: 'Pickup', props: { give } }] }),
      ).not.toThrow();
    expect(() =>
      validateLevel({
        format: 1,
        actors: [
          { ...marker, props: { seat: null } },
          {
            ...marker,
            class: 'Spawner',
            props: {
              waves: [
                { count: 1, every: 1 },
                { count: 2, every: 0, delay: 0 },
              ],
            },
          },
        ],
      }),
    ).not.toThrow();
  });
  it('validates the defaults of every premade class', () => {
    const classes = actorCatalog().classes.filter((entry) => entry.premade);
    expect(classes.length).toBeGreaterThan(0);
    expect(classes.map((entry) => entry.name)).toContain('Character');
    const input = {
      format: 1,
      actors: classes.map((entry) => ({
        ...marker,
        class: entry.name,
        props: Object.fromEntries(
          Object.entries(entry.props).map(([key, prop]) => [key, prop.default]),
        ),
      })),
    };
    expect(validateLevel(input)).toBe(input);
  });
  it('accepts optional string $schema metadata and reports non-strings at their path', () => {
    for (const $schema of ['', 'https://engine.gameable.com/schemas/level.schema.json']) {
      const input = { $schema, format: 1, actors: [marker] };
      expect(validateLevel(input)).toBe(input);
    }
    expect(() => validateLevel({ format: 1, actors: [marker] })).not.toThrow();
    for (const $schema of [undefined, null, 1, true, [], {}]) {
      expect(() => validateLevel({ $schema, format: 1, actors: [marker] })).toThrow(
        '$.$schema: must be a string',
      );
    }
    expect(() => validateLevel({ format: 1, actors: [], typo: true })).toThrow(
      '$.typo: unknown property',
    );
  });
  it('lists every error with its JSON path and registered class suggestions', () => {
    const input = {
      format: 2,
      actors: [
        { class: 'PlayrStart', position: [0, 'bad'] },
        { ...marker, name: 'same', props: { typo: 1, tag: 42 }, attachTo: 'missing' },
        { ...marker, name: 'same', yaw: 'bad' },
      ],
    };
    let message = '';
    try {
      validateLevel(input);
    } catch (error) {
      message = (error as Error).message;
    }
    for (const path of [
      '$.format',
      '$.actors[0].class',
      '$.actors[0].position',
      '$.actors[0].position[1]',
      '$.actors[1].props.typo',
      '$.actors[1].props.tag',
      '$.actors[1].attachTo',
      '$.actors[2].name',
      '$.actors[2].yaw',
    ])
      expect(message).toContain(path);
    expect(message.split('\n').length).toBeGreaterThan(8);
    expect(message).toContain('known classes:');
    for (const name of actorClassNames()) expect(message).toContain(name);
    expect(message).toContain('unknown prop');
    expect(message).toContain('duplicate name "same"');
    expect(message).toContain('unknown actor name "missing"');
  });
  it.each([
    ['Door', { seconds: 'slow' }, 'seconds: must be a number'],
    ['Door', { enabled: 1 }, 'enabled: must be a boolean'],
    ['Door', { openOffset: {} }, 'openOffset: must be [x, y, z] (3 numbers)'],
    ['PlayerStart', { tag: false }, 'tag: must be a string'],
  ])('checks %s default prop types', (cls, props, error) => {
    expect(() => validateLevel({ format: 1, actors: [{ ...marker, class: cls, props }] })).toThrow(
      error,
    );
  });
  it.each([
    null,
    [],
    {},
    { format: 1, actors: [null] },
    {
      format: 1,
      actors: [
        {
          ...marker,
          rotation: [0, 0, 1],
          props: [],
          tags: [1],
          name: '',
          attachTo: 5,
          extra: true,
        },
      ],
    },
  ])('rejects malformed documents: %j', (input) => {
    expect(() => validateLevel(input)).toThrow('Invalid level:');
  });
  it('rejects self attachments and forward-reference cycles', () => {
    expect(() =>
      validateLevel({ format: 1, actors: [{ ...marker, name: 'a', attachTo: 'a' }] }),
    ).toThrow('$.actors[0].attachTo: attachment cycle');
    expect(() =>
      validateLevel({
        format: 1,
        actors: [
          { ...marker, name: 'a', attachTo: 'b' },
          { ...marker, name: 'b', attachTo: 'a' },
        ],
      }),
    ).toThrow('$.actors[1].attachTo: attachment cycle');
  });
  it('accepts custom classes, object reward alternatives and nullable defaults', () => {
    defineActor('LevelCustom', { components: { root: scene() }, props: { speed: 1 } });
    expect(
      validateLevel({
        format: 1,
        actors: [
          { ...marker, class: 'LevelCustom', props: { speed: 2 } },
          { ...marker, props: { seat: 2 } },
          { ...marker, class: 'Pickup', props: { give: { item: 'key', count: 1 } } },
        ],
      }).actors,
    ).toHaveLength(3);
  });
});

it('allows optional string $schema metadata in the level schema and rejects non-strings', () => {
  const schema = read(`${root}/docs/schemas/level.schema.json`) as Record<string, unknown>;
  const ajv = new Ajv({ allErrors: true, meta: false, validateSchema: false });
  const check = ajv.compile(schema);
  expect(check({ format: 1, actors: [marker] })).toBe(true);
  for (const $schema of ['', 'https://engine.gameable.com/schemas/level.schema.json'])
    expect(check({ $schema, format: 1, actors: [marker] })).toBe(true);
  for (const $schema of [null, 1, true, [], {}])
    expect(check({ $schema, format: 1, actors: [marker] })).toBe(false);
  expect(check(read(`${root}/templates/third-person/src/level.json`))).toBe(true);
  expect(check({ format: 1, actors: [], typo: true })).toBe(false);
});

it('validates every repository example level against the schema and runtime', () => {
  const schema = read(`${root}/docs/schemas/level.schema.json`) as Record<string, unknown>;
  // Existing Ajv 6 supports all validation keywords used here. Disable its draft-07
  // metaschema check; this document declares 2020-12 like the other repository schemas.
  const ajv = new Ajv({ allErrors: true, meta: false, validateSchema: false });
  const check = ajv.compile(schema);
  const premadeNames = [
    ...new Set(
      Object.values({
        ...worldActors,
        ...gameplayActors,
        ...sceneActors,
        ...frameworkActors,
      })
        .filter((value) => typeof value === 'object' && 'spec' in value && 'name' in value)
        .map((value) => (value as { name: string }).name),
    ),
  ].sort();
  const definitions = schema.$defs as { actor: { properties: { class: { examples: string[] } } } };
  expect(definitions.actor.properties.class.examples).toEqual(premadeNames);
  const files = globSync('**/*.level.json', {
    cwd: root,
    exclude: ['**/node_modules/**', '**/dist/**', '**/.git/**'],
  });
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const level = read(`${root}/${file}`);
    expect(check(level), `${file}: ${ajv.errorsText(check.errors)}`).toBe(true);
    expect(() => validateLevel(level), file).not.toThrow();
  }
  for (const example of schema.examples as unknown[]) {
    expect(check(example)).toBe(true);
    expect(() => validateLevel(example)).not.toThrow();
  }
  // Ensure this is an actual structural check, including tuple length and unknown keys.
  expect(check({ format: 1, actors: [{ ...marker, position: [0, 0], typo: true }] })).toBe(false);
});

it('spawns in file order, returns safe names, resolves forward parents and applies local transforms', () => {
  let ctx!: GameContext;
  const guest = createGuest(
    createMockHost(),
    defineGame({
      init(c) {
        ctx = c;
        const loaded = loadLevel(c, {
          format: 1,
          actors: [
            {
              class: 'TargetPoint',
              name: '__proto__',
              position: [0, 1, 2],
              yaw: 90,
              tags: ['child'],
              attachTo: 'parent',
            },
            {
              class: 'TargetPoint',
              name: 'parent',
              position: [10, 0, 0],
              yaw: 90,
              rotation: [0, 0, 0, 1],
            },
          ],
        });
        expect(loaded.actors.map((a) => a.name)).toEqual(['__proto__', 'parent']);
        expect(loaded.named.__proto__.position).toEqual({ x: 10, y: 1, z: 2 });
        expect(loaded.named.__proto__.rotation.y).toBeCloseTo(Math.SQRT1_2);
        expect(loaded.named.__proto__.hasTag('child')).toBe(true);
        expect(loaded.named.parent.rotation.w).toBe(1);
      },
    }),
  );
  guest.init(createGameConfig());
  expect(ctx).toBeDefined();
});

it('gives every level actor a source and a name, scales the root, and keeps them through a snapshot', () => {
  let ctx!: GameContext;
  let scaled = 0;
  const guest = createGuest(
    createMockHost(),
    defineGame({
      init(c) {
        ctx = c;
        const loaded = loadLevel(
          c,
          {
            format: 1,
            place: 'env.cave',
            actors: [
              { class: 'TargetPoint', name: 'start', position: [0, 0, 0] },
              { class: 'TargetPoint', position: [1, 0, 0], scale: [2, 3, 4] },
              { class: 'TriggerBox', position: [2, 0, 0], props: { halfExtents: [1, 1, 1] } },
              { class: 'TargetPoint', position: [3, 0, 0] },
            ],
          },
          { name: 'cave' },
        );
        expect(loaded.actors.map((a) => a.name)).toEqual([
          'start',
          'TargetPoint1',
          'TriggerBox1',
          'TargetPoint2',
        ]);
        expect(loaded.actors.map((a) => a.source)).toEqual([
          { level: 'cave', entry: 0 },
          { level: 'cave', entry: 1 },
          { level: 'cave', entry: 2 },
          { level: 'cave', entry: 3 },
        ]);
        expect(loaded.named.TargetPoint2).toBe(loaded.actors[3]);
        scaled = loaded.actors[1].entity;
        expect([T.sx[scaled], T.sy[scaled], T.sz[scaled]]).toEqual([2, 3, 4]);
        // The trigger's body keeps its half extents: a body has no scale.
        expect(actors.named('TriggerBox1')?.props).toEqual({ halfExtents: [1, 1, 1] });
        // An actor spawned from code has no source.
        expect(
          spawnActor(c, worldActors.TargetPoint, { position: { x: 0, y: 0, z: 0 } }).source,
        ).toBeUndefined();
      },
    }),
  );
  guest.init(createGameConfig());
  expect(ctx).toBeDefined();
  expect(() => validateLevel({ format: 1, place: '', actors: [] })).toThrow(
    '$.place: must be a non-empty string',
  );
  expect(() =>
    validateLevel({
      format: 1,
      actors: [{ class: 'TargetPoint', position: [0, 0, 0], scale: [1, 0, 1] }],
    }),
  ).toThrow('$.actors[0].scale[1]: must be above 0');
  const saved = guest.snapshot();
  const again = createGuest(createMockHost(), defineGame({}));
  again.init(createGameConfig());
  again.restore(saved);
  const rows = (
    peekSnapshotHeader(saved).user as { actors: { rows: { name: string; source?: unknown }[] } }
  ).actors.rows;
  expect(rows.map((r) => [r.name, r.source])).toEqual([
    ['start', { level: 'cave', entry: 0 }],
    ['TargetPoint1', { level: 'cave', entry: 1 }],
    ['TriggerBox1', { level: 'cave', entry: 2 }],
    ['TargetPoint2', { level: 'cave', entry: 3 }],
    ['', undefined],
  ]);
  expect([T.sx[scaled], T.sy[scaled], T.sz[scaled]]).toEqual([2, 3, 4]);
});

it.each(['solo', 'authority', 'client'] as const)(
  'loads before user init only on solo/authority (%s)',
  (role) => {
    const guest = createGuest(
      createMockHost(),
      defineGame({
        level: {
          format: 1,
          actors: [{ class: 'PlayerStart', name: 'start', position: [2, 0, 0] }],
        },
        init(ctx) {
          expect(ctx.net.role).toBe(role);
          expect(actors.all().length).toBe(role === 'client' ? 0 : 1);
          expect(actors.named('start')?.position.x).toBe(role === 'client' ? undefined : 2);
        },
      }),
    );
    guest.init(
      createGameConfig({
        options:
          role === 'solo'
            ? undefined
            : JSON.stringify({ net: { role, localPlayer: 0, maxPlayers: 2 } }),
      }),
    );
  },
);

it('uses level PlayerStarts for authority joins', () => {
  const host = createMockHost();
  let ctx!: GameContext;
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      level: {
        format: 1,
        actors: [
          { class: 'PlayerStart', position: [3, 2, 4], yaw: 90 },
          { class: 'PlayerStart', position: [8, 2, 4], yaw: 180 },
        ],
      },
      player: { prefab: prefab({}), spawn: 'playerStart' },
      init(context) {
        ctx = context;
      },
    }),
  );
  guest.init(
    createGameConfig({ options: JSON.stringify({ net: { role: 'authority', maxPlayers: 2 } }) }),
  );
  simulate(guest, {
    frames: 1,
    script: () => ({
      events: [
        { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
        { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
      ],
    }),
  });
  const first = ctx.players.get(1)?.entity ?? 0;
  const second = ctx.players.get(2)?.entity ?? 0;
  expect([T.x[first], T.y[first], T.z[first]]).toEqual([8, 2, 4]);
  expect(T.qy[first]).toBeCloseTo(1);
  expect([T.x[second], T.y[second], T.z[second]]).toEqual([3, 2, 4]);
  expect(T.qy[second]).toBeCloseTo(Math.SQRT1_2);
  expect(host.warnings()).toEqual([]);
});

it('rejects invalid placements before spawning and reports level errors through guest init', () => {
  const invalid: LevelFile = {
    format: 1,
    actors: [marker, { ...marker, class: 'MissingLevelClass' }],
  };
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      init(ctx) {
        expect(() => loadLevel(ctx, invalid)).toThrow('MissingLevelClass');
        expect(actors.all()).toHaveLength(0);
      },
    }),
  );
  guest.init(createGameConfig());
  const failed = createGuest(createMockHost(), defineGame({ level: invalid }));
  let failure: unknown;
  try {
    failed.init(createGameConfig());
  } catch (error) {
    failure = error;
  }
  expect(failure).toHaveProperty('code', 'init-failed');
  expect(failure).toHaveProperty('message', expect.stringContaining('$.actors[1].class'));
});
it('runs the demo for 300 frames: start, key, locked door, pain, checkpoint and KillHeight respawn', () => {
  const inventory = createInventory({ owners: 1, slots: 2, items: [{ id: 'key' }] });
  const host = createMockHost({ assets: ['platform', 'crate', 'wind'] });
  let context!: GameContext;
  let collected = false,
    opened = false,
    hurt = false,
    respawned = false;
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 128, gravity: 0 },
      level: demo(),
      player: { prefab: prefab({ health: 100 }), spawn: 'playerStart' },
      init(ctx) {
        context = ctx;
        expect(ctx.player).toBe(0);
        expect(actors.named('start')?.position.x).toBe(2);
        configureGameplayActors(ctx, { inventory });
      },
      systems: [
        (ctx) => {
          const e = ctx.player;
          if (ctx.frame === 0) expect([T.x[e], T.y[e], T.z[e]]).toEqual([2, 0, 0]);
          if (inventory.has(0, 'key')) collected = true;
          const gate = actors.named('gate')!;
          if ((gate.props as { lockedBy: string }).lockedBy === '') opened = true;
          if (Health.current[e] < 100) hurt = true;
          if (ctx.frame >= 230 && T.x[e] === 10) respawned = true;
          if (ctx.frame < 240 && !respawned) T.x[e] = 2 + (ctx.frame + 1) * 0.05;
          if (ctx.frame === 241) {
            expect(respawnPointOf(e)?.position).toEqual({ x: 10, y: 0, z: 0 });
            expect(T.x[e]).toBe(10);
            respawned = true;
          }
        },
      ],
    }),
  );
  guest.init(createGameConfig());
  const result = simulate(guest, {
    frames: 300,
    script(frame, input) {
      if (frame === 60) press(input, 'E');
    },
  });
  expect(context.player).toBeGreaterThan(0);
  expect({ collected, opened, hurt, respawned }).toEqual({
    collected: true,
    opened: true,
    hurt: true,
    respawned: true,
  });
  expect(result.commandTags.flat()).toContain('play-sound');
  expect(host.warnings()).toEqual([]);
});
