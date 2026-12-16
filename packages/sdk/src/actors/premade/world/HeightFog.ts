import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';
import { composePost, preparePostComposer } from './postComposer';

/**
 * Exponential fog through the shared post composer; the host has no height falloff.
 * Declare features: { vfx: true }.
 * Do not also call ctx.vfx.post when using fog or volumes. Room authorities skip it.
 *
 * @example spawnActor(ctx, HeightFog, { position: { x: 0, y: 0, z: 0 } });
 */
export const HeightFog = defineActor('HeightFog', {
  description:
    'Exponential fog composed before volume post overrides; no height falloff. Requires features: { vfx: true }.',
  category: 'World',

  components: {
    root: {
      ...scene(),
      create(self) {
        self.state.postFog = true;
        preparePostComposer();
      },
      destroy(_self, ctx) {
        composePost(ctx);
      },
    },
  },
  props: { fogDensity: 0.02, fogColor: [0.5, 0.55, 0.6] as readonly [number, number, number] },
  propsMeta: {
    fogDensity: { description: 'Exponential fog density.', type: 'number', min: 0 },
    fogColor: { description: 'Fog linear RGB color.', type: 'vec3', min: 0 },
  },
});
markPremadeActor(HeightFog);
