/** The engine owns boot and failures; customise GameInstance in ./instance. */
import { runHost } from 'gameable/game-host';
import { StrategyInstance } from './instance';
import { buildManifest } from './hostAssets';
import './style.css';
void runHost({
  levelFromQuery: false,
  game: () => import('./game'),
  instance: StrategyInstance,
  manifest: () => buildManifest(),
  seed: 0x535452,
  seedFromQuery: false,
  xr: false,
  debug: false,
  canvasStart: false,
});
