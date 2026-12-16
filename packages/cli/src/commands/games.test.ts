import { resolve } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import type { GameLookup } from '@gameable/bundle';

import { gamesCommand } from './games.js';

afterEach(() => vi.restoreAllMocks());

it('prints three parseable matches', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(gamesCommand(['find', 'make a mario kart'])).toBe(0);
  const result = JSON.parse(String(log.mock.calls[0][0])) as GameLookup;
  expect(result.matches).toHaveLength(3);
  expect(result.matches[0].id).toBe('mario-kart-8-deluxe');
});

it('prints usage on stderr and returns 2 for a missing or invalid request', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  expect(gamesCommand(['find'])).toBe(2);
  expect(gamesCommand([])).toBe(2);
  expect(gamesCommand(['find', 'pacman', '--limit', 'no'])).toBe(2);
  expect(error.mock.calls.flat().join('\n')).toContain('gameable games find');
});

it('adds absolute card paths when given the games folder and supports help', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(gamesCommand(['find', 'pacman', '--games-dir', resolve('games')])).toBe(0);
  const result = JSON.parse(String(log.mock.calls[0][0])) as {
    matches: { cardPath: string }[];
    start: { cardPath: string };
  };
  expect(result.matches[0].cardPath).toBe(resolve('games/pac-man.md'));
  expect(result.start.cardPath).toBe(resolve('games/pac-man.md'));
  expect(gamesCommand(['--help'])).toBe(0);
  expect(log.mock.calls.at(-1)?.[0]).toContain('gameable games find');
});
