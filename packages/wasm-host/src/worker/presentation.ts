import type { Command } from '@gameable/sdk';

/**
 * Physics runs in the worker. Body zero retains the adapter's placeholder drawing path.
 *
 * @returns The presentation command, or null for worker-owned physics.
 * @param command The original guest command.
 */
export function presentationCommand(command: Command): Command | null {
  switch (command.tag) {
    case 'add-body':
      return { tag: 'add-body', val: { ...command.val, body: 0 } };
    case 'remove-body':
    case 'set-body-transform':
    case 'set-body-velocity':
    case 'apply-impulse':
    case 'set-body-enabled':
    case 'move-character':
    case 'add-joint':
    case 'remove-joint':
    case 'set-joint-motor':
    case 'add-vehicle':
    case 'set-vehicle-input':
    case 'reset-vehicle':
    case 'remove-vehicle':
      return null;
    default:
      return command;
  }
}
