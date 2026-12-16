// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fixture from '../../../packages/presentation/src/fixtures/race.json';
import { model } from '../../../packages/presentation/src/testing';
import { parseSettings } from './settings';

const state = vi.hoisted(() => ({
  engines: [] as { dispose: ReturnType<typeof vi.fn>; start: ReturnType<typeof vi.fn> }[],
  multiplayer: [] as Record<string, unknown>[],
  failSandbox: false,
  frame: undefined as (() => void) | undefined,
  hud: undefined as { set(json: string): boolean } | undefined,
  characterReady: false,
  characterMissing: false,
  onFailed: undefined as ((info: { entity: number }) => void) | undefined,
  inputOptions: {},
  requestLock: vi.fn(),
  notify: () => {},
  badgeOptions: {},
  netChange: undefined as (() => void) | undefined,
  offScene: vi.fn(),
  offPlayers: vi.fn(),
  shutdown: vi.fn(),
  adapterDispose: vi.fn(),
  waitCleanup: undefined as Promise<void> | undefined,
  settings: {},
  net: {
    state: 'joined',
    closeReason: '',
    room: 'ROOM42',
    players: [] as { id: number; look?: string }[],
    localPlayer: 0,
    localEntity: 1,
    onChange: (callback: () => void) => {
      state.notify = callback;
      state.netChange = callback;
      return () => {
        state.netChange = undefined;
      };
    },
    send: vi.fn(),
    setLook: vi.fn(),
  },
}));
vi.mock('@gameable/core', () => ({
  installGameRuntime: () => () => {},
  resolveFeatures: () => Promise.resolve([]),
  bindFeatures: () =>
    Promise.resolve(
      new Map([
        [
          'characters',
          {
            entryOf: () => (state.characterMissing ? null : { ready: state.characterReady }),
            dispose() {},
          },
        ],
      ]),
    ),
  createEngine: () => {
    const engine = {
      ctx: {},
      get: () => state.net,
      events: {
        on: (name: string, callback: () => void) => {
          if (name === 'engine:frame') state.frame = callback;
          return () => {};
        },
      },
      stop: vi.fn(),
      start: vi.fn(),
      dispose: vi.fn(async () => {
        await state.waitCleanup;
      }),
    };
    state.engines.push(engine);
    return Promise.resolve(engine);
  },
}));
vi.mock('gameable/presentation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('gameable/presentation')>()),
  // Drawing has dedicated scene/visual tests; exercise its session ownership here.
  installCourseScene: () => state.offScene,
  installPlayerVisuals: () => state.offPlayers,
}));
vi.mock('@gameable/audio', () => ({ audio: () => ({}) }));
vi.mock('@gameable/input', () => ({
  input: (options: Record<string, unknown>) => {
    state.inputOptions = options;
    return { service: { requestPointerLock: state.requestLock } };
  },
}));
vi.mock('@gameable/physics-jolt', () => ({ physics: () => ({}) }));
// Prediction has its own tests (prediction.test.ts); these cover the menu and session flow.
vi.mock('./predictionMovers', () => ({ predictionMovers: () => ({}) }));
vi.mock('./predictionCourse', () => ({ installPredictionCourse: () => {} }));
vi.mock('./predictedCharacter', () => ({ wirePredictedCharacter: () => {} }));
vi.mock('@gameable/splat', () => ({ splat: () => ({}) }));
vi.mock('@gameable/world', () => ({
  world: () => ({}),
  createWorldBridge: () => ({ dispose() {} }),
}));
vi.mock('@gameable/character/features', () => ({
  characterFeature: (options: { onLoadFailed: typeof state.onFailed }) => {
    state.onFailed = options.onLoadFailed;
    return {};
  },
}));
vi.mock('@gameable/rooms/features', () => ({
  multiplayerFeature: (options: Record<string, unknown>) => {
    state.multiplayer.push(options);
    return {};
  },
}));
vi.mock('gameable/host/features', () => ({
  listPublicRooms: () =>
    Promise.resolve({ rooms: [], state: 'open', close() {}, onChange: () => () => {} }),
}));
vi.mock('@gameable/net/solo', () => ({
  startPlaySolo: () => Promise.resolve({ connection: {}, stop() {} }),
}));
vi.mock('@gameable/net/client', () => ({
  attachRoomClient: async (options: {
    slot: { attach(loop: unknown, ctx: unknown): Promise<void> };
    badge: Record<string, unknown>;
  }) => {
    state.badgeOptions = options.badge;
    await options.slot.attach({}, {});
    const badge = document.createElement('div');
    badge.className = 'aos-room';
    document.body.append(badge);
    return { dispose: () => badge.remove() };
  },
}));
vi.mock('@gameable/wasm-host', () => ({
  createGameSlot: () => ({ module: {}, attach: () => Promise.resolve() }),
  createEngineAdapter: (_engine: unknown, options: { hud: typeof state.hud }) => {
    state.hud = options.hud;
    return { dispose: state.adapterDispose };
  },
  createEngineHost: () => ({}),
  createSandbox: () =>
    state.failSandbox
      ? Promise.reject(new Error('sandbox failed'))
      : Promise.resolve({ shutdown: state.shutdown }),
  createHostLoop: () => ({}),
}));
vi.mock('./level', () => ({ prepareLevel: () => Promise.resolve() }));
vi.mock('./settings', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./settings')>()),
  assertRuntimeComposition() {},
  bundleGuest: () => ({}),
  loadPlayerData: () =>
    Promise.resolve({
      manifest: { gameId: 'race-modular', version: '1.2.3' },
      bundleUrl: new URL('https://storage.test/game/1.2.3/'),
      settings: state.settings,
      assets: { assets: [] },
    }),
}));
import { start } from './player';
function click(label: string) {
  const button = [...document.querySelectorAll('button')].find(
    (button) => button.textContent === label && !button.closest('[hidden]'),
  );
  expect(button, label).toBeDefined();
  button!.click();
}
async function flush() {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}
const options = () => ({
  storageBase: 'https://storage.test/',
  gameId: 'race-modular',
  manifest: {},
  mount: document.body,
  mode: 'online' as const,
  roomsUrl: 'wss://rooms.test/',
});
beforeEach(() => {
  vi.stubGlobal('__ENGINE_VERSION__', '0.0.0');
  vi.stubGlobal('__ENGINE_COMPOSITION__', {});
  vi.stubGlobal('__GUEST_CONTRACT__', 'test');
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve({ status: 200, json: () => Promise.resolve({ characters: [] }) })),
  );
  state.engines.length = 0;
  state.multiplayer.length = 0;
  state.failSandbox = false;
  state.frame = undefined;
  state.hud = undefined;
  state.badgeOptions = {};
  state.netChange = undefined;
  state.notify = () => {};
  state.characterReady = false;
  state.characterMissing = false;
  state.net.players = [{ id: 0 }];
  state.net.room = 'ROOM42';
  state.net.state = 'joined';
  state.net.closeReason = '';
  state.net.send.mockReturnValue(true);
  localStorage.clear();
  state.waitCleanup = undefined;
  state.settings = parseSettings(fixture);
  vi.clearAllMocks();
});
afterEach(() => {
  Reflect.deleteProperty(document, 'exitPointerLock');
  Reflect.deleteProperty(document, 'pointerLockElement');
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});
it('runs two start/leave cycles and waits for engine cleanup before showing menu', async () => {
  const shell = await start(options());
  await flush();
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  click('Find a race');
  await flush();
  expect(state.engines).toHaveLength(1);
  expect(document.querySelector('.gm-gameplay')?.getAttribute('data-gameable-theme')).toBe(
    'raceCandy',
  );
  expect(document.querySelector('.gm-hint')?.textContent).toBe(fixture.ui.hint.text);
  let finish!: () => void;
  state.waitCleanup = new Promise<void>((resolve) => {
    finish = resolve;
  });
  click('Leave');
  await flush();
  expect(document.body.textContent).not.toContain('How do you want to play?');
  finish();
  await flush();
  expect(document.body.textContent).toContain('How do you want to play?');
  state.waitCleanup = undefined;
  click('Find a race');
  await flush();
  expect(state.engines).toHaveLength(2);
  click('Leave');
  await flush();
  expect(state.engines.every((engine) => engine.dispose.mock.calls.length === 1)).toBe(true);
  expect(state.offScene).toHaveBeenCalledTimes(2);
  expect(state.offPlayers).toHaveBeenCalledTimes(2);
  await shell.dispose();
  expect(document.body.children).toHaveLength(0);
});
it('chooses a character before direct join and sends the immutable version', async () => {
  const shell = await start({ ...options(), roomCode: 'ABCD' });
  await flush();
  expect(state.engines).toHaveLength(0);
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  expect(state.multiplayer[0]).toMatchObject({
    game: 'race-modular',
    version: '1.2.3',
    room: 'ABCD',
  });
  await shell.dispose();
});
it('cleans a partial boot, shows the error and permits another start', async () => {
  state.failSandbox = true;
  const shell = await start({ ...options(), roomCode: 'ABCD' });
  await flush();
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  expect(state.engines[0].dispose).toHaveBeenCalledOnce();
  expect(state.adapterDispose).toHaveBeenCalledOnce();
  expect(state.offScene).toHaveBeenCalledOnce();
  expect(state.offPlayers).toHaveBeenCalledOnce();
  expect(document.querySelector('.gm-gameplay')).toBeNull();
  expect(document.querySelector('.gm-hint')).toBeNull();
  expect(document.querySelector('.gm-warning')).toBeNull();
  expect(document.body.textContent).toContain('sandbox failed');
  expect(document.querySelector('canvas')).toBeNull();
  click('Back to menu');
  await flush();
  state.failSandbox = false;
  click('Find a race');
  await flush();
  expect(state.engines).toHaveLength(2);
  await shell.dispose();
});
it('keeps immediate startup for games without menu settings', async () => {
  const settings = parseSettings(fixture);
  delete settings.ui;
  state.settings = settings;
  const session = await start(options());
  expect(state.engines).toHaveLength(1);
  expect(document.body.textContent).not.toContain('LOCK IN');
  await session.dispose();
});

