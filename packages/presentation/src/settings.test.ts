import { expect, it } from 'vitest';
import { lightingOf, type GameDefinition } from '@gameable/sdk';
import {
  assertDefinitionSettings,
  definitionSettings,
  mergeDefinitionSettings,
  parseSettings,
} from './settings.js';
import race from './fixtures/race.json';

const legacy = { features: {}, world: {}, physics: {}, maxPlayers: 1, sendHz: 20 };
it('accepts legacy settings and returns independent data', () => {
  expect(parseSettings(legacy)).toEqual(legacy);
  expect(parseSettings(legacy).features).not.toBe(legacy.features);
  expect(definitionSettings({}, {})).toEqual(legacy);
});
it('retains the map race settings and approved engine-owned policy selections', () => {
  expect(parseSettings(race, race.gameplay.characters)).toEqual(race);
});
it.each([
  (s: typeof race) => {
    s.schemaVersion = 2;
  },
  (s: typeof race) => {
    s.ui.modules[0].id = 'https://evil.test/hud.js';
  },
  (s: typeof race) => {
    s.ui.modules[0].version = 2;
  },
  (s: typeof race) => {
    s.ui.modules.push(s.ui.modules[0]);
  },
  (s: typeof race) => {
    s.scene.renderer = 'https://evil.test/scene.js';
  },
  (s: typeof race) => {
    s.ui.theme.gameplay = 'UNRESOLVED';
  },
  (s: typeof race) => {
    s.ui.characters.changePolicy = 'leave-and-pick';
  },
  (s: typeof race) => {
    s.ui.hud.capacity = 13;
  },
  (s: typeof race) => {
    s.gameplay.match.countdownSeconds = 1;
  },
  (s: typeof race) => {
    s.gameplay.knock.duration = -1;
  },
  (s: typeof race) => {
    s.gameplay.walk.walkSpeed = Infinity;
  },
  (s: typeof race) => {
    s.gameplay.checkpoints.thresholds.reverse();
  },
  (s: typeof race) => {
    s.gameplay.checkpoints.points.pop();
  },
  (s: typeof race) => {
    s.gameplay.spawns.pop();
  },
  (s: typeof race) => {
    s.gameplay.movers[0].collider.rotation[3] = 2;
  },
  (s: typeof race) => {
    s.gameplay.movers[1].id = s.gameplay.movers[0].id;
  },
  (s: typeof race) => {
    s.gameplay.movers[0].collider.dims.pop();
  },
  (s: typeof race) => {
    s.gameplay.floors[0][3] = 0;
  },
  (s: typeof race) => {
    s.world.maxEntities = 12;
  },
  (s: typeof race) => {
    s.physics.gravity[1] = -20;
  },
])('rejects stale selectors, bounds and inconsistent module data %#', (mutate) => {
  const s = structuredClone(race);
  mutate(s);
  expect(() => parseSettings(s)).toThrow();
});
it('rejects unknown/stale keys and executable values at every level', () => {
  for (const s of [
    { ...legacy, rendererUrl: 'https://evil.test/a.js' },
    { ...legacy, physics: { wasmUrl: 'host-only' } },
    { ...legacy, schemaVersion: 1, world: { gravity: -20 } },
    { ...legacy, physics: { layers: { maxObjectLayers: 3 } } },
    { ...legacy, player: { spawn: [0, 0, 0] } },
    { ...legacy, world: { callback: () => {} } },
    { ...legacy, features: { characters: { motion: { stale: true } } } },
    { ...race, ui: { ...race.ui, hud: { ...race.ui.hud, render: () => {} } } },
    { ...race, schemaVersion: undefined },
  ])
    expect(() => parseSettings(s)).toThrow();
  expect(() => parseSettings(race, [])).toThrow('characters');
});
it('checks definition seats, gravity, camera, feature options and embedded gameplay data', () => {
  const s = parseSettings(race);
  const definition = {
    features: s.features,
    world: s.world,
    player: s.player,
    assets: s.gameplay!.characters,
    rules: { gameplay: s.gameplay },
  };
  expect(() => {
    assertDefinitionSettings(s, definition);
  }).not.toThrow();
  for (const d of [
    { ...definition, features: {} },
    { ...definition, world: { ...s.world, gravity: -20 } },
    { ...definition, player: { ...s.player, distance: 10 } },
    { ...definition, rules: {} },
    { ...definition, rules: { gameplay: { ...s.gameplay, spawns: [] } } },
    { ...definition, assets: [] },
    { ...definition, rules: { gameplay: { ...s.gameplay, run: () => {} } } },
  ])
    expect(() => {
      assertDefinitionSettings(s, d);
    }).toThrow();
});

