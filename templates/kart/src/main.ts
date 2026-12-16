/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { KartInstance } from './instance';
import { buildManifest } from './hostAssets';
import './race.css';
void runHost({
  levelFromQuery: false,
  capturePageErrors: true,
  game: () => import('./game'),
  instance: KartInstance,
  manifest: () => buildManifest(),
  badge: false,
  xr: false,
  canvasStart: false,
});
