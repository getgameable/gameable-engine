/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { HorrorInstance } from './instance';
import { buildManifest } from './hostAssets';

void runHost({
  game: () => import('./game'),
  instance: HorrorInstance,
  manifest: () => buildManifest(),
  levelFromQuery: false,
  capturePageErrors: true,
  xr: async (inputs) => (await import('./xr')).createTemplateXr(inputs),
});
