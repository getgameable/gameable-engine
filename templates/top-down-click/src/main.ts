/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { DungeonInstance } from './instance';
import { buildManifest } from './hostAssets';
import { pageFeatures } from './session';
void runHost({
  levelFromQuery: false,
  capturePageErrors: true,
  game: () => import('./game'),
  instance: DungeonInstance,
  manifest: () => buildManifest(),
  features: () => pageFeatures(),
  xr: async (inputs) => (await import('./xr')).createTemplateXr(inputs),
});