it('measures the room badge and releases its observer and resize listener on leave', async () => {
  const observe = vi.fn();
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = observe;
      disconnect = disconnect;
    },
  );
  const add = vi.spyOn(window, 'addEventListener');
  const remove = vi.spyOn(window, 'removeEventListener');
  const shell = await start({ ...options(), roomCode: 'ABCD' });
  await flush();
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  const badge = document.querySelector('.aos-room');
  expect(observe).toHaveBeenCalledWith(badge);
  expect(
    document
      .querySelector<HTMLElement>('.gm-match-hud')
      ?.style.getPropertyValue('--race-badge-bottom'),
  ).toBe('0px');
  const resize = add.mock.calls.find(([name]) => name === 'resize')?.[1];
  expect(resize).toBeDefined();
  click('Leave');
  await flush();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(remove).toHaveBeenCalledWith('resize', resize);
  await shell.dispose();
  add.mockRestore();
  remove.mockRestore();
});

it('releases the room client and observer if badge setup fails during boot', async () => {
  const disconnect = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {
        throw new Error('badge setup failed');
      }
      disconnect = disconnect;
    },
  );
  const shell = await start({ ...options(), roomCode: 'ABCD' });
  await flush();
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(document.querySelector('.aos-room')).toBeNull();
  expect(state.engines[0].dispose).toHaveBeenCalledOnce();
  expect(document.body.textContent).toContain('badge setup failed');
  await shell.dispose();
});

