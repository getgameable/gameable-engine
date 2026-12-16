import { expect, it } from 'vitest';
import { actorCatalog, componentCatalog, defineActor, scene, PickupActor } from '../index';
import type { PropMeta } from './metadata';

it('describes all 57 premade actors and every default property', () => {
  const premade = actorCatalog().classes.filter((entry) => entry.premade);
  expect(premade).toHaveLength(57);
  for (const entry of premade) {
    expect(entry.description, entry.name).toBeTruthy();
    expect(['Markers', 'Volumes', 'Gameplay', 'Scene', 'World', 'Framework']).toContain(
      entry.category,
    );
    for (const [key, prop] of Object.entries(entry.props)) {
      expect(prop.description, `${entry.name}.${key}`).toBeTruthy();
      expect(prop.type ?? prop.oneOf).toBeTruthy();
    }
    expect(entry.components[0].name).toBe('root');
  }
  expect(premade.find((entry) => entry.name === 'Pickup')?.events).toContainEqual({
    name: 'onPickedUp',
    description: 'Called when a player successfully collects the reward.',
  });
});

it('describes all 31 components with JSON-safe metadata', () => {
  const catalog = componentCatalog();
  expect(catalog.catalogVersion).toBe(1);
  expect(catalog.components.map((entry) => entry.name).sort()).toEqual(
    [
      'audioComponent',
      'particleEffect',
      'worldWidget',
      'worldText',
      'cameraComponent',
      'sceneCaptureComponent',
      'sceneCaptureCubeComponent',
      'cameraArm',
      'topDownCamera',
      'scene',
      'box',
      'sphere',
      'capsule',
      'mesh',
      'characterBody',
      'rotatingMovement',
      'waypointMovement',
      'projectileMovement',
      'carryRiders',
      'interactable',
      'spline',
      'attachedActor',
      'radialForce',
      'physicsJoint',
      'senses',
      'flyingMovement',
      'characterMovement',
      'vehicleMovement',
      'gridMovement',
      'abilities',
      'inventoryComponent',
    ].sort(),
  );
  for (const entry of catalog.components) {
    expect(entry.description).toBeTruthy();
    for (const option of Object.values(entry.options)) expect(option.description).toBeTruthy();
  }
  expect(JSON.parse(JSON.stringify(catalog))).toEqual(catalog);
  expect(componentCatalog()).toEqual(catalog);
});

it('returns deterministic detached actor data including user defaults and optional metadata', () => {
  defineActor('CatalogUser', {
    components: { root: scene() },
    props: { count: 2, nested: { list: [1] }, empty: null },
  });
  defineActor('CatalogUserMetadata', {
    components: { root: scene() },
    props: { speed: 3 },
    category: 'My game',
    description: 'A custom mover.',
    propsMeta: { speed: { description: 'Speed.', min: 0, unit: 'metres/second' } },
  });
  defineActor('CatalogDerived', { ...PickupActor.spec });
  const catalog = actorCatalog();
  expect(catalog.catalogVersion).toBe(1);
  expect(JSON.parse(JSON.stringify(catalog))).toEqual(catalog);
  expect(actorCatalog()).toEqual(catalog);
  expect(catalog.classes.slice(-3).map((entry) => entry.name)).toEqual([
    'CatalogUser',
    'CatalogUserMetadata',
    'CatalogDerived',
  ]);
  expect(catalog.classes.slice(-3).every((entry) => !entry.premade)).toBe(true);
  expect(catalog.classes.find((entry) => entry.name === 'CatalogUser')?.props.count).toEqual({
    default: 2,
    description: '',
    type: 'number',
  });
  const user = catalog.classes.find((entry) => entry.name === 'CatalogUser')!;
  (user.props.nested.default as { list: number[] }).list.push(9);
  expect(actorCatalog()).not.toEqual(catalog);
});

it('rejects nonexistent metadata props and inconsistent types, bounds and enums before registration', () => {
  expect(() =>
    defineActor('CatalogBad', {
      components: { root: scene() },
      propsMeta: { missing: { description: 'Missing.' } },
    }),
  ).toThrow(/Unknown propsMeta/);
  const invalid: PropMeta[] = [
    { description: 'Low.', min: 3 },
    { description: 'High.', max: 1 },
    { description: 'Wrong type.', type: 'boolean' },
    { description: 'Reversed.', min: 3, max: 1 },
    { description: 'Nonfinite.', min: Infinity },
    { description: 'Values without enum.', values: ['2'] },
    { description: 'Wrong vector.', type: 'vec3' },
  ];
  for (const meta of invalid)
    expect(() =>
      defineActor('CatalogBad', {
        components: { root: scene() },
        props: { count: 2 },
        propsMeta: { count: meta },
      }),
    ).toThrow();
  expect(() =>
    defineActor('CatalogBad', {
      components: { root: scene() },
      props: { mode: 'loop' },
      propsMeta: { mode: { description: 'Mode.', type: 'enum', values: ['once'] } },
    }),
  ).toThrow();
  expect(() =>
    defineActor('CatalogGood', {
      components: { root: scene() },
      props: { count: 2, mode: 'loop', point: [0, 1, 2] },
      propsMeta: {
        count: { description: 'Count.', min: 2, max: 2 },
        mode: { description: 'Mode.', type: 'enum', values: ['loop', 'once'] },
        point: { description: 'Point.', type: 'vec3' },
      },
    }),
  ).not.toThrow();
});