it('validates settings-selected gesture touch without widening the legacy default', () => {
  expect(parseSettings({ ...race, input: { touch: 'gestures' } }).input).toEqual({
    touch: 'gestures',
  });
  expect(() => parseSettings({ ...race, input: { touch: 'unknown' } })).toThrow();
});

it('merges only guest declaration fields, replacing omitted fields and preserving host selections', () => {
  const stock = parseSettings({
    ...legacy,
    name: 'Stock',
    player: { camera: 'firstPerson' },
    input: { touch: 'sticks' },
  });
  const guest = {
    ...definitionSettings(
      { features: { multiplayer: { maxPlayers: 4, sendHz: 30 } }, world: { maxEntities: 256 } },
      { gravity: [0, -4, 0] },
    ),
    name: 'Untrusted',
    input: { touch: 'gestures' },
    ui: { script: 'evil' },
  };
  const result = mergeDefinitionSettings(stock, guest);
  expect(result).toEqual({
    ...legacy,
    features: { multiplayer: { maxPlayers: 4, sendHz: 30 } },
    world: { maxEntities: 256 },
    physics: { gravity: [0, -4, 0] },
    maxPlayers: 4,
    sendHz: 30,
    name: 'Stock',
    input: { touch: 'sticks' },
  });
  expect(stock.player).toEqual({ camera: 'firstPerson' });
});

it('validates merged definitions with the same closed schema and cross-field checks', () => {
  for (const invalid of [
    null,
    [],
    {},
    { ...legacy, maxPlayers: 0 },
    { ...legacy, sendHz: 61 },
    { ...legacy, features: { arbitrary: true } },
    { ...legacy, world: { gravity: -5 }, physics: { gravity: [0, -9, 0] } },
    { ...legacy, gameplay: { arbitrary: true } },
  ])
    expect(() => mergeDefinitionSettings(legacy, invalid)).toThrow();
  expect(mergeDefinitionSettings(legacy, legacy)).toEqual(legacy);
  expect(
    mergeDefinitionSettings({ ...legacy, gameplay: parseSettings(race).gameplay }, legacy).gameplay,
  ).toBeUndefined();
});

it('accepts features.vfx, as true or with a base post look, and still rejects unknown features', () => {
  expect(parseSettings({ ...legacy, features: { vfx: true } }).features).toEqual({ vfx: true });
  const look = {
    post: { bloom: 0.5, vignette: 0.2, toneMapping: 'aces', tint: { x: 1, y: 0.9, z: 0.8 } },
  };
  expect(parseSettings({ ...legacy, features: { vfx: look } }).features).toEqual({ vfx: look });
  expect(definitionSettings({ features: { vfx: true } }, {}).features).toEqual({ vfx: true });
  expect(mergeDefinitionSettings(legacy, { ...legacy, features: { vfx: look } }).features).toEqual({
    vfx: look,
  });
  for (const features of [
    { vfx: true, arbitrary: true },
    { vfx: 'yes' },
    { vfx: { particles: true } },
    { vfx: { post: { bloom: -1 } } },
    { vfx: { post: { vignette: 2 } } },
    { vfx: { post: { toneMapping: 'filmic' } } },
  ])
    expect(() => parseSettings({ ...legacy, features })).toThrow(/^Invalid settings\.+features\./);
});

it('accepts per-game solver steps and joint capacity', () => {
  const physics = { solver: { velocitySteps: 4, positionSteps: 1 }, maxJoints: 2048 };
  expect(parseSettings({ ...legacy, physics }).physics).toEqual(physics);
});
it.each([0, 33, 1.5])('rejects velocitySteps %s', (velocitySteps) => {
  expect(() => parseSettings({ ...legacy, physics: { solver: { velocitySteps } } })).toThrow();
});
it.each([0, 17, 1.5])('rejects positionSteps %s', (positionSteps) => {
  expect(() => parseSettings({ ...legacy, physics: { solver: { positionSteps } } })).toThrow();
});
it('accepts the XY physics plane and preserves it in definition settings', () => {
  const settings = parseSettings({ ...legacy, physics: { plane: 'xy' } });
  expect(settings.physics.plane).toBe('xy');
  expect(definitionSettings({}, settings.physics).physics.plane).toBe('xy');
});
it('rejects unsupported physics planes with the setting key', () => {
  expect(() => parseSettings({ ...legacy, physics: { plane: 'xz' } })).toThrow('physics.plane');
});

