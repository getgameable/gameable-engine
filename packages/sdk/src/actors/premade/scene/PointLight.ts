import { activeRuntime } from '../../../runtime';
import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';

/**
 * A placeholder that creates no light: game code cannot light the scene yet. For a bulb: `settings.json` `lighting.lamps`.
 * Emits one warning per instance at beginPlay and preserves authored props.
 *
 * @example spawnActor(ctx, PointLight, { position: { x: 0, y: 2, z: 0 } });
 */
export const PointLight = defineActor('PointLight', {
  description:
    'Creates no light (a placeholder). Light the game from settings.json lighting instead.',
  category: 'Scene',

  propsMeta: {
    color: {
      type: 'color',
      min: 0,
      max: 1,
      description: 'RGB light colour, preserved only; no light command exists.',
    },
    intensity: {
      description: 'Light intensity, preserved only.',
      min: 0,
    },
    radius: {
      description: 'Light range in metres, preserved only.',
      unit: 'metres',
      min: 0,
    },
  },
  events: [],
  components: { root: scene() },
  props: { color: [1, 1, 1], intensity: 1, radius: 10 },
  beginPlay() {
    activeRuntime().host.log(
      'warn',
      'PointLight requires a guest light command, which does not exist yet; no light is created. Light the game from settings.json lighting instead',
    );
  },
});

markPremadeActor(PointLight);