async function joinQuick(label = 'Find a race') {
  const shell = await start(options());
  await flush();
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  click(label);
  await flush();
  return shell;
}
function draw(race = model()) {
  state.hud!.set(JSON.stringify({ race }));
  state.frame!();
  return race;
}
it('places Leave on the badge, Change in the controls, unlocks and gates picker readiness', async () => {
  const unlock = vi.fn();
  Object.defineProperty(document, 'exitPointerLock', { configurable: true, value: unlock });
  state.characterReady = true;
  const shell = await joinQuick();
  const race = draw();
  expect(document.querySelector('.aos-room')!.textContent).toContain('Leave');
  expect(document.querySelector('.gm-match-controls')!.textContent).toContain('Change character');
  click('Change character');
  expect(unlock).toHaveBeenCalledOnce();
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { code: 'KeyR', bubbles: true }),
  );
  expect(state.net.send).not.toHaveBeenCalled();
  click('Cancel');
  await flush();
  expect(state.net.setLook).not.toHaveBeenCalled();
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR' }));
  expect(state.net.send).toHaveBeenCalledWith('race-ready', null);
  click('Change character');
  click('Play as the default character');
  click('Use');
  await flush();
  expect(state.net.setLook).toHaveBeenCalledWith(undefined);
  expect(state.engines).toHaveLength(1);
  race.roster[0].spectator = true;
  draw(race);
  const change = [...document.querySelectorAll('button')].find(
    (b) => b.textContent === 'Change character',
  )!;
  expect(change.hidden).toBe(true);
  change.click();
  expect(document.querySelector('[aria-modal="true"]')).toBeNull();
  await shell.dispose();
});
it('clears failure on same-entity look replacement before Loaded, including late success', async () => {
  const shell = await joinQuick();
  const race = draw();
  state.onFailed!({ entity: 7 });
  draw(race);
  state.net.players = [{ id: 0, look: 'replacement' }];
  race.phase = 'loading';
  race.roster[0].ready = true;
  draw(race);
  expect(state.net.send).not.toHaveBeenCalledWith('race-loaded', expect.anything());
  state.characterReady = true;
  draw(race);
  expect(state.net.send).toHaveBeenCalledWith('race-loaded', { round: 1 });
  draw(race);
  expect(state.net.send.mock.calls.filter(([name]) => name === 'race-loaded')).toHaveLength(1);
  // A success clears the failure even when no new look arrives.
  state.onFailed!({ entity: 7 });
  draw(race);
  state.characterReady = false;
  race.round = 2;
  draw(race);
  expect(state.net.send.mock.calls.filter(([name]) => name === 'race-loaded')).toHaveLength(1);
  await shell.dispose();
});
it.each(['Find a race', 'Create Room'])(
  'rejoins the assigned room after %s and retains the joined look',
  async (label) => {
    const shell = await joinQuick(label);
    const look = 'https://app-origin.gameable.com/companion/public/me/tove/character.json';
    state.net.players = [{ id: 0, look }];
    state.net.state = 'closed';
    state.net.closeReason = 'idle';
    // Connection screen polls through its registered net listener.
    state.notify();
    let finish!: () => void;
    state.waitCleanup = new Promise<void>((resolve) => {
      finish = resolve;
    });
    click('Rejoin');
    await flush();
    expect(state.multiplayer).toHaveLength(1);
    finish();
    await flush();
    expect(state.multiplayer[1]).toMatchObject({ room: 'ROOM42', look });
    state.waitCleanup = undefined;
    await shell.dispose();
  },
);
it('hides the hint only after lock succeeds and selects gesture-only input from settings', async () => {
  state.settings = parseSettings({ ...fixture, input: { touch: 'gestures' } });
  const shell = await joinQuick();
  expect(state.inputOptions).toMatchObject({ touch: {}, overlay: false });
  const canvas = document.querySelector('canvas')!;
  const hint = document.querySelector<HTMLElement>('.gm-hint')!;
  canvas.click();
  expect(state.requestLock).toHaveBeenCalledOnce();
  expect(hint.hidden).toBe(false);
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: canvas });
  document.dispatchEvent(new Event('pointerlockchange'));
  expect(hint.hidden).toBe(true);
  await shell.dispose();
});