it('takes a lighting block, and names the field and what it may be when one is wrong', () => {
  const lighting = {
    style: 'night',
    quality: 'auto',
    sun: { color: 'moon', intensity: 0.4, elevation: 40 },
    sky: false,
    lamps: [
      { near: 'door', color: 'warm', shadows: true },
      { kind: 'spot', at: [0, 3, 0], aim: 'table', cone: 25, color: '#ffcc88' },
    ],
    place: { captured: 0.2, relight: 1 },
    characters: { wrap: 0.4 },
    shadows: { quality: 'auto', casters: ['prop.statue'] },
    meshProbes: true,
  };
  expect(parseSettings({ ...legacy, lighting }).lighting).toEqual(lighting);
  expect(() => parseSettings({ ...legacy, lighting: { style: 'sunny' } })).toThrow(
    'Invalid settings.lighting.style: one of captured, daylight',
  );
  expect(() =>
    parseSettings({ ...legacy, lighting: { lamps: [{ near: 'door', color: 'beige' }] } }),
  ).toThrow('lighting.lamps[0].color: #rrggbb or one of white');
  expect(() => parseSettings({ ...legacy, lighting: { lamps: [{ color: 'warm' }] } })).toThrow(
    'Invalid settings.lighting.lamps[0]: give it `at` (a point) or `near` (a thing)',
  );
  const spot = { kind: 'spot', at: [0, 2, 0] };
  expect(() =>
    parseSettings({ ...legacy, lighting: { lamps: [spot, spot, spot, spot, spot] } }),
  ).toThrow('at most four spots');
  expect(() => parseSettings({ ...legacy, lighting: { glow: 1 } })).toThrow('lighting.glow');
});

it('takes lighting from the definition, keeps a settings.json one, and refuses two that differ', () => {
  const lighting = { style: 'night' as const, lamps: [{ near: 'door' }] };
  expect(definitionSettings({ lighting }, {}).lighting).toEqual(lighting);
  expect(definitionSettings({}, {}).lighting).toBeUndefined();
  // Either side alone, or both the same: fine.
  assertDefinitionSettings({ ...legacy, lighting }, {});
  assertDefinitionSettings(legacy, { lighting });
  assertDefinitionSettings({ ...legacy, lighting }, { lighting });
  expect(() => {
    assertDefinitionSettings({ ...legacy, lighting }, { lighting: { style: 'noir' } });
  }).toThrow('Host/guest settings mismatch: lighting');
  // The describe-only guest's block wins; without one, the stock's stays.
  const stock = { ...legacy, lighting: { style: 'daylight' as const } };
  expect(mergeDefinitionSettings(stock, { ...legacy, lighting }).lighting).toEqual(lighting);
  expect(mergeDefinitionSettings(stock, legacy).lighting).toEqual({ style: 'daylight' });
  // A wrong block in the definition is named as settings.json's would be.
  expect(() => definitionSettings({ lighting: { style: 'dusk' as never } }, {})).toThrow(
    'Invalid settings.lighting.style',
  );
});

it("checks each level's own lighting as settings.json's, naming the level", () => {
  const lamp = { near: 'door' };
  const level = { format: 1 as const, actors: [] };
  expect(() =>
    definitionSettings(
      { levels: { night: { ...level, lighting: { style: 'night', lamps: [lamp] } } } },
      {},
    ),
  ).not.toThrow();
  expect(() =>
    definitionSettings(
      { levels: { night: { ...level, lighting: { style: 'dusk' as never } } } },
      {},
    ),
  ).toThrow('Invalid settings.levels.night.lighting.style');
  expect(() =>
    definitionSettings({ level: { ...level, lighting: { lamps: [{ color: 'warm' }] } } }, {}),
  ).toThrow('Invalid settings.level.lighting.lamps[0]: give it');
});

it("takes the start level's lighting into the settings, as the SDK's lightingOf does", () => {
  const level = { format: 1 as const, actors: [] };
  const night = { style: 'night' as const };
  const games: GameDefinition[] = [
    { lighting: { style: 'daylight' as const }, level: { ...level, lighting: night } },
    {
      lighting: { style: 'daylight' as const },
      levels: { a: level, b: { ...level, lighting: night } },
      startLevel: 'b',
    },
    { levels: { a: { ...level, lighting: night } } },
    { lighting: { style: 'noir' as const } },
  ];
  for (const game of games) expect(definitionSettings(game, {}).lighting).toEqual(lightingOf(game));
});
