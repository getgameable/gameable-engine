import { expect, it } from 'vitest';
import { directStart, roomCode } from './startModel.js';
import { roomsModel } from './roomsModel.js';
import { loadingModel } from './loadingModel.js';
import { parseSettings } from './settings.js';
import fixture from './fixtures/race.json';
const ui = parseSettings(fixture).ui!;
it('normalizes configured codes and preserves direct links', () => {
  expect(roomCode(' abcd ', ui.menu!)).toBe('ABCD');
  expect(roomCode('abc', ui.menu!)).toBeUndefined();
  expect(roomCode('AB<CD', ui.menu!)).toBeUndefined();
  expect(directStart('ABCD')).toEqual({ kind: 'join', code: 'ABCD' });
});
it('shows only the pinned version, with phase labels and full state', () => {
  const rooms = ['1.0.0', '2.0.0', undefined].map((version, i) => ({
    version,
    code: `ABC${String(i)}`,
    players: 2,
    maxPlayers: 2,
    phase: 'racing',
  }));
  expect(roomsModel(rooms, '1.0.0', ui.rooms!)).toEqual([
    { code: 'ABC0', seats: '2/2', full: true, phase: 'racing', label: ui.rooms!.activeLabel },
  ]);
});
it('keeps round and character loading distinct and clamps bytes', () => {
  expect(
    loadingModel({
      source: 'character',
      stage: 'Loading',
      ready: false,
      failed: false,
      loaded: 20,
      total: 10,
    }).progress,
  ).toBe(1);
  expect(
    loadingModel({ source: 'round', stage: 'Waiting', ready: false, failed: false }).progress,
  ).toBeUndefined();
});
