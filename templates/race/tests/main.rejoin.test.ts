// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { RaceStart } from '../src/startMenu';
import { RaceInstance, raceSession } from '../src/instance';

const mocks = vi.hoisted(() => ({
  chooseStart: vi.fn(),
  runSessions: vi.fn(),
  chooseRoom: vi.fn(),
}));
vi.mock('../src/startMenu', () => ({ chooseStart: mocks.chooseStart }));
vi.mock('gameable/game-host', async (original) => ({
  ...(await original<typeof import('gameable/game-host')>()),
  runSessions: mocks.runSessions,
}));
vi.mock('gameable/net/page', async (original) => ({
  ...(await original<typeof import('gameable/net/page')>()),
  chooseRoom: mocks.chooseRoom,
}));

it('uses packaged sessions, preserves a resolved rejoin and opens the menu after Leave', async () => {
  history.replaceState(null, '', '/?room=quick');
  const start: RaceStart = { look: undefined, mode: { kind: 'quick' } };
  const rejoin: RaceStart = {
    look: 'https://app-origin.gameable.com/current/character.json',
    mode: { kind: 'join', code: 'KQTX' },
  };
  mocks.chooseStart.mockResolvedValue(start);
  await import('../src/main');
  expect(mocks.runSessions).toHaveBeenCalledWith({ menu: raceSession });
  const first = await raceSession(undefined);
  expect(first.instance).toBeInstanceOf(RaceInstance);
  Object.defineProperty(first.instance, 'rejoin', { value: rejoin });
  const joined = await raceSession(first.instance as RaceInstance);
  expect(mocks.chooseStart).toHaveBeenCalledTimes(1);
  expect(location.search).toBe('?room=quick');
  mocks.chooseRoom.mockResolvedValue({ multiplayer: {}, mode: rejoin.mode });
  // Locked menu choices are used by the room hook, rather than rereading ?room=quick.
  const online = await joined.online!();
  await online.chooseOnlineRoom({}, 1, vi.fn());
  expect(mocks.chooseRoom).toHaveBeenCalledWith(
    rejoin.mode,
    expect.objectContaining({ look: rejoin.look }),
  );
  await raceSession(joined.instance as RaceInstance);
  expect(mocks.chooseStart).toHaveBeenCalledTimes(2);
  expect(location.search).toBe('');
  vi.restoreAllMocks();
});
