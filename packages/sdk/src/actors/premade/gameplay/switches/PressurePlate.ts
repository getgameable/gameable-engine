import { box, scene } from '../../../components';
import { defineActor, markPremadeActor } from '../../../registry';
import { isSignalOn, setSignal } from '../doors/signals';
import { plateOccupants } from './plateOccupants';
import { paintSwitch, posePlate } from './switchLook';

/**
 * Floor-level pressure plate tuning. Occupants are tested by their actor/player origin.
 *
 * @example const props: Partial<PressurePlateProps> = { weight: 2, pressedBy: ['crate'] };
 */
export interface PressurePlateProps {
  width: number;
  depth: number;
  weight: number;
  pressedBy: string[];
  holdSeconds: number;
  once: boolean;
  pressSound: string;
  releaseSound: string;
  colour: [number, number, number];
}
interface PlateState {
  wait: number;
  audio: { entity: number };
}

/**
 * A floor plate supplying a signal while enough occupants stand in its top footprint.
 *
 * @example spawnActor(ctx, PressurePlate, { position: { x: 0, y: 0, z: 0 }, name: 'plate1' });
 */
export const PressurePlate = defineActor<PressurePlateProps>('PressurePlate', {
  description:
    'A sinking floor plate that signals while enough players or named actors stand on it.',
  category: 'Gameplay',
  props: {
    width: 1,
    depth: 1,
    weight: 1,
    pressedBy: [],
    holdSeconds: 0,
    once: false,
    pressSound: '',
    releaseSound: '',
    colour: [0.455, 0.925, 0.776],
  },
  propsMeta: {
    width: { description: 'Top footprint width.', unit: 'metres', min: 0 },
    depth: { description: 'Top footprint depth.', unit: 'metres', min: 0 },
    weight: { description: 'Minimum number of occupants required.', min: 1, unit: 'occupants' },
    pressedBy: {
      description: 'Additional actor instance or class names that count as occupants.',
      type: 'array',
      items: { type: 'string', description: 'Actor instance or class name.' },
    },
    holdSeconds: {
      description: 'Keep the signal on after occupancy drops below the required weight.',
      unit: 'seconds',
      min: 0,
    },
    once: { description: 'Latch the signal on forever after the first press.' },
    pressSound: { description: 'Manifest audio id when pressed; empty is silent.' },
    releaseSound: { description: 'Manifest audio id when released; empty is silent.' },
    colour: { description: 'Linear RGB plate colour.', type: 'color', min: 0, max: 1 },
  },
  events: [
    { name: 'onPressed', description: 'The signal turns on after reaching the required weight.' },
    { name: 'onReleased', description: 'The signal turns off after the hold time expires.' },
  ],
  components: {
    root: scene(),
    plate: box([0.5, 0.04, 0.5], { collision: 'none', offset: [0, 0.04, 0] }),
  },
  configureComponents(p) {
    return { plate: { placeholder: { shape: 'box', dims: [p.width / 2, 0.04, p.depth / 2] } } };
  },
  construct(self) {
    self.state.plate = { wait: 0, audio: { entity: self.entity } } satisfies PlateState;
    setSignal(self, false);
    paintSwitch(self, 'plate');
  },
  tick(self, ctx) {
    const p = self.props,
      s = self.state.plate as PlateState,
      before = isSignalOn(self);
    if (p.once && before) return;
    const pressed = plateOccupants(self, ctx) >= p.weight;
    let on = pressed;
    if (pressed) s.wait = p.holdSeconds;
    else if (before && s.wait > 0) {
      s.wait = Math.max(0, s.wait - ctx.dt);
      on = s.wait > 1e-9;
    }
    if (on === before) return;
    setSignal(self, on);
    posePlate(self, on);
    const sound = on ? p.pressSound : p.releaseSound;
    if (sound) ctx.audio.play(sound, s.audio);
    if (on) self.class.spec.onPressed?.(self, ctx);
    else self.class.spec.onReleased?.(self, ctx);
  },
});
markPremadeActor(PressurePlate);