it('shows the selected catalog name in the menu and retains it after a canceled change', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        status: 200,
        json: () =>
          Promise.resolve({
            characters: [
              {
                name: 'Tove',
                link: 'https://app-origin.gameable.com/companion/public/me/tove/character.json',
              },
            ],
          }),
      }),
    ),
  );
  const shell = await start(options());
  await flush();
  click('Tove');
  click('LOCK IN');
  await flush();
  expect(document.body.textContent).toContain('Playing as Tove');
  click('Change');
  await flush();
  click('Cancel');
  await flush();
  expect(document.body.textContent).toContain('Playing as Tove');
  await shell.dispose();
});

it.each(['ABCD', 'quick', 'new'])(
  'reports assigned rooms after %s and clears the parent route on Leave',
  async (roomCode) => {
    state.net.room = 'ABCD';
    const onRoom = vi.fn();
    const roomPage = {
      location: { href: 'https://play.test/g/race-modular/race' },
      history: { replaceState: vi.fn() },
    };
    const copyLink = vi.fn().mockResolvedValue(undefined);
    const shell = await start({ ...options(), roomCode, onRoom, roomPage, copyLink });
    await flush();
    click('Play as the default character');
    click('LOCK IN');
    await flush();
    expect(onRoom).toHaveBeenCalledWith('ABCD');
    expect(state.badgeOptions).toMatchObject({ page: roomPage, copy: copyLink });
    click('Leave');
    await flush();
    expect(onRoom).toHaveBeenLastCalledWith(null);
    expect(state.netChange).toBeUndefined();
    await shell.dispose();
  },
);

