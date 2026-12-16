import { expect, it } from 'vitest';
import { parseSettings, settingsPlan, onlineRoomOptions } from './settings';
const settings = {
  features: {},
  world: { gravity: -9.81, maxEntities: 512 },
  physics: { gravity: [0, -9.81, 0] as const },
  maxPlayers: 1,
  sendHz: 20,
  player: { camera: 'thirdPerson' as const, distance: 5, height: 2 },
};
it('preserves physics, world and declarative camera settings', () => {
  const parsed = parseSettings(settings);
  expect(settingsPlan(parsed, 'solo')).toMatchObject({
    physics: true,
    multiplayer: false,
    definition: { world: settings.world, player: settings.player },
  });
});
it('normalizes feature switches and selects client physics from prediction', () => {
  const normal = parseSettings({
    ...settings,
    features: { characters: false, multiplayer: { maxPlayers: 6 } },
  });
  expect(settingsPlan(normal, 'online')).toMatchObject({
    features: { multiplayer: { maxPlayers: 6 } },
    physics: false,
    multiplayer: true,
  });
  expect(
    settingsPlan(
      { ...normal, features: { characters: true, multiplayer: { predict: true } } },
      'solo',
    ),
  ).toMatchObject({ features: { characters: {} }, physics: true, predict: true });
});
it('plays a single-player game locally from an online link', () => {
  expect(settingsPlan(settings, 'online')).toMatchObject({
    mode: 'solo',
    multiplayer: false,
    physics: true,
  });
});
it.each([
  null,
  {},
  { ...settings, features: { unknown: true } },
  { ...settings, features: { characters: 'yes' } },
  { ...settings, physics: { wasmUrl: 'https://other.test/runtime' } },
  { ...settings, maxPlayers: 0 },
  { ...settings, sendHz: 0 },
  { ...settings, world: { maxEntities: -1 } },
  { ...settings, player: { camera: 'unknown' } },
  { ...settings, player: { sensitivity: NaN } },
  { ...settings, player: { prefab: {} } },
])('rejects malformed or non-declarative settings', (value) => {
  expect(() => parseSettings(value)).toThrow();
});

it('online requests pin the resolved identity and select the requested room', () => {
  const identity = { gameId: 'tiny-game', version: '1.0.0' };
  expect(
    onlineRoomOptions(identity, { roomCode: 'ABCD', roomsUrl: 'https://rooms.test/' }),
  ).toEqual({
    game: 'tiny-game',
    version: '1.0.0',
    url: 'https://rooms.test/',
    room: 'ABCD',
    newRoom: false,
  });
  expect(onlineRoomOptions(identity, { roomCode: 'new' })).toMatchObject({
    room: undefined,
    newRoom: true,
  });
  expect(onlineRoomOptions(identity, { roomCode: 'quick' })).toMatchObject({
    room: undefined,
    newRoom: false,
  });
});

it('checks embedded schema 2 composition and retains schema 1 compatibility rules', async () => {
  const { assertRuntimeComposition } = await import('./settings');
  const { validateBundleManifest, compositionId } = await import('@gameable/bundle');
  const versions = { core: '1.0.0', modules: [{ id: 'net', version: '2.0.0' }] };
  const runtime = {
    ...versions,
    compositionId: await compositionId(versions),
    guestContract: 'gameable:engine@0.2.0',
  };
  const base = {
    gameId: 'tiny-game',
    version: '1.0.0',
    slug: 'tiny-game',
    guest: { entry: 'game.js' },
    settings: 'settings.json',
    assets: 'assets.json',
    files: ['game.js', 'settings.json', 'assets.json'].map((path) => ({
      path,
      bytes: 0,
      sha256: '0'.repeat(64),
      contentType: 'application/json',
    })),
  };
  const manifest = validateBundleManifest({ ...base, schemaVersion: 2, engine: runtime });
  expect(() =>
    assertRuntimeComposition(manifest, runtime, runtime.core, runtime.guestContract),
  ).not.toThrow();
  expect(() =>
    assertRuntimeComposition(
      manifest,
      { ...runtime, modules: [] },
      runtime.core,
      runtime.guestContract,
    ),
  ).toThrow('engine composition mismatch');
  const legacy = validateBundleManifest({
    ...base,
    schemaVersion: 1,
    engine: { version: '1.0.0', guestContract: runtime.guestContract },
    modules: [{ id: 'characters', version: '1.0.0' }],
  });
  expect(() =>
    assertRuntimeComposition(legacy, runtime, runtime.core, runtime.guestContract),
  ).not.toThrow();
  expect(() => assertRuntimeComposition(legacy, runtime, '1.0.1', runtime.guestContract)).toThrow(
    'Incompatible engine or guest contract',
  );
});

it('retains versioned engine-owned presentation settings and rejects stale renderer URLs', () => {
  const authored = {
    ...settings,
    schemaVersion: 1,
    ui: {
      theme: { shell: 'gameable', gameplay: 'raceCandy' },
      modules: [{ id: 'hud', version: 1, source: 'race' }],
    },
  };
  expect(parseSettings(authored)).toEqual(authored);
  expect(() =>
    parseSettings({ ...authored, ui: { renderer: 'https://other.test/hud.js' } }),
  ).toThrow();
  expect(() =>
    parseSettings({ ...authored, ui: { modules: [{ id: 'hud', version: 2 }] } }),
  ).toThrow();
});
