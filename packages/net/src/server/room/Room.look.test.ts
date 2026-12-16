import { describe, expect, it } from 'vitest';

import { PROTOCOL_VERSION } from '../../protocol/constants.js';
import { roomSetup } from './roomTesting.js';

describe('Room player looks', () => {
  it('changes and resets a look on both rosters, ignoring invalid URLs once per seat', () => {
    const { room, ports } = roomSetup();
    const hello = { t: 'hello', v: PROTOCOL_VERSION, room: 'ABCD', name: 'A' };
    room.handle('a', JSON.stringify(hello));
    room.handle('b', JSON.stringify({ ...hello, name: 'B' }));
    const look = 'https://example.com/new/character.json';
    room.handle('a', JSON.stringify({ t: 'look', look }));
    expect(room.players[0].look).toBe(look);
    for (const conn of ['a', 'b'])
      expect(ports.texts(conn).at(-1)).toMatchObject({
        t: 'players',
        players: [{ id: 0, look }, { id: 1 }],
      });
    const count = ports.texts('a').length;
    for (const value of ['http://x', 'bad', look]) {
      room.handle('a', JSON.stringify({ t: 'look', look: value }));
    }
    expect(room.players[0].look).toBe(look);
    expect(ports.texts('a')).toHaveLength(count);
    expect(ports.logs.filter((event) => event === 'room.invalid-look')).toHaveLength(1);
    room.handle('a', JSON.stringify({ t: 'look', look: null }));
    for (const conn of ['a', 'b']) {
      const frame = ports.texts(conn).at(-1);
      expect(frame?.t).toBe('players');
      if (frame?.t === 'players') expect(frame.players[0].look).toBeUndefined();
    }
    expect(room.players).toHaveLength(2);
    room.close('ended');
  });
  it('welcomes and announces looks, omits invalid looks, and keeps a resumed look', () => {
    const { room, ports } = roomSetup();
    const look = 'https://example.com/character.json';
    const hello = { t: 'hello', v: PROTOCOL_VERSION, room: 'ABCD', name: 'A', look };
    room.handle('a', JSON.stringify(hello));
    const welcome = ports.texts('a')[0];
    expect(welcome).toMatchObject({ t: 'welcome', players: [{ id: 0, look }] });
    if (welcome.t !== 'welcome') throw new Error('no welcome');
    room.handle('b', JSON.stringify({ ...hello, name: 'B', look: 'http://x' }));
    const players = [
      { id: 0, name: 'A', connected: true, look },
      { id: 1, name: 'B', connected: true },
    ];
    const bWelcome = ports.texts('b')[0];
    if (bWelcome.t !== 'welcome') throw new Error('no B welcome');
    expect(bWelcome.players).toEqual(players);
    expect(ports.texts('a').at(-1)).toEqual({ t: 'players', players });
    room.disconnect('a');
    room.handle(
      'resumed',
      JSON.stringify({
        ...hello,
        look: 'https://other.com/character.json',
        seat: { id: welcome.player, secret: welcome.secret },
      }),
    );
    expect(ports.texts('resumed')[0]).toMatchObject({ t: 'welcome', players });
    room.close('ended');
  });
});
