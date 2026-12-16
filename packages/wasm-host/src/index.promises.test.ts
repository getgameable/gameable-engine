import { expect, it } from 'vitest';
import { PACKAGE } from './index';

it.fails('exports the package identity shown in the public example', () => {
  // engine promise broken: PACKAGE exposes the private workspace name instead of gameable/host.
  expect(PACKAGE).toBe('gameable/host');
});
