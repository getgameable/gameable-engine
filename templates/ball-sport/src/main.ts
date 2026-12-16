/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { BallSportInstance } from './instance';
import { addEnvironmentCollider, buildManifest } from './hostAssets';
import { pageFeatures } from './session';

void runHost({
  game: () => import('./game'),
  instance: BallSportInstance,
  manifest: ({ query }) => buildManifest(query.get('gnm') === '1'),
  features: (_context, multiplayer) => pageFeatures(multiplayer),
  collider: (engine, source) => addEnvironmentCollider(engine.get('physics'), undefined, source),
  worldUrl: import.meta.env.VITE_WORLD as string | undefined,
  online: () => import('./online'),
  capturePageErrors: true,
  xr: async (inputs) => (await import('./xr')).createTemplateXr(inputs),
});
