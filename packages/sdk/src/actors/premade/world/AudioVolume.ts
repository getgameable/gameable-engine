import type { GameContext } from '../../../defineGame';
import type { AudioBus, FxPreset } from '../../../types';
import { box, type ActorComponent } from '../../components';
import { actorContains } from '../../overlaps';
import { actors } from '../../query';
import { defineActor, markPremadeActor } from '../../registry';
import { afterActorSteps } from '../../stepHooks';
import type { ActorHandle } from '../../types';

/**
 * Solo listener region settings.
 *
 * @example const props: Partial<AudioVolumeProps> = { reverb: 'cave', priority: 2 };
 */
export interface AudioVolumeProps {
  halfExtents: [number, number, number];
  reverb: FxPreset;
  bus: AudioBus;
  fadeMs: number;
  priority: number;
}
interface VolumeState {
  inside: boolean;
  applied: boolean;
}
const buses: readonly AudioBus[] = ['master', 'music', 'sfx', 'voice', 'ui'];
const fade = { fadeMs: 0 };
const root: ActorComponent = {
  ...box([1, 1, 1], { collision: 'overlap', dimensions: ['halfExtents'] }),
  create(self) {
    self.state.audioVolume = { inside: false, applied: false } satisfies VolumeState;
  },
  destroy(self, ctx) {
    arbitrate(ctx, self as ActorHandle<AudioVolumeProps>);
  },
};

/**
 * A solo pawn's box reverb region; rooms skip it because authority has no single listener.
 * This module exclusively owns audio.fx for every bus named by an AudioVolume: game code
 * must leave those buses' effects to volumes. Priority wins; equal priority uses spawn order.
 *
 * @example spawnActor(ctx, AudioVolume, { position: { x: 0, y: 0, z: 0 }, props: { reverb: 'hall' } });
 */
export const AudioVolume = defineActor<AudioVolumeProps>('AudioVolume', {
  description:
    'Solo pawn reverb box; skipped in rooms because authority has no single listener. Exclusively owns audio.fx on each named bus.',
  category: 'World',

  components: { root },
  props: { halfExtents: [1, 1, 1], reverb: 'room', bus: 'sfx', fadeMs: 300, priority: 0 },
  propsMeta: {
    halfExtents: { description: 'Box half sizes.', type: 'vec3', min: 0, unit: 'metres' },
    reverb: {
      description: 'Bus effect preset.',
      type: 'enum',
      values: ['dry', 'room', 'hall', 'cave', 'underwater', 'radio', 'muffled', 'arena'],
    },
    bus: {
      description: 'Mixer bus exclusively owned by this module.',
      type: 'enum',
      values: buses,
    },
    fadeMs: { description: 'Transition duration.', type: 'number', min: 0, unit: 'milliseconds' },
    priority: { description: 'Higher priority wins; ties use spawn order.', type: 'number' },
  },
});
markPremadeActor(AudioVolume);

/**
 * Resolve every bus once after actor moves/destroys, using only serialized ownership state.
 *
 * @param ctx Current context.
 * @param removed A volume being destroyed, still holding its previously applied state.
 */
function arbitrate(ctx: GameContext, removed?: ActorHandle<AudioVolumeProps>): void {
  if (ctx.net.role !== 'solo') return;
  const list = actors.all();
  for (let i = 0; i < list.length; i++) {
    const actor = list[i];
    const state = actor.state.audioVolume as VolumeState | undefined;
    if (state) state.inside = ctx.player !== 0 && actorContains(actor, ctx.player);
  }
  for (let b = 0; b < buses.length; b++) {
    const bus = buses[b];
    let winner: ActorHandle<AudioVolumeProps> | undefined;
    let previous =
      removed?.props.bus === bus && (removed.state.audioVolume as VolumeState).applied
        ? removed
        : undefined;
    for (let i = 0; i < list.length; i++) {
      const actor = list[i] as ActorHandle<AudioVolumeProps>;
      const state = actor.state.audioVolume as VolumeState | undefined;
      if (!state || actor.props.bus !== bus) continue;
      if (state.applied) previous = actor;
      if (state.inside && (!winner || actor.props.priority > winner.props.priority)) winner = actor;
    }
    if (winner === previous) continue;
    if (previous) (previous.state.audioVolume as VolumeState).applied = false;
    if (winner) (winner.state.audioVolume as VolumeState).applied = true;
    fade.fadeMs = winner?.props.fadeMs ?? previous?.props.fadeMs ?? 300;
    ctx.audio.fx(bus, winner?.props.reverb ?? 'dry', fade);
  }
}
afterActorSteps.push(arbitrate);
