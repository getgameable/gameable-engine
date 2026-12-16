/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { FpsInstance } from './instance';
import { buildManifest } from './hostAssets';

void runHost({
  game: () => import('./game'),
  instance: FpsInstance,
  manifest: () => buildManifest(),
  levelFromQuery: false,
  capturePageErrors: true,
  xr: async (inputs) => (await import('./xr')).createTemplateXr(inputs),
});
