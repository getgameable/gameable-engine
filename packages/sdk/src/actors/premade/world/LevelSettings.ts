import { defineActor, markPremadeActor } from '../../registry';
import { scene } from '../../components';
import { actors } from '../../query';

/**
 * Level-wide settings. Place at most one LevelSettings actor per level.
 *
 * @example spawnActor(ctx, LevelSettings, { position: { x: 0, y: 0, z: 0 }, props: { killHeight: -100 } });
 */
export const LevelSettings = defineActor('LevelSettings', {
  description: 'Level-wide settings; at most one per level.',
  category: 'Markers',

  propsMeta: {
    killHeight: {
      oneOf: [
        { type: 'number', description: 'Explicit plane.' },
        { type: 'boolean', const: false, description: 'false disables the plane.' },
      ],
      nullable: true,
      description:
        'Kill plane: null = lowest placed actor minus 50 m (off if nothing is placed); false = off.',
      unit: 'metres',
    },
  },
  events: [],
  components: { root: scene() },
  props: {
    /** Global kill height in metres; null (default) is AUTO; false disables the plane. */
    killHeight: null as number | null | false,
  },
  construct() {
    if (actors.ofClass(LevelSettings).length > 1)
      throw new Error('Only one LevelSettings actor is allowed per level');
  },
});

markPremadeActor(LevelSettings);
