import { box } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import type { PostSettings } from '../../../vfx';
import { composePost, preparePostComposer } from './postComposer';

/**
 * Local post overrides inside a rotated box, or everywhere when unbound.
 * Declare features: { vfx: true }. Null settings do not override earlier settings.
 * V1 supports blendRadius=0 only. Do not also call ctx.vfx.post when using volumes.
 * Room authorities skip composition because they have no single local view.
 *
 * @example spawnActor(ctx, PostProcessVolume, { position: { x: 0, y: 0, z: 0 }, props: { bloom: 0.5 } });
 */
export const PostProcessVolume = defineActor<
  {
    [K in keyof Omit<PostSettings, 'reset'>]:
      | PostSettings[K]
      | (K extends 'tint' | 'fogColor' ? readonly [number, number, number] : never)
      | null;
  } & {
    unbound: boolean;
    halfExtents: readonly [number, number, number];
    priority: number;
    blendRadius: number;
  }
>('PostProcessVolume', {
  description:
    'Local post overrides inside a box, composed by ascending priority; requires features: { vfx: true }. Null settings do not override.',
  category: 'Volumes',

  components: {
    root: {
      ...box([1, 1, 1], { collision: 'overlap', dimensions: ['halfExtents'] }),
      create(self) {
        if ((self.props as { blendRadius: number }).blendRadius !== 0)
          throw new Error('PostProcessVolume v1 supports blendRadius=0 only');
        self.state.postVolume = true;
        preparePostComposer();
      },
      destroy(_self, ctx) {
        composePost(ctx);
      },
    },
  },
  props: {
    unbound: false,
    halfExtents: [1, 1, 1],
    priority: 0,
    blendRadius: 0,
    bloom: null,
    bloomThreshold: null,
    bloomRadius: null,
    exposure: null,
    toneMapping: null,
    contrast: null,
    saturation: null,
    tint: null,
    vignette: null,
    fogColor: null,
    fogDensity: null,
  },
  propsMeta: {
    unbound: { description: 'Apply everywhere.', type: 'boolean' },
    halfExtents: { description: 'Box half size.', type: 'vec3', min: 0, unit: 'metres' },
    priority: {
      description: 'Higher priorities override lower priorities; ties use spawn order.',
      type: 'number',
    },
    blendRadius: {
      description: 'V1 supports zero only (hard boundary).',
      type: 'number',
      min: 0,
      max: 0,
      unit: 'metres',
    },
    bloom: { description: 'Bloom strength.', type: 'number', min: 0, nullable: true },
    bloomThreshold: {
      description: 'Bloom threshold in linear light.',
      type: 'number',
      min: 0,
      nullable: true,
    },
    bloomRadius: { description: 'Bloom radius.', type: 'number', min: 0, nullable: true },
    exposure: { description: 'Exposure multiplier.', type: 'number', min: 0, nullable: true },
    toneMapping: {
      description: 'Tone mapping operator.',
      type: 'enum',
      values: ['none', 'aces', 'agx', 'neutral'],
      nullable: true,
    },
    contrast: { description: 'Contrast multiplier.', type: 'number', min: 0, nullable: true },
    saturation: { description: 'Saturation multiplier.', type: 'number', min: 0, nullable: true },
    tint: { description: 'Linear RGB grade.', type: 'vec3', min: 0, nullable: true },
    vignette: { description: 'Vignette strength.', type: 'number', min: 0, max: 1, nullable: true },
    fogColor: { description: 'Linear RGB fog color.', type: 'vec3', min: 0, nullable: true },
    fogDensity: { description: 'Exponential fog density.', type: 'number', min: 0, nullable: true },
  },
});
markPremadeActor(PostProcessVolume);
