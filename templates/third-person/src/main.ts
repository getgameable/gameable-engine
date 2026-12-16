/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { AdventureInstance } from './instance';
import { addEnvironmentCollider, buildManifest } from './hostAssets';
import { pageFeatures } from './session';
import { lightingOf } from 'gameable';

void runHost({
  game: () => import('./game'),
  instance: AdventureInstance,
  manifest: ({ query }) => buildManifest(query.get('gnm') === '1'),
  features: ({ definition, levelName }, multiplayer) => {
    const lit = lightingOf(definition, levelName || undefined);
    return pageFeatures(multiplayer, lit !== undefined && lit.characters !== false);
  },
  collider: (engine, source) => addEnvironmentCollider(engine.get('physics'), undefined, source),
  worldUrl: import.meta.env.VITE_WORLD as string | undefined,
  online: () => import('./online'),
  xr: async (inputs) => (await import('./xr')).createTemplateXr(inputs),
});
