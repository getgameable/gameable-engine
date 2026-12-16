import { particleEffect } from '../components/particleEffect';
import { defineActor, markPremadeActor } from '../../registry';
import type { ActorComponent } from '../../components';
import type { VfxPreset } from '../../../types';
import type { StartOptions } from '../../../vfx';

interface ParticleEffectProps {
  preset: VfxPreset;
  autoActivate: boolean;
  scale: number;
  intensity: number;
  tint: readonly [number, number, number];
}
const base = particleEffect('fire');
const emitter: ActorComponent = {
  ...base,
  create(self, ctx, name) {
    base.create?.(self, ctx, name);
    const props = self.props as ParticleEffectProps;
    const state = self.state[name] as { preset: VfxPreset; active: boolean; options: StartOptions };
    state.preset = props.preset;
    state.active = props.autoActivate;
    state.options.scale = props.scale;
    state.options.intensity = props.intensity;
    const tint = state.options.tint;
    if (tint) {
      tint.x = props.tint[0];
      tint.y = props.tint[1];
      tint.z = props.tint[2];
    }
  },
};

/**
 * Persistent ParticleEffect preset; activate/deactivate with the component helpers.
 * Declare features: { vfx: true }. Emitter handles live in snapshot-safe component state.
 *
 * @example spawnActor(ctx, ParticleEffect, { position: { x: 0, y: 0, z: 0 }, props: { preset: 'smoke' } });
 */
export const ParticleEffect = defineActor<ParticleEffectProps>('ParticleEffect', {
  description:
    'Persistent entity-attached built-in particle effect; requires features: { vfx: true }.',
  category: 'Scene',

  components: { root: emitter },
  props: { preset: 'fire', autoActivate: true, scale: 1, intensity: 1, tint: [1, 1, 1] },
  propsMeta: {
    preset: {
      description: 'Built-in particle preset.',
      type: 'enum',
      values: ['hit-sparks', 'explosion', 'smoke', 'fire', 'magic', 'dust', 'trail'],
    },
    autoActivate: { description: 'Activate on the first step.', type: 'boolean' },
    scale: { description: 'Particle size multiplier.', type: 'number', min: 0 },
    intensity: { description: 'Particle count and brightness multiplier.', type: 'number', min: 0 },
    tint: { description: 'Linear RGB; values above one glow.', type: 'vec3', min: 0 },
  },
});
markPremadeActor(ParticleEffect);
