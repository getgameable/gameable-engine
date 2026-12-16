import { box, scene } from '../../../components';
import { defineActor, markPremadeActor } from '../../../registry';
import { Interactable, interactable, type InteractableProps } from '../interactable';
import { doorDefaults, doorPropsMeta } from '../doors/doorProps';
import { leverHooks } from './leverCore';
import { classProps } from '../classProps';

/**
 * Authored lever tuning; a positive resetSeconds makes a momentary button.
 *
 * @example const props: Partial<LeverProps> = { resetSeconds: 2, lockedBy: 'key' };
 */
export interface LeverProps extends InteractableProps {
  startOn: boolean;
  resetSeconds: number;
  seconds: number;
  onPrompt: string;
  offPrompt: string;
  lockedBy: string;
  lockedPrompt: string;
  lockedMessage: string;
  consumeKey: boolean;
  switchSound: string;
  colour: [number, number, number];
}

/**
 * An interactable signal source with a moving, draw-only handle.
 *
 * @example spawnActor(ctx, Lever, { position: { x: 0, y: 1, z: 0 }, name: 'lever1' });
 */
export const Lever = defineActor<LeverProps>('Lever', {
  description: 'A keyed or momentary lever supplying an on/off signal to named doors.',
  category: 'Gameplay',
  props: {
    ...classProps(Interactable),
    startOn: false,
    resetSeconds: 0,
    seconds: 0.25,
    onPrompt: 'E: pull lever',
    offPrompt: 'E: reset lever',
    lockedBy: doorDefaults.lockedBy,
    lockedPrompt: doorDefaults.lockedPrompt,
    lockedMessage: doorDefaults.lockedMessage,
    consumeKey: doorDefaults.consumeKey,
    switchSound: '',
    colour: [0.455, 0.925, 0.776],
  },
  propsMeta: {
    ...Interactable.spec.propsMeta,
    once: { description: 'Allow only one successful flip on, including startOn.' },
    startOn: { description: 'Start with the signal on and the handle fully pulled.' },
    resetSeconds: {
      description: 'Time before springing back off; zero keeps the chosen state.',
      unit: 'seconds',
      min: 0,
    },
    seconds: { description: 'Time for a full handle flip.', unit: 'seconds', min: 0 },
    onPrompt: { description: 'Prompt while the signal is off.' },
    offPrompt: { description: 'Prompt while the signal is on.' },
    lockedBy: doorPropsMeta.lockedBy,
    lockedPrompt: doorPropsMeta.lockedPrompt,
    lockedMessage: doorPropsMeta.lockedMessage,
    consumeKey: doorPropsMeta.consumeKey,
    switchSound: { description: 'Manifest audio id on each signal change; empty is silent.' },
    colour: { description: 'Linear RGB switch colour.', type: 'color', min: 0, max: 1 },
  },
  events: [
    { name: 'onInteract', description: 'An eligible player presses E or Tap.' },
    {
      name: 'onSwitched',
      description: 'The signal changes; who is the last activator, or zero for a startOn reset.',
    },
  ],
  components: {
    root: scene(),
    base: box([0.18, 0.18, 0.05], { collision: 'none' }),
    handle: box([0.045, 0.18, 0.045], { collision: 'none' }),
    interaction: interactable(),
  },
  ...leverHooks,
});
markPremadeActor(Lever);
