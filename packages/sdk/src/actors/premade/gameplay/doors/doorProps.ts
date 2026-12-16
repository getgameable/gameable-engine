import { Interactable } from '../interactable';
import type { DoorCoreProps } from './doorState';
import type { PropMeta } from '../../../metadata';

/**
 * Shared defaults.
 *
 * @example const props = { ...doorDefaults, look: 'wood' as const };
 */
export const doorDefaults: DoorCoreProps = {
  width: 1,
  height: 2.1,
  thickness: 0.1,
  range: 2,
  facingDegrees: 75,
  action: 'E',
  once: false,
  enabled: true,
  asset: '',
  prompt: 'E: open',
  seconds: 0.6,
  startOpen: false,
  autoCloseSeconds: 0,
  lockedBy: '',
  consumeKey: false,
  stayOpen: false,
  openPrompt: 'E: open',
  closePrompt: 'E: close',
  lockedPrompt: 'Locked',
  lockedMessage: '',
  openSound: '',
  closeSound: '',
  lockedSound: '',
  colour: [0.45, 0.28, 0.13],
  look: 'wood',
  opensWhen: [],
  toggledBy: 'interact',
};
const sharedPropsMeta: Record<string, PropMeta> = {
  ...Interactable.spec.propsMeta,
  width: { description: 'Closed doorway width.', unit: 'metres', min: 0 },
  height: { description: 'Closed doorway height.', unit: 'metres', min: 0 },
  thickness: { description: 'Leaf thickness.', unit: 'metres', min: 0 },
  seconds: { description: 'Time to move fully open or closed.', unit: 'seconds', min: 0 },
  startOpen: { description: 'Start at the fully open pose.' },
  autoCloseSeconds: {
    description: 'Wait after opening; zero disables automatic closing.',
    unit: 'seconds',
    min: 0,
  },
  lockedBy: { description: 'Inventory item required to unlock; empty means unlocked.' },
  consumeKey: { description: 'Remove one key on successful unlock.' },
  stayOpen: { description: 'Once opened, never close or offer interaction again.' },
  openPrompt: { description: 'Prompt while closed or closing.' },
  closePrompt: { description: 'Prompt while open or opening.' },
  lockedPrompt: { description: 'Prompt when the player lacks the required key.' },
  lockedMessage: { description: 'Notice on locked interaction; empty disables it.' },
  openSound: { description: 'Manifest audio id on opening; empty is silent.' },
  closeSound: { description: 'Manifest audio id on closing; empty is silent.' },
  lockedSound: { description: 'Manifest audio id on locked interaction; empty is silent.' },
  colour: { description: 'Linear RGB panel colour.', type: 'color', min: 0, max: 1 },
  look: {
    description: 'Built-in painted panel detail; asset overrides this.',
    type: 'enum',
    values: ['wood', 'metal', 'none'],
  },
  opensWhen: {
    description: 'Named actors whose signals must all be on.',
    type: 'array',
    items: { type: 'string', description: 'Actor name.' },
  },
  toggledBy: {
    description: 'Interaction, all named signals, or nearby players.',
    type: 'enum',
    values: ['interact', 'signal', 'proximity'],
  },
};
/**
 * Authoring metadata for shared props.
 *
 * @example const meta = doorPropsMeta.seconds;
 */
export const doorPropsMeta: Record<string, PropMeta> = Object.fromEntries(
  Object.entries(sharedPropsMeta).map(([key, meta]) => [key, { ...meta, group: 'Door kit' }]),
);
/**
 * Documented door hooks.
 *
 * @example const events = doorEvents;
 */
export const doorEvents = [
  { name: 'onInteract', description: 'An eligible player presses the interaction action.' },
  { name: 'onOpened', description: 'The panel reaches fully open.' },
  { name: 'onClosed', description: 'The panel reaches fully closed.' },
  { name: 'onLocked', description: 'A player attempts to open without the key.' },
  { name: 'onUnlocked', description: 'A player successfully unlocks the door.' },
  { name: 'onPassed', description: 'A player crosses the closed doorway plane while not closed.' },
];