it('accepts non-empty prop groups and rejects invalid groups before registration', () => {
  for (const group of ['', '   ', 0, false, null, [], {}])
    expect(() =>
      defineActor('CatalogBadGroup', {
        components: { root: scene() },
        props: { count: 2 },
        propsMeta: { count: { description: 'Count.', group } as PropMeta },
      }),
    ).toThrow(/Invalid propsMeta group/);
  defineActor('CatalogGoodGroup', {
    components: { root: scene() },
    props: { count: 2 },
    propsMeta: { count: { description: 'Count.', group: 'Shared tuning' } },
  });
  expect(
    actorCatalog().classes.find((entry) => entry.name === 'CatalogGoodGroup')?.props.count,
  ).toMatchObject({ default: 2, group: 'Shared tuning' });
  const entries = Object.fromEntries(actorCatalog().classes.map((entry) => [entry.name, entry]));
  for (const key of ['lockedBy', 'lockedPrompt', 'lockedMessage', 'consumeKey']) {
    expect(entries.HingedDoor.props[key].group).toBe('Door kit');
    expect(entries.Lever.props[key]).toEqual(entries.HingedDoor.props[key]);
  }
});

it('describes nullable seats, vector/color triples, waves, rewards and tuple paths', () => {
  const entries = Object.fromEntries(actorCatalog().classes.map((entry) => [entry.name, entry]));
  expect(entries.LevelSettings.props.killHeight).toMatchObject({
    oneOf: [
      expect.objectContaining({ type: 'number' }),
      expect.objectContaining({ type: 'boolean' }),
    ],
    nullable: true,
    default: null,
    unit: 'metres',
  });
  expect(entries.PlayerStart.props.seat).toMatchObject({
    type: 'number',
    nullable: true,
    default: null,
  });
  for (const entry of Object.values(entries))
    for (const key of ['halfExtents', 'openOffset', 'launch', 'scale']) {
      if (Object.hasOwn(entry.props, key) && !(entry.name === 'ParticleEffect' && key === 'scale'))
        expect(entry.props[key].type, `${entry.name}.${key}`).toBe('vec3');
    }
  expect(entries.MeshActor.props.tint).toMatchObject({ type: 'color', min: 0, max: 1 });
  expect(entries.Spawner.props.waves).toMatchObject({
    type: 'array',
    items: {
      type: 'object',
      fields: {
        count: { type: 'number', unit: 'actors' },
        every: { type: 'number', unit: 'seconds' },
        delay: { type: 'number', unit: 'seconds', optional: true },
      },
    },
  });
  expect(entries.Pickup.props.give.oneOf).toHaveLength(4);
  expect(entries.Pickup.props.give).not.toHaveProperty('type');
  expect(entries.MovingPlatform.props.points).toMatchObject({
    default: [[0, 2, 0]],
    type: 'array',
    items: { type: 'vec3', unit: 'metres' },
  });
});

it('validates nested defaults, nullable numbers, vectors, colors and every reward branch', () => {
  const entries = Object.fromEntries(actorCatalog().classes.map((entry) => [entry.name, entry]));
  const valid: [unknown, PropMeta][] = [
    [null, entries.PlayerStart.props.seat],
    [2, entries.PlayerStart.props.seat],
    [[[1, 2, 3]], entries.MovingPlatform.props.points],
    [[{ x: 1, y: 2, z: 3 }], entries.MovingPlatform.props.points],
    [[{ count: 1, every: 0.5, delay: 2 }], entries.Spawner.props.waves],
    ...[{ heal: 10 }, { item: 'key', count: 1 }, { score: 5 }, 'custom'].map(
      (value): [unknown, PropMeta] => [value, entries.Pickup.props.give],
    ),
    [[0, 0.5, 1], entries.MeshActor.props.tint],
  ];
  for (const [index, [value, meta]] of valid.entries())
    expect(() =>
      defineActor(`NestedGood${String(index)}`, {
        components: { root: scene() },
        props: { value },
        propsMeta: { value: meta },
      }),
    ).not.toThrow();
  const invalid: [unknown, PropMeta][] = [
    ['0', entries.PlayerStart.props.seat],
    [null, { description: 'Required.', type: 'number' }],
    [[[1, 2]], entries.MovingPlatform.props.points],
    [[[1, 2, Infinity]], entries.MovingPlatform.props.points],
    [[{ count: '1', every: 1 }], entries.Spawner.props.waves],
    [[{ count: 1 }], entries.Spawner.props.waves],
    [[{ count: 1, every: 1, delay: -1 }], entries.Spawner.props.waves],
    [[{ count: 1, every: 1, extra: 2 }], entries.Spawner.props.waves],
    ...[{ heal: '10' }, { item: 'key' }, { score: 1, heal: 2 }, 'other', null].map(
      (value): [unknown, PropMeta] => [value, entries.Pickup.props.give],
    ),
    [[0, -0.1, 1], entries.MeshActor.props.tint],
    [[0, 0, 1.1], entries.MeshActor.props.tint],
    [[1, 1], entries.MeshActor.props.tint],
    [{ x: 0, y: 0, z: 0 }, entries.MeshActor.props.tint],
    [
      [],
      {
        description: 'Bad items.',
        type: 'array',
        items: { description: 'Bad bounds.', type: 'number', min: 2, max: 1 },
      },
    ],
    [1, { description: 'No variants.', oneOf: [] }],
    [
      1,
      {
        description: 'Ambiguous.',
        oneOf: [
          { description: 'A.', type: 'number' },
          { description: 'B.', type: 'number' },
        ],
      },
    ],
  ];
  for (const [value, meta] of invalid)
    expect(() =>
      defineActor('NestedBad', {
        components: { root: scene() },
        props: { value },
        propsMeta: { value: meta },
      }),
    ).toThrow();
});
