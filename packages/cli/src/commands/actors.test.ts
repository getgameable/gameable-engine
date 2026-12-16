import { afterEach, expect, it, vi } from 'vitest';
import { actorCatalog } from '@gameable/sdk';

import { main } from '../cli.js';
import { actorsCommand } from './actors.js';

afterEach(() => vi.restoreAllMocks());

it('dispatches actors and prints every premade in a compact table', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(await main(['actors'], process.cwd())).toBe(0);
  const lines = log.mock.calls.map(([line]) => String(line));
  expect(lines[0]).toMatch(/Class\s+Category\s+Description/);
  for (const actor of actorCatalog().classes.filter((entry) => entry.premade)) {
    expect(lines.some((line) => line.startsWith(`${actor.name} `))).toBe(true);
  }
});

it('prints exact catalog JSON and individual class metadata', () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const catalog = actorCatalog();
  catalog.classes = catalog.classes.filter((entry) => entry.premade);
  expect(actorsCommand(['--json'])).toBe(0);
  expect(JSON.parse(String(log.mock.calls.at(-1)![0]))).toEqual(catalog);
  expect(actorsCommand(['Door', '--json'])).toBe(0);
  expect(JSON.parse(String(log.mock.calls.at(-1)![0]))).toEqual(
    catalog.classes.find((entry) => entry.name === 'Door'),
  );
  expect(actorsCommand(['Door'])).toBe(0);
  expect(log.mock.calls.flat().join('\n')).toMatch(/Props:[\s\S]*Events:[\s\S]*Components:/);
});

it('rejects unknown classes and invalid arguments and explains premade-only scope', () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  expect(actorsCommand(['Missing'])).toBe(1);
  expect(error.mock.calls.flat().join('\n')).toContain('Known classes:');
  expect(actorsCommand(['APlayerStart'])).toBe(1);
  expect(error.mock.calls.flat().join('\n')).toContain('Did you mean PlayerStart?');
  expect(actorsCommand(['--typo'])).toBe(1);
  expect(actorsCommand(['Door', 'Pickup'])).toBe(1);
  expect(actorsCommand(['--help'])).toBe(0);
  expect(log.mock.calls.flat().join('\n')).toContain('Game-defined classes are not loaded');
});
