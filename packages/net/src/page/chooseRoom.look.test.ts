import { describe, expect, it, vi } from 'vitest';

import type { RoomConnection } from '../client/RoomConnection.js';
import { chooseRoom } from './chooseRoom.js';
import { roomMode } from './roomMode.js';

describe('chooseRoom player looks', () => {
  it.each(['', '?room=KQTX', '?room=new', '?room=quick'])(
    'passes the look alongside the name: %s',
    async (query) => {
      const connection = {} as RoomConnection;
      const startSolo = vi.fn(() => Promise.resolve({ connection }));
      const look = 'https://example.com/character.json';
      const chosen = await chooseRoom(roomMode(query), {
        game: 'party',
        name: 'A',
        look,
        startSolo,
      });
      expect(chosen.multiplayer.name).toBe('A');
      expect(chosen.multiplayer.look).toBe(look);
      expect(startSolo).toHaveBeenCalledTimes(query === '' ? 1 : 0);
    },
  );
});
