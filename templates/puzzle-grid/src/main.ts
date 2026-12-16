/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { parseManifest } from 'gameable/assets';
import documentAssets from './assets.json';
import { PuzzleInstance } from './instance';
void runHost({
  levelFromQuery: false,
  game: () => import('./game'),
  instance: PuzzleInstance,
  manifest: () => parseManifest({ ...documentAssets, baseUrl: import.meta.env.BASE_URL }),
  seed: 0x51a7,
  seedFromQuery: false,
  badge: false,
  xr: false,
  debug: false,
  canvasStart: false,
});
