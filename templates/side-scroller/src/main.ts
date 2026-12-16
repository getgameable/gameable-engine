/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { SideScrollerInstance } from './instance';
import { buildManifest } from './hostAssets';
import { pageFeatures } from './session';

void runHost({
  game: () => import('./game'),
  instance: SideScrollerInstance,
  manifest: ({ query }) => buildManifest(query.get('gnm') === '1'),
  features: (_context, multiplayer) => pageFeatures(multiplayer),
  worldUrl: import.meta.env.VITE_WORLD as string | undefined,
  online: () => import('./online'),
  xr: async (inputs) => (await import('./xr')).createTemplateXr(inputs),
});
