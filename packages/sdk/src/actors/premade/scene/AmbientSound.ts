import type { GameContext } from '../../../defineGame';
import type { AudioBus } from '../../../types';
import { scene, type ActorComponent } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import type { ActorHandle } from '../../types';
import { audioComponent, isSoundPlaying, playSound, stopSound } from '../components/audioComponent';

type AmbientProps = {
  sound: string;
  volume: number;
  looping: boolean;
  autoPlay: boolean;
  bus: AudioBus;
};
const base = audioComponent('');
const sound: ActorComponent = {
  ...base,
  create(self, ctx, name) {
    const props = self.props as AmbientProps;
    // Resolve instance settings at spawn, outside the fixed-step hot path.
    audioComponent(props.sound, props).create?.(self, ctx, name);
  },
};

/**
 * A looping positional sound built on an audio component.
 *
 * @example spawnActor(ctx, AmbientSound, { position: { x: 0, y: 0, z: 0 }, props: { sound: 'wind' } });
 */
export const AmbientSound = defineActor<AmbientProps>('AmbientSound', {
  description: 'Entity-attached ambient sound, looping and autoplaying by default.',
  category: 'Scene',

  components: { root: scene(), sound },
  props: { sound: '', volume: 1, looping: true, autoPlay: true, bus: 'sfx' },
  propsMeta: {
    sound: { description: 'Manifest audio id.', type: 'string' },
    volume: { description: 'Linear playback gain.', type: 'number', min: 0, max: 1 },
    looping: { description: 'Loop until stopped or destroyed.', type: 'boolean' },
    autoPlay: { description: 'Play on the first actor step.', type: 'boolean' },
    bus: {
      description: 'Mixer bus.',
      type: 'enum',
      values: ['master', 'music', 'sfx', 'voice', 'ui'],
    },
  },
});

/**
 * Play once, retaining the legacy helper's idempotence.
 *
 * @param ctx Current context.
 * @param actor Ambient actor.
 * @returns The live sound id, or zero.
 * @example playAmbientSound(ctx, ambient);
 */
export function playAmbientSound(ctx: GameContext, actor: ActorHandle<AmbientProps>): number {
  if (!actor.alive || ctx.net.role === 'client') return 0;
  if (!isSoundPlaying(actor)) playSound(ctx, actor);
  return (actor.state.sound as { sound: number }).sound;
}

/**
 * Stop the ambient component once.
 *
 * @param ctx Current context.
 * @param actor Ambient actor.
 * @example stopAmbientSound(ctx, ambient);
 */
export function stopAmbientSound(ctx: GameContext, actor: ActorHandle<AmbientProps>): void {
  stopSound(ctx, actor);
}
markPremadeActor(AmbientSound);
