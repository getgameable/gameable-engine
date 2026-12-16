import { expect, it } from 'vitest';
import type { Command, CommandTag } from '@gameable/sdk';
import { LocalIds } from '../client/LocalIds';
import { COMMAND_ROUTES } from './commandRoutes';

const tags: CommandTag[] = ['add-vehicle', 'set-vehicle-input', 'reset-vehicle', 'remove-vehicle'];
it.each(tags)('%s stays on authority and is refused from a client', (tag) => {
  const command = { tag, val: { body: 1 } } as Command;
  const ids = new LocalIds(1000);
  expect(COMMAND_ROUTES[tag]).toEqual({ wire: 'authority', client: 'drop' });
  expect(ids.map(command)).toBeNull();
});
