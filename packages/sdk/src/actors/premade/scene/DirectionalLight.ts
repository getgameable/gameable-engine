import { activeRuntime } from '../../../runtime';
import { scene } from '../../components';
import { defineActor, markPremadeActor } from '../../registry';

/**
 * A placeholder that creates no light: game code cannot light the scene yet. For a sun: `settings.json` `lighting.sun` (or a style).
 * Emits one warning per instance at beginPlay and preserves authored props.
 *
 * @example spawnActor(ctx, DirectionalLight, { position: { x: 0, y: 2, z: 0 } });
 */
export const DirectionalLight = defineActor('DirectionalLight', {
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
  },
  events: [],
  components: { root: scene() },
  props: { color: [1, 1, 1], intensity: 1 },
  beginPlay() {
    activeRuntime().host.log(
      'warn',
      'DirectionalLight requires a guest light command, which does not exist yet; no light is created. Light the game from settings.json lighting instead',
    );
  },
});

markPremadeActor(DirectionalLight);