it('normalizes the parent published look before character selection and joining', async () => {
  const shell = await start({
    ...options(),
    roomCode: 'ABCD',
    look: 'https://app.gameable.com/avataros_main/tove',
  });
  await flush();
  click('LOCK IN');
  await flush();
  expect(state.multiplayer[0]).toMatchObject({
    look: 'https://app-origin.gameable.com/companion/public/avataros_main/tove/character.json?quality=auto',
  });
  await shell.dispose();
});

it('an explicit empty parent look suppresses the saved look', async () => {
  localStorage.setItem(
    fixture.ui.characters.storageKey,
    'https://app.gameable.com/avataros_main/tove',
  );
  const shell = await start({ ...options(), roomCode: 'ABCD', look: '' });
  await flush();
  expect(
    [...document.querySelectorAll('button')].find((button) => button.textContent === 'LOCK IN')
      ?.disabled,
  ).toBe(true);
  await shell.dispose();
  localStorage.removeItem(fixture.ui.characters.storageKey);
});

it.each(['guest', 'character'] as const)(
  'replaces a saved look with the current Play choice (%s) before joining a room',
  async (choice) => {
    const key = fixture.ui.characters.storageKey;
    localStorage.setItem(key, 'https://app.gameable.com/avataros_main/tove');
    const next = 'https://app-origin.gameable.com/companion/public/artist/kai/character.json';
    const characters = choice === 'guest' ? [] : [{ name: 'Kai', link: next }];
    const look = choice === 'guest' ? undefined : next;
    const shell = await start({
      ...options(),
      roomCode: 'ABCD',
      loadCharacters: () => Promise.resolve({ state: 'ok', characters, choice }),
    });
    await flush();
    expect(document.body.textContent).toContain(
      choice === 'guest' ? 'Playing as guest' : 'Selected: Kai',
    );
    click('LOCK IN');
    await flush();
    expect(state.multiplayer).toHaveLength(1);
    expect(state.multiplayer[0].look).toBe(look);
    expect(localStorage.getItem(key)).toBe(look ?? null);
    await shell.dispose();
  },
);
it('wires configured race synth and awaits audio close through session resources', async () => {
  let finishClose!: () => void;
  const close = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finishClose = resolve;
      }),
  );
  const resume = vi.fn(async () => {});
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'suspended';
      resume = resume;
      close = close;
    },
  );
  const shell = await start(options());
  await flush();
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  click('Find a race');
  await flush();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }));
  expect(resume).toHaveBeenCalledOnce();
  click('Leave');
  await flush();
  expect(close).toHaveBeenCalledOnce();
  expect(document.body.textContent).not.toContain('How do you want to play?');
  finishClose();
  await flush();
  expect(document.body.textContent).toContain('How do you want to play?');
  await shell.dispose();
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyX' }));
  expect(resume).toHaveBeenCalledOnce();
});

it('uses parent character and studio callbacks for initial selection and in-place lobby swaps', async () => {
  const loadCharacters = vi.fn().mockResolvedValue({ state: 'signed-out' });
  const openStudio = vi.fn();
  const shell = await start({ ...options(), loadCharacters, openStudio });
  await flush();
  expect(loadCharacters).toHaveBeenCalledOnce();
  expect(document.body.textContent).toContain('Sign in to pick one of your characters');
  document.querySelector<HTMLAnchorElement>('a')!.click();
  expect(openStudio).toHaveBeenCalledOnce();
  click('Play as the default character');
  click('LOCK IN');
  await flush();
  click('Find a race');
  await flush();
  draw();
  loadCharacters.mockResolvedValueOnce({ state: 'unavailable' });
  click('Change character');
  await flush();
  expect(loadCharacters).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).toContain('Your characters could not be loaded');
  document.querySelector<HTMLAnchorElement>('.gm-character-screen a')!.click();
  expect(openStudio).toHaveBeenCalledTimes(2);
  click('Play as the default character');
  click('Use');
  await flush();
  expect(state.net.setLook).toHaveBeenCalledWith(undefined);
  expect(state.engines).toHaveLength(1);
  expect(fetch).not.toHaveBeenCalled();
  await shell.dispose();
});
